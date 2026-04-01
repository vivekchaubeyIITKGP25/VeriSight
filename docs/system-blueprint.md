# TruthLens System Blueprint

## 1. System Architecture Diagram

TruthLens is designed as a multi-surface product that shares one verification core across a web app, Chrome extension, and optional WhatsApp upload/share-to-web flow.

```text
┌──────────────────────────────────────────────────────────────────────┐
│                           CLIENT SURFACES                           │
├───────────────────────┬───────────────────────┬──────────────────────┤
│ Web App               │ Chrome Extension      │ WhatsApp Checker     │
│ - Upload image/video  │ - Right-click media   │ - Upload forwarded   │
│ - Paste URL           │ - Overlay verdict     │   screenshots/media  │
│ - Paste post/message  │ - Open full console   │ - Share-to-web link  │
└───────────────┬───────┴───────────────┬───────┴───────────────┬──────┘
                │                       │                       │
                └──────────────┬────────┴──────────────┬────────┘
                               ▼                       ▼
                    ┌──────────────────────┐   ┌─────────────────────┐
                    │ API Gateway / Auth   │   │ CDN / Edge Uploads  │
                    │ FastAPI + rate limit │   │ signed URLs, WAF    │
                    └───────────┬──────────┘   └──────────┬──────────┘
                                │                         │
                                ▼                         ▼
                    ┌──────────────────────┐   ┌─────────────────────┐
                    │ Media Processing     │   │ Event / Job Queue   │
                    │ - file validation    │   │ Kafka / RabbitMQ    │
                    │ - frame extraction   │   │ async fan-out       │
                    │ - EXIF / ELA / noise │   └──────────┬──────────┘
                    └───────────┬──────────┘              │
                                │                         │
            ┌───────────────────┼─────────────────────────┼──────────────────┐
            ▼                   ▼                         ▼                  ▼
┌─────────────────────┐ ┌──────────────────────┐ ┌────────────────────┐ ┌─────────────────────┐
│ Vision Inference    │ │ Generative Detector  │ │ Forensics Service  │ │ Temporal Service    │
│ - CNN deepfake      │ │ - GAN artifact model │ │ - EXIF checks      │ │ - frame consistency │
│ - ViT classifier    │ │ - diffusion detector │ │ - recompression    │ │ - lip-sync mismatch │
│ - FaceForensics++   │ │ - synthetic face cls │ │ - ELA / PRNU noise │ │ - motion anomalies  │
└───────────┬─────────┘ └───────────┬──────────┘ └──────────┬─────────┘ └──────────┬──────────┘
            │                       │                       │                       │
            └───────────────────────┴───────────────┬───────┴───────────────────────┘
                                                    ▼
                                        ┌────────────────────────┐
                                        │ Aggregation Service    │
                                        │ - confidence calib.    │
                                        │ - weighted ensemble    │
                                        │ - disagreement penalty │
                                        │ - explainability layer │
                                        └──────────┬─────────────┘
                                                   ▼
                     ┌─────────────────────────────┼─────────────────────────────┐
                     ▼                             ▼                             ▼
          ┌────────────────────┐      ┌───────────────────────┐      ┌───────────────────┐
          │ PostgreSQL         │      │ Object Storage (S3)   │      │ Monitoring / BI   │
          │ jobs, scores, logs │      │ media, heatmaps,      │      │ metrics, traces,  │
          │ audits, feedback   │      │ reports, model blobs  │      │ drift, alerts     │
          └────────────────────┘      └───────────────────────┘      └───────────────────┘
```

## 2. Database Schema

The production schema centers on jobs, media assets, per-model outputs, and explainability artifacts. A concrete SQL version is included in [backend/schema.sql](/home/max/project/truthlens/backend/schema.sql).

### Core entities

| Table | Purpose |
|---|---|
| `workspaces` | Multi-tenant isolation for orgs, newsrooms, moderation teams |
| `users` | Operators, analysts, journalists, extension users |
| `verification_jobs` | Every submitted analysis request, status, latency, final verdict |
| `media_assets` | Uploaded media or referenced URLs with metadata and storage pointers |
| `model_runs` | One row per model-family inference call |
| `evidence_artifacts` | Heatmaps, ELA images, bounding boxes, text explanations |
| `job_events` | Audit trail for ingestion, scoring, review, deletion |
| `feedback_reports` | Human corrections, false positive flags, retraining cues |
| `api_clients` | External journalist/API consumers with quotas and scopes |

### Schema design notes

- `verification_jobs` stores the final weighted score, verdict, confidence level, agreement score, latency, and privacy retention mode.
- `model_runs` stores normalized outputs in the format:

```json
{
  "prediction": "fake",
  "confidence": 0.91,
  "explanation": "Diffusion-style texture repetition detected around the eyes."
}
```

- `evidence_artifacts` stores both visual assets and machine-readable geometry for explainability overlays.
- `job_events` enables GDPR deletion tracking and reviewer accountability.

## 3. API Endpoint Design

### Public product APIs

#### `POST /v1/jobs`
Creates a verification job.

Request:

```json
{
  "workspace_id": "wk_123",
  "input_type": "image_upload",
  "source_surface": "web_app",
  "privacy_mode": "ephemeral",
  "media_url": null,
  "metadata": {
    "origin_hint": "whatsapp_forward",
    "client_version": "1.0.0"
  }
}
```

Response:

```json
{
  "job_id": "job_abc",
  "upload_url": "https://signed-upload-url",
  "status": "awaiting_upload"
}
```

#### `POST /v1/jobs/{job_id}/complete-upload`
Marks upload completion and enqueues processing.

#### `GET /v1/jobs/{job_id}`
Returns current job state and final verdict when ready.

Response:

```json
{
  "job_id": "job_abc",
  "status": "completed",
  "final_score": 82,
  "verdict": "Likely Fake",
  "confidence_level": "High",
  "agreement_score": 0.79,
  "summary": "Multiple model families agree that the image is likely synthetic.",
  "models": [
    {
      "family": "cnn_deepfake",
      "prediction": "fake",
      "confidence": 0.93,
      "explanation": "Face blending artifacts around jawline"
    }
  ],
  "evidence": [
    {
      "type": "heatmap",
      "asset_url": "https://cdn.truthlens/evidence/heatmap.png"
    }
  ]
}
```

#### `GET /v1/jobs/{job_id}/report`
Returns a human-readable report for download.

#### `DELETE /v1/jobs/{job_id}`
Deletes stored data for GDPR or privacy-sensitive workflows.

### Extension / messaging endpoints

#### `POST /v1/extension/quick-check`
Low-latency provenance-first URL analysis for right-click workflows.

#### `POST /v1/share-links`
Generates temporary public review links for WhatsApp or “share to web” flows.

#### `POST /v1/feedback`
Accepts user corrections and reporter feedback.

### Internal service APIs

- `POST /internal/preprocess`
- `POST /internal/infer/vision-cnn`
- `POST /internal/infer/vision-vit`
- `POST /internal/infer/generative-detector`
- `POST /internal/infer/forensics`
- `POST /internal/infer/temporal`
- `POST /internal/aggregate`
- `POST /internal/explain`

## 4. Frontend UI Structure

### Web application

1. Header
   - Product branding
   - Input mode switching
   - remote reasoning status
2. Hero / trust framing
   - Product promise
   - Evidence-lane explanation
   - Quick demos
3. Verification workspace
   - Upload area
   - URL input
   - Message/post input
   - Preview panel
4. Processing state
   - Signal extraction
   - Provenance analysis
   - Reasoning
   - Fusion
5. Result dashboard
   - Fake probability score
   - Trust indicator
   - Model breakdown cards
   - “Why this result?” narrative
   - Explainability / evidence list
   - Action plan
6. History and case review
   - Recent scans
   - One-click report export

### Chrome extension

1. Context menu: `Analyze Media with TruthLens`
2. Popup
   - Analyze current page
   - Open full console
3. In-page overlay
   - Quick risk score
   - Short rationale
   - Link to full report

### WhatsApp share-to-web flow

1. User opens a short TruthLens upload page
2. Uploads forwarded screenshot/video/image
3. Optional pastes message caption
4. Receives result link and action summary

## 5. Model Orchestration Logic

### Normalized model contract

Every model family returns:

```json
{
  "prediction": "real",
  "confidence": 0.74,
  "explanation": "No strong synthetic artifact pattern detected"
}
```

### Pseudo-code

```python
def analyze_job(job):
    asset = preprocess(job)
    route = choose_route(asset.type)

    tasks = []
    tasks.append(run_cnn_detector(asset))
    tasks.append(run_vit_detector(asset))
    tasks.append(run_gan_diffusion_detector(asset))
    tasks.append(run_forensics_detector(asset))

    if asset.type == "video":
        tasks.append(run_temporal_detector(asset))

    if job.reverse_search_enabled:
        tasks.append(run_reverse_search(asset))

    model_outputs = wait_for_all(tasks)
    calibrated = [calibrate(output) for output in model_outputs]

    weighted_score = weighted_average({
        "cnn": calibrated["cnn"].confidence * class_to_score(calibrated["cnn"].prediction),
        "vit": calibrated["vit"].confidence * class_to_score(calibrated["vit"].prediction),
        "genai": calibrated["genai"].confidence * class_to_score(calibrated["genai"].prediction),
        "forensics": calibrated["forensics"].confidence * class_to_score(calibrated["forensics"].prediction),
        "temporal": calibrated.get("temporal"),
        "reverse_search": calibrated.get("reverse_search")
    })

    agreement = compute_agreement(calibrated)
    uncertainty_penalty = disagreement_penalty(agreement, asset.quality)
    final_score = clamp(weighted_score - uncertainty_penalty, 0, 100)

    verdict = (
        "Likely Fake" if final_score >= 70 and agreement >= 0.65 else
        "Likely Real" if final_score <= 35 and agreement >= 0.65 else
        "Suspicious"
    )

    confidence_level = map_confidence(agreement, asset.quality, len(calibrated))
    explanation = build_human_summary(calibrated, verdict, final_score)
    artifacts = generate_explainability_assets(asset, calibrated)

    persist(job, calibrated, final_score, verdict, confidence_level, artifacts)
    return response(final_score, verdict, confidence_level, explanation, artifacts)
```

### Production ensemble policy

- Use calibrated probabilities, not raw logits.
- Give larger weights to forensics and temporal models on low-quality social media uploads.
- Penalize disagreement.
- Penalize weak provenance.
- Favor `Suspicious` over overconfident false positives.

## 6. Deployment Plan

### Cloud topology

- Frontend: Vercel or CloudFront + S3 static hosting
- API Gateway: FastAPI behind AWS ALB / Cloud Run / Kubernetes ingress
- Media Processing: autoscaled worker pool
- Model Inference: GPU-backed inference deployments
- Queue: Kafka or RabbitMQ
- Storage:
  - S3 for uploads, heatmaps, reports
  - PostgreSQL for metadata and results
  - Redis for rate limiting, cache, hot-job state
- Observability:
  - Prometheus + Grafana
  - OpenTelemetry tracing
  - Sentry for frontend and backend errors

### Scaling strategy

- Start with one API service, one processing service, one aggregation service, and separate GPU workers.
- Use signed uploads to keep large files off the API nodes.
- Cache repeat URL checks and reverse-search results.
- Split queues by priority: `quick_check`, `interactive`, `batch`, `retrain`.
- Support 10K+ daily requests through horizontal scaling of stateless services and burstable worker pools.

### Security and privacy

- TLS everywhere
- Signed upload URLs
- Optional ephemeral mode with auto-delete after processing
- Customer-configurable retention windows
- Encryption at rest for S3 and PostgreSQL
- Audit logs for analyst access and deletion requests

## 7. Step-by-Step Implementation Plan

### Phase 1: Product MVP

1. Ship the web app with image upload, video URL analysis, message analysis, and explainable reports.
2. Add Chrome extension with context-menu integration and overlay.
3. Add optional share-to-web upload page for forwarded media.

### Phase 2: Backend foundation

1. Build FastAPI gateway and signed upload flow.
2. Add PostgreSQL, S3, Redis.
3. Introduce async job queue and job status APIs.
4. Persist per-model outputs and evidence artifacts.

### Phase 3: ML inference

1. Integrate CNN-based deepfake detector.
2. Integrate ViT-based authenticity classifier.
3. Add GAN/diffusion artifact detector.
4. Add ELA, EXIF, compression, and noise forensics.
5. Add temporal video service for frame consistency and lip-sync mismatch.

### Phase 4: Explainability and calibration

1. Calibrate each model on the same benchmark set.
2. Build class activation maps and region highlights.
3. Add agreement score and confidence-level policy.
4. Add reviewer feedback loop for false positives and retraining.

### Phase 5: Production hardening

1. Rate limiting, quotas, audit logs, GDPR deletion.
2. Load testing and latency tuning.
3. Dashboarding, alerts, model drift monitoring.
4. Multi-region failover for enterprise deployments.

## Practical note

The current repository includes a production-style product shell and browser-extension scaffold. The document above defines the deployment-ready backend and model stack required to evolve the demo into a fully operational authenticity platform.
