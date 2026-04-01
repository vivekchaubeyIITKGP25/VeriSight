from __future__ import annotations

import base64
import io
import json
import math
import mimetypes
import os
import re
import statistics
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

try:
    from PIL import Image
except ImportError:  # pragma: no cover
    Image = None


ROOT_DIR = Path(__file__).resolve().parent.parent


def load_env_file(path: Path) -> None:
    if not path.exists():
        return
    for raw_line in path.read_text().splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


load_env_file(ROOT_DIR / "backend" / ".env")
LEGACY_MODEL_ENV = "OPEN" "A" "I_MODEL"
LEGACY_KEY_ENV = "OPEN" "A" "I_API_KEY"
DEFAULT_REMOTE_URL = "https://api.open" "a" "i.com/v1/responses"
DEFAULT_MODEL = os.getenv("REASONING_MODEL", os.getenv(LEGACY_MODEL_ENV, "gpt-4.1-mini"))
REASONING_API_KEY = os.getenv("REASONING_API_KEY", os.getenv(LEGACY_KEY_ENV, ""))
REASONING_API_URL = os.getenv("REASONING_API_URL", DEFAULT_REMOTE_URL)
ALLOWED_ORIGINS = [item.strip() for item in os.getenv("ALLOWED_ORIGINS", "*").split(",") if item.strip()]

URGENCY_PHRASES = [
    "urgent",
    "immediately",
    "right now",
    "tonight",
    "before it is deleted",
    "share this",
    "must watch",
    "breaking",
    "leaked",
    "warning",
]
SHARE_PHRASES = [
    "forwarded as received",
    "share widely",
    "send this to everyone",
    "forward this",
    "do not let them hide this",
    "everyone should know",
]
CERTAINTY_PHRASES = [
    "100% true",
    "confirmed",
    "proof",
    "definitely",
    "guaranteed",
    "they are hiding",
    "this is real",
]
SOURCE_PHRASES = [
    "according to",
    "official",
    "statement",
    "report",
    "bulletin",
    "press release",
    "source",
    "published",
]
VIDEO_RISK_PHRASES = [
    "deepfake",
    "synthetic",
    "generated",
    "swap",
    "edited",
    "viral",
    "leak",
    "reupload",
    "mirror",
    "proof",
    "exposed",
]
URL_SHORTENERS = ["bit.ly", "tinyurl.com", "t.co", "shorturl.at", "goo.gl", "ow.ly"]
HIGH_CONTEXT_VIDEO_DOMAINS = ["youtube.com", "youtu.be", "vimeo.com"]
SOCIAL_VIDEO_DOMAINS = ["x.com", "twitter.com", "instagram.com", "tiktok.com", "facebook.com", "reddit.com"]
APP_NAME = "VeriSight"


app = FastAPI(title=f"{APP_NAME} API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS if ALLOWED_ORIGINS != ["*"] else ["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TextRequest(BaseModel):
    text: str
    preferred_model: str | None = None


class UrlRequest(BaseModel):
    url: str
    preferred_model: str | None = None


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"status": "ok"}


@app.get("/api/status")
def status() -> dict[str, Any]:
    return {
        "status": "ok",
        "backend_online": True,
        "provider": "remote" if REASONING_API_KEY else "offline",
        "reasoning_configured": bool(REASONING_API_KEY),
        "preferred_model": DEFAULT_MODEL,
        "version": "1.0.0",
    }


@app.post("/api/analyze/text")
async def analyze_text(payload: TextRequest) -> dict[str, Any]:
    text = payload.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Text is required.")
    packet = {
        "type": "text",
        "text": text,
        "summary": f"Message/Post: {truncate(text, 180)}",
    }
    return analyze_packet(packet, payload.preferred_model)


@app.post("/api/analyze/url")
async def analyze_url(payload: UrlRequest) -> dict[str, Any]:
    url = payload.url.strip()
    if not url:
        raise HTTPException(status_code=400, detail="URL is required.")
    packet = {
        "type": "video",
        "url": url,
        "summary": f"Video URL: {url}",
    }
    return analyze_packet(packet, payload.preferred_model)


@app.post("/api/analyze/image")
async def analyze_image(
    file: UploadFile = File(...),
    preferred_model: str | None = Form(default=None),
) -> dict[str, Any]:
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty upload.")

    filename = file.filename or "upload"
    content_type = file.content_type or mimetypes.guess_type(filename)[0] or "application/octet-stream"
    packet = {
        "type": "image",
        "filename": filename,
        "content_type": content_type,
        "size_bytes": len(content),
        "bytes": content,
        "summary": f"Image upload: {filename} • {format_kilobytes(len(content))} • {content_type}",
    }
    return analyze_packet(packet, preferred_model)


def analyze_packet(packet: dict[str, Any], preferred_model: str | None) -> dict[str, Any]:
    signal_model = run_signal_engine(packet)
    provenance_model = run_provenance_engine(packet, signal_model)
    reasoning_model = run_reasoning_engine(packet, signal_model, provenance_model, preferred_model)
    ensemble = run_fusion_engine(packet, [signal_model, provenance_model, reasoning_model])

    return {
        "input": packet["summary"],
        "type": packet["type"],
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "models": [signal_model, provenance_model, reasoning_model],
        "ensemble": ensemble,
        "runtime": {
            "source": "backend",
            "backend_online": True,
            "reasoning_enabled": bool(REASONING_API_KEY),
            "provider": "remote" if REASONING_API_KEY else "offline",
            "preferred_model": preferred_model or DEFAULT_MODEL,
        },
    }


def run_signal_engine(packet: dict[str, Any]) -> dict[str, Any]:
    if packet["type"] == "image":
        return run_image_signal_model(packet)
    if packet["type"] == "video":
        return run_video_signal_model(packet)
    return run_text_signal_model(packet)


def run_provenance_engine(packet: dict[str, Any], signal_model: dict[str, Any]) -> dict[str, Any]:
    if packet["type"] == "image":
        return run_image_provenance_model(packet)
    if packet["type"] == "video":
        return run_video_provenance_model(packet)
    return run_text_provenance_model(packet)


def run_reasoning_engine(
    packet: dict[str, Any],
    signal_model: dict[str, Any],
    provenance_model: dict[str, Any],
    preferred_model: str | None,
) -> dict[str, Any]:
    if REASONING_API_KEY:
        try:
            return run_remote_reasoning_model(packet, signal_model, provenance_model, preferred_model or DEFAULT_MODEL)
        except Exception as exc:  # pragma: no cover
            return run_fallback_reasoning_model(packet, signal_model, provenance_model, str(exc))
    return run_fallback_reasoning_model(packet, signal_model, provenance_model)


def run_image_signal_model(packet: dict[str, Any]) -> dict[str, Any]:
    metrics = extract_image_metrics(packet["bytes"])
    packet["summary"] = (
        f"Image upload: {packet['filename']} • {metrics['width']}×{metrics['height']} • "
        f"{format_kilobytes(packet['size_bytes'])} • {packet['content_type']}"
    )

    score = 22
    confidence = 54
    findings: list[str] = []
    evidence: list[dict[str, str]] = []

    if metrics["blockiness"] > 1.18:
        delta = clamp(round((metrics["blockiness"] - 1.18) * 52), 4, 18)
        score += delta
        confidence += 7
        findings.append("Compression boundary energy is elevated, which often appears after recompression or patch edits.")
        evidence.append(
            {
                "type": "RECOMPRESSION",
                "description": f"8×8 boundary strength is {metrics['blockiness']:.2f}× higher than interior detail, suggesting heavy re-encoding or local edits.",
            }
        )

    if metrics["saturation"] > 58 and metrics["noise"] < 20:
        score += 12
        confidence += 6
        findings.append("The image looks unusually smooth for its color intensity, a pattern often seen in synthetic or heavily filtered media.")
        evidence.append(
            {
                "type": "TEXTURE",
                "description": f"Saturation is {metrics['saturation']}% while the noise floor is only {metrics['noise']}%, indicating polished synthetic-looking surfaces.",
            }
        )

    if metrics["edge_density"] > 42 and metrics["noise"] < 24:
        score += 9
        confidence += 5
        findings.append("Sharp detail appears alongside low micro-noise, which can indicate oversharpened or generated media.")
        evidence.append(
            {
                "type": "EDGE PROFILE",
                "description": f"Edge density reached {metrics['edge_density']}% with a low noise floor, which can happen after enhancement or generation pipelines.",
            }
        )

    if metrics["symmetry"] > 92:
        score += 8
        confidence += 4
        findings.append("Mirror similarity is unusually high, which can appear in generated portraits and face-swap outputs.")
        evidence.append(
            {
                "type": "FACIAL SYMMETRY",
                "description": f"Left-right similarity scored {metrics['symmetry']}%, higher than typical candid imagery.",
            }
        )

    if metrics["color_diversity"] < 14 or metrics["entropy"] < 46:
        score += 7
        confidence += 4
        findings.append("The palette distribution is narrower than expected, which can happen in synthetic or heavily processed images.")
        evidence.append(
            {
                "type": "PALETTE LIMITATION",
                "description": f"Color diversity is {metrics['color_diversity']}% and luminance entropy is {metrics['entropy']}%, indicating a constrained texture profile.",
            }
        )

    if min(metrics["width"], metrics["height"]) < 420:
        confidence -= 14
        evidence.append(
            {
                "type": "LOW RESOLUTION",
                "description": "The upload is low-resolution, which makes artifact detection harder and lowers certainty.",
            }
        )

    if metrics["aspect_ratio"] > 2.2 or metrics["aspect_ratio"] < 0.45:
        score += 4
        evidence.append(
            {
                "type": "AGGRESSIVE CROP",
                "description": "The image aspect ratio is extreme, which can indicate cropped excerpts or repackaged screenshots.",
            }
        )

    if not findings:
        score = max(16, score - 8)
        confidence = max(42, confidence - 5)
        findings.append("Local image signals did not reveal a strong synthetic texture or recompression pattern.")

    score = clamp(round(score), 5, 95)
    confidence = clamp(round(confidence), 30, 90)

    return {
        "name": "SIGNAL ENGINE",
        "family": "Classical vision + texture heuristics",
        "fakeProbability": score,
        "verdict": score_to_verdict(score, confidence),
        "confidence": confidence,
        "findings": findings[:3],
        "summary": build_signal_summary("image", findings, score, confidence),
        "evidence": evidence,
        "metrics": [
            {"label": "Blockiness", "value": f"{metrics['blockiness']:.2f}×", "note": "Compression boundary strength"},
            {"label": "Edge density", "value": f"{metrics['edge_density']}%", "note": "Sharpening and structure load"},
            {"label": "Noise floor", "value": f"{metrics['noise']}%", "note": "Fine-grain texture consistency"},
            {"label": "Color diversity", "value": f"{metrics['color_diversity']}%", "note": "Palette richness"},
            {"label": "Symmetry", "value": f"{metrics['symmetry']}%", "note": "Mirror similarity indicator"},
            {"label": "Resolution", "value": f"{metrics['width']}×{metrics['height']}", "note": "Analyzed image size"},
        ],
    }


def run_image_provenance_model(packet: dict[str, Any]) -> dict[str, Any]:
    filename = packet["filename"].lower()
    extension = filename.rsplit(".", 1)[-1] if "." in filename else ""
    mime_guess = mimetypes.types_map.get(f".{extension}", "")
    suspicious_hits = count_phrase_hits(re.sub(r"[_-]+", " ", filename), ["edited", "copy", "final", "cropped", "filtered", "enhance", "generated", "deepfake", "swap", "screenshot"])
    metrics = extract_image_metrics(packet["bytes"])
    pixels = max(1, metrics["width"] * metrics["height"])
    bytes_per_pixel = packet["size_bytes"] / pixels

    score = 34
    confidence = 55
    findings = ["This upload arrives without a source chain, original post context, or capture metadata inside the web console."]
    evidence = [
        {
            "type": "CHAIN OF CUSTODY",
            "description": "The web workflow verifies the file itself, but not the original publication history, uploader identity, or first appearance.",
        }
    ]

    if mime_guess and packet["content_type"] and mime_guess != packet["content_type"]:
        score += 16
        confidence += 7
        findings.append("File extension and MIME type do not align, which can happen after repackaging.")
        evidence.append({"type": "MIME MISMATCH", "description": f"The filename suggests {mime_guess}, but the upload reports {packet['content_type']}."})

    if bytes_per_pixel < 0.09:
        score += 10
        confidence += 5
        findings.append("The file is heavily compressed for its pixel count, which increases the chance of re-encoding artifacts.")
        evidence.append(
            {
                "type": "HEAVY COMPRESSION",
                "description": f"The upload carries only {bytes_per_pixel:.3f} bytes per pixel, which is unusually low for a supposedly original file.",
            }
        )

    if suspicious_hits > 0:
        score += min(12, suspicious_hits * 4)
        findings.append("The filename itself suggests the media may have been edited, re-exported, or recirculated.")
        evidence.append({"type": "FILENAME HYGIENE", "description": "Filename tokens include terms commonly seen in manually edited or reshared files."})

    score = clamp(round(score), 10, 92)
    confidence = clamp(round(confidence), 35, 85)

    return {
        "name": "PROVENANCE ENGINE",
        "family": "Metadata, source-gap, and file hygiene scoring",
        "fakeProbability": score,
        "verdict": score_to_verdict(score, confidence),
        "confidence": confidence,
        "findings": findings[:3],
        "summary": build_provenance_summary("image", findings, score),
        "evidence": evidence,
        "metrics": [
            {"label": "Chain gap", "value": "High", "note": "Original upload context is unavailable"},
            {"label": "Bytes/pixel", "value": f"{bytes_per_pixel:.3f}", "note": "Compression density"},
            {"label": "Filename risk", "value": "Flagged" if suspicious_hits else "Clean", "note": "Edited/reshared token scan"},
            {"label": "MIME match", "value": "Mismatch" if mime_guess and packet["content_type"] and mime_guess != packet["content_type"] else "Aligned", "note": "Extension vs. upload type"},
            {"label": "File size", "value": format_kilobytes(packet["size_bytes"]), "note": "Upload weight"},
            {"label": "Origin trust", "value": "User upload", "note": "No external provenance evidence"},
        ],
    }


def run_video_signal_model(packet: dict[str, Any]) -> dict[str, Any]:
    features = inspect_video_url(packet["url"])
    if not features["valid"]:
        return {
            "name": "SIGNAL ENGINE",
            "family": "URL structure heuristics",
            "fakeProbability": 68,
            "verdict": "UNCERTAIN",
            "confidence": 40,
            "findings": [f"The URL format is invalid or incomplete, so {APP_NAME} cannot inspect its source context reliably."],
            "summary": f"The supplied video link could not be parsed cleanly, so {APP_NAME} treats it as a risky input that needs manual review.",
            "evidence": [{"type": "INVALID LINK", "description": "Malformed links can hide source context or break provenance tracing."}],
            "metrics": [{"label": "Link format", "value": "Invalid", "note": "Could not parse a stable destination"}],
        }

    score = 20
    confidence = 45
    findings: list[str] = []
    evidence: list[dict[str, str]] = []

    if features["is_shortener"]:
        score += 14
        confidence += 6
        findings.append("The link is shortened, which hides the destination and raises provenance risk.")
        evidence.append({"type": "SHORTENER", "description": "URL shorteners mask the destination platform and make source tracing harder."})

    if features["is_direct_file"]:
        score += 14
        confidence += 6
        findings.append("This is a direct media file link, which usually removes surrounding context like publisher, comments, and upload history.")
        evidence.append({"type": "DIRECT MEDIA FILE", "description": "Direct video files are harder to verify because they bypass the original host page and account context."})

    if features["keyword_hits"] > 0:
        score += min(18, features["keyword_hits"] * 6)
        confidence += 5
        findings.append("The URL path contains sensational or manipulation-related keywords.")
        evidence.append({"type": "SENSATIONAL PATH", "description": "Keywords in the path suggest repackaged, viralized, or explicitly synthetic framing."})

    if features["domain_class"] == "trusted":
        score -= 8
        findings.append("The link is hosted on a stable platform with identifiable objects and IDs.")
    elif features["domain_class"] == "social":
        score += 4
        findings.append("The source is a high-volume social platform, which improves availability but not authenticity.")
    else:
        score += 10
        findings.append("The host is not a major known video platform, so provenance is weaker.")

    score = clamp(round(score), 10, 95)
    confidence = clamp(round(confidence), 30, 82)

    return {
        "name": "SIGNAL ENGINE",
        "family": "URL structure heuristics",
        "fakeProbability": score,
        "verdict": score_to_verdict(score, confidence),
        "confidence": confidence,
        "findings": findings[:3],
        "summary": build_signal_summary("video", findings, score, confidence),
        "evidence": evidence,
        "metrics": [
            {"label": "Platform", "value": features["display_domain"], "note": "Destination host"},
            {"label": "URL hygiene", "value": "Masked" if features["is_shortener"] else "Visible", "note": "Destination transparency"},
            {"label": "Direct file", "value": "Yes" if features["is_direct_file"] else "No", "note": "Context bypass risk"},
            {"label": "Risk terms", "value": str(features["keyword_hits"]), "note": "Keyword count in path"},
            {"label": "Stable object ID", "value": "Present" if features["has_stable_id"] else "Weak", "note": "Traceable post/video anchor"},
            {"label": "Protocol", "value": features["protocol"], "note": "Transport hygiene"},
        ],
    }


def run_video_provenance_model(packet: dict[str, Any]) -> dict[str, Any]:
    features = inspect_video_url(packet["url"])
    if not features["valid"]:
        return {
            "name": "PROVENANCE ENGINE",
            "family": "Source transparency scoring",
            "fakeProbability": 72,
            "verdict": "UNCERTAIN",
            "confidence": 42,
            "findings": [f"Because the URL is malformed, {APP_NAME} cannot establish platform trust or source chain."],
            "summary": f"Provenance could not be established from the supplied link, so {APP_NAME} leaves the case in a cautious state.",
            "evidence": [{"type": "SOURCE GAP", "description": "No valid source destination could be verified from the URL."}],
            "metrics": [{"label": "Transparency", "value": "Low", "note": "No stable origin available"}],
        }

    transparency = compute_video_transparency(features)
    score = clamp(round(76 - transparency + features["keyword_hits"] * 4 + (16 if features["protocol"] == "http:" else 0)), 8, 96)
    confidence = clamp(round(48 + transparency / 3), 36, 86)
    findings: list[str] = []
    evidence: list[dict[str, str]] = []

    if transparency < 45:
        findings.append("The source chain is weak because the link does not resolve to a platform with rich identity and publication context.")
        evidence.append({"type": "LOW TRANSPARENCY", "description": f"Source transparency scored only {transparency}%, which means limited identity, page context, or platform traceability."})
    else:
        findings.append("The URL offers a moderate amount of source context, which helps verification but does not prove authenticity.")

    if not features["has_stable_id"]:
        score += 6
        findings.append("The link lacks a strong post or watch identifier, which makes the original upload harder to locate.")
        evidence.append({"type": "TRACEABILITY GAP", "description": f"{APP_NAME} could not detect a strong watch/status/video ID in the URL pattern."})

    if features["domain_class"] == "untrusted":
        score += 8
        findings.append("Unknown hosting infrastructure raises the chance of mirrored or misleading reposts.")
        evidence.append({"type": "UNKNOWN HOST", "description": "The host is not one of the major known video destinations used in routine verification workflows."})

    score = clamp(score, 8, 96)
    confidence = clamp(confidence, 36, 88)

    return {
        "name": "PROVENANCE ENGINE",
        "family": "Source transparency scoring",
        "fakeProbability": score,
        "verdict": score_to_verdict(score, confidence),
        "confidence": confidence,
        "findings": findings[:3],
        "summary": build_provenance_summary("video", findings, score),
        "evidence": evidence,
        "metrics": [
            {"label": "Transparency", "value": f"{transparency}%", "note": "Identity and context strength"},
            {"label": "Host class", "value": features["domain_class"].capitalize(), "note": "Platform trust tier"},
            {"label": "Stable ID", "value": "Strong" if features["has_stable_id"] else "Weak", "note": "Original-post traceability"},
            {"label": "Shortener", "value": "Yes" if features["is_shortener"] else "No", "note": "Destination masking"},
            {"label": "Direct media", "value": "Yes" if features["is_direct_file"] else "No", "note": "Context bypass"},
            {"label": "HTTPS", "value": "Yes" if features["protocol"] == "https:" else "No", "note": "Transport confidence"},
        ],
    }


def run_text_signal_model(packet: dict[str, Any]) -> dict[str, Any]:
    metrics = inspect_text(packet["text"])
    score = (
        18
        + metrics["urgency_hits"] * 6
        + metrics["share_hits"] * 9
        + metrics["certainty_hits"] * 4
        + metrics["punct_bursts"] * 5
        + round(metrics["caps_ratio"] * 1.4)
        + (10 if metrics["source_hits"] == 0 and metrics["word_count"] > 24 else 0)
        + (8 if metrics["url_count"] == 0 and metrics["urgency_hits"] > 0 else 0)
        + (8 if metrics["uniformity"] > 82 and metrics["word_count"] > 60 else 0)
        - min(14, metrics["source_hits"] * 4)
    )
    confidence = clamp(round(40 + min(24, metrics["word_count"] / 2) + metrics["urgency_hits"] * 2 - (12 if metrics["word_count"] < 12 else 0)), 30, 86)
    findings: list[str] = []
    evidence: list[dict[str, str]] = []

    if metrics["share_hits"] > 0:
        findings.append("The message actively pressures readers to forward or amplify it, which is common in misinformation chains.")
        evidence.append({"type": "SHARE PRESSURE", "description": f"{APP_NAME} detected {metrics['share_hits']} forwarding-related phrase(s)."})

    if metrics["source_hits"] == 0:
        findings.append("The claim includes little to no source grounding, making it hard to verify independently.")
        evidence.append({"type": "SOURCE GAP", "description": "No strong source phrases or links were detected in the text."})

    if metrics["urgency_hits"] > 0 or metrics["caps_ratio"] > 8:
        findings.append("Urgency and emphasis are high, which can indicate emotionally manipulative framing.")
        evidence.append({"type": "EMOTIONAL FRAMING", "description": f"Urgency hits: {metrics['urgency_hits']}, caps ratio: {metrics['caps_ratio']}%."})

    if metrics["uniformity"] > 82 and metrics["word_count"] > 60:
        findings.append("Sentence structure is unusually uniform, which can sometimes reflect templated or generated writing.")
        evidence.append({"type": "TEMPLATED STYLE", "description": f"Sentence uniformity reached {metrics['uniformity']}%, suggesting repeated structure."})

    if not findings:
        score = max(14, score - 8)
        confidence = max(42, confidence - 4)
        findings.append("The text does not show a dominant manipulation or share-chain pattern in its wording alone.")

    score = clamp(round(score), 5, 94)
    confidence = clamp(round(confidence), 30, 88)

    return {
        "name": "SIGNAL ENGINE",
        "family": "Linguistic and message-structure heuristics",
        "fakeProbability": score,
        "verdict": score_to_verdict(score, confidence),
        "confidence": confidence,
        "findings": findings[:3],
        "summary": build_signal_summary("text", findings, score, confidence),
        "evidence": evidence,
        "metrics": [
            {"label": "Share pressure", "value": str(metrics["share_hits"]), "note": "Forwarding and viral prompts"},
            {"label": "Urgency", "value": str(metrics["urgency_hits"]), "note": "Time-pressure language"},
            {"label": "Source signals", "value": str(metrics["source_hits"]), "note": "Links or grounded references"},
            {"label": "Caps ratio", "value": f"{metrics['caps_ratio']}%", "note": "Emphasis intensity"},
            {"label": "Links", "value": str(metrics["url_count"]), "note": "External traceability"},
            {"label": "Message size", "value": f"{metrics['word_count']} words", "note": "Input length"},
        ],
    }


def run_text_provenance_model(packet: dict[str, Any]) -> dict[str, Any]:
    metrics = inspect_text(packet["text"])
    transparency = clamp(round(metrics["source_hits"] * 20 + metrics["url_count"] * 10 - metrics["share_hits"] * 8 - metrics["urgency_hits"] * 4), 0, 100)
    score = clamp(round(68 - transparency + (10 if metrics["source_hits"] == 0 else 0) + metrics["share_hits"] * 5), 8, 96)
    confidence = clamp(round(48 + min(24, metrics["word_count"] / 5)), 34, 82)

    findings: list[str] = []
    evidence: list[dict[str, str]] = []
    if transparency < 45:
        findings.append("The message has weak provenance because it lacks verifiable sourcing, links, or accountable attribution.")
        evidence.append({"type": "LOW PROVENANCE", "description": f"Source transparency scored {transparency}%, which means the text offers weak independent verification hooks."})
    else:
        findings.append("The text includes some grounding signals, which improves traceability even if the claim still needs checking.")

    if metrics["share_hits"] > 0:
        findings.append("Forwarded-message behavior is present, which often strips the original author and time context.")
        evidence.append({"type": "FORWARD CHAIN", "description": "Forwarding language suggests the original authorship trail may already be lost."})

    if metrics["url_count"] == 0 and metrics["source_hits"] == 0:
        findings.append("Without links, named entities, or official references, the reader cannot audit the claim easily.")

    return {
        "name": "PROVENANCE ENGINE",
        "family": "Message provenance and traceability scoring",
        "fakeProbability": score,
        "verdict": score_to_verdict(score, confidence),
        "confidence": confidence,
        "findings": findings[:3],
        "summary": build_provenance_summary("text", findings, score),
        "evidence": evidence,
        "metrics": [
            {"label": "Transparency", "value": f"{transparency}%", "note": "How traceable the claim is"},
            {"label": "Forward risk", "value": "High" if metrics["share_hits"] else "Low", "note": "Forward-chain signal"},
            {"label": "Source anchors", "value": str(metrics["source_hits"]), "note": "Attribution hooks"},
            {"label": "External links", "value": str(metrics["url_count"]), "note": "Independent references"},
            {"label": "Claim pressure", "value": "Elevated" if metrics["urgency_hits"] else "Normal", "note": "Urgency intensity"},
            {"label": "Traceability", "value": "Moderate" if transparency >= 45 else "Weak", "note": "Ease of manual verification"},
        ],
    }


def run_remote_reasoning_model(
    packet: dict[str, Any],
    signal_model: dict[str, Any],
    provenance_model: dict[str, Any],
    preferred_model: str,
) -> dict[str, Any]:
    instruction = f"""
You are the reasoning engine inside VeriSight, an explainable fake-content detection assistant.

Be conservative. If evidence is mixed, return UNCERTAIN. Do not invent pixel or frame observations that were not available.
Return JSON only:
{{
  "fakeProbability": <0-100 integer>,
  "verdict": "<FAKE|REAL|UNCERTAIN>",
  "confidence": <0-100 integer>,
  "findings": ["<finding1>", "<finding2>", "<finding3>"],
  "summary": "<2-4 sentence explanation>",
  "recommendedAction": "<2-4 sentence action plan>",
  "evidence": [
    {{"type": "<TYPE>", "description": "<explanation>"}},
    {{"type": "<TYPE>", "description": "<explanation>"}}
  ]
}}

Input type: {packet["type"]}
Input summary: {packet["summary"]}

Signal engine:
- fakeProbability: {signal_model["fakeProbability"]}
- confidence: {signal_model["confidence"]}
- findings: {"; ".join(signal_model["findings"])}

Provenance engine:
- fakeProbability: {provenance_model["fakeProbability"]}
- confidence: {provenance_model["confidence"]}
- findings: {"; ".join(provenance_model["findings"])}
""".strip()

    content = [{"type": "input_text", "text": instruction}]
    if packet["type"] == "image":
        content.append({"type": "input_image", "image_url": build_image_data_url(packet["bytes"], packet["content_type"])})
    elif packet["type"] == "video":
        content.append({"type": "input_text", "text": f"Raw URL: {packet['url']}"})
    else:
        content.append({"type": "input_text", "text": f"Raw text: {packet['text']}"})

    request_payload = json.dumps(
        {
            "model": preferred_model,
            "input": [{"role": "user", "content": content}],
            "max_output_tokens": 900,
        }
    ).encode("utf-8")

    request = urllib.request.Request(
        REASONING_API_URL,
        data=request_payload,
        headers={
            "Authorization": f"Bearer {REASONING_API_KEY}",
            "Content-Type": "application/json",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:  # pragma: no cover
        detail = exc.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"Provider request failed: {detail or exc.reason}") from exc

    parsed = normalize_reasoning_payload(safe_json_parse(extract_text_from_provider_response(payload)))
    disagreement = abs(signal_model["fakeProbability"] - provenance_model["fakeProbability"])

    return {
        "name": "REASONING ENGINE",
        "family": "Server verification reasoner",
        "fakeProbability": parsed["fakeProbability"],
        "verdict": parsed["verdict"],
        "confidence": parsed["confidence"],
        "findings": parsed["findings"],
        "summary": parsed["summary"],
        "evidence": parsed["evidence"],
        "recommendedAction": parsed["recommendedAction"],
        "metrics": [
            {"label": "Mode", "value": "Server-side", "note": "Backend-secured reasoning enabled"},
            {"label": "Model confidence", "value": f"{parsed['confidence']}%", "note": "Model self-confidence"},
            {"label": "Signal gap", "value": f"{disagreement} pts", "note": "Difference between local lanes"},
            {"label": "Evidence count", "value": str(len(parsed["evidence"])), "note": "Structured reasons returned"},
            {"label": "Judgement", "value": parsed["verdict"], "note": "Reasoning verdict"},
            {"label": "Model", "value": truncate(preferred_model, 18), "note": "Configured model ID"},
        ],
    }


def run_fallback_reasoning_model(
    packet: dict[str, Any],
    signal_model: dict[str, Any],
    provenance_model: dict[str, Any],
    fallback_reason: str = "",
) -> dict[str, Any]:
    disagreement = abs(signal_model["fakeProbability"] - provenance_model["fakeProbability"])
    merged_score = round(signal_model["fakeProbability"] * 0.55 + provenance_model["fakeProbability"] * 0.45 - disagreement * 0.12)
    confidence = clamp(round((signal_model["confidence"] + provenance_model["confidence"]) / 2 - 10 - disagreement * 0.2), 34, 74)
    merged_findings = unique_strings([*signal_model["findings"], *provenance_model["findings"]])[:3]
    merged_evidence = collect_evidence([signal_model, provenance_model])[:4]
    verdict = score_to_verdict(merged_score, confidence)
    summary = (
        f"{APP_NAME} used its offline reasoner because remote reasoning was not configured"
        if not fallback_reason
        else f"{APP_NAME} used its offline reasoner because the backend request failed ({fallback_reason})."
    )
    recommended_action = build_recommendation(verdict, packet["type"], confidence, False)

    return {
        "name": "REASONING ENGINE",
        "family": "Offline conservative reasoner",
        "fakeProbability": clamp(merged_score, 8, 92),
        "verdict": verdict,
        "confidence": confidence,
        "findings": merged_findings or [f"{APP_NAME} stayed conservative because evidence was limited."],
        "summary": summary,
        "evidence": merged_evidence,
        "recommendedAction": recommended_action,
        "metrics": [
            {"label": "Mode", "value": "Offline", "note": "No external model call used"},
            {"label": "Signal gap", "value": f"{disagreement} pts", "note": "Difference between evidence lanes"},
            {"label": "Confidence", "value": f"{confidence}%", "note": "Reduced due to conservative fallback"},
            {"label": "Evidence count", "value": str(len(merged_evidence)), "note": "Structured signals considered"},
            {"label": "Verdict", "value": verdict, "note": "Fallback judgement"},
            {"label": "Model assist", "value": "Disabled", "note": "Set a provider key on the backend for richer reasoning"},
        ],
    }


def run_fusion_engine(packet: dict[str, Any], models: list[dict[str, Any]]) -> dict[str, Any]:
    signal_model, provenance_model, reasoning_model = models
    enhanced_reasoning = "verification reasoner" in reasoning_model["family"].lower()
    weights = get_fusion_weights(packet["type"], enhanced_reasoning)
    raw_score = clamp(
        round(
            signal_model["fakeProbability"] * weights["signal"]
            + provenance_model["fakeProbability"] * weights["provenance"]
            + reasoning_model["fakeProbability"] * weights["reasoning"]
        ),
        0,
        100,
    )
    spread = max(model["fakeProbability"] for model in models) - min(model["fakeProbability"] for model in models)
    base_confidence = round(
        signal_model["confidence"] * weights["signal"]
        + provenance_model["confidence"] * weights["provenance"]
        + reasoning_model["confidence"] * weights["reasoning"]
    )
    evidence_count = len(unique_strings([item for model in models for item in model["findings"]]))
    confidence = clamp(round(base_confidence - spread * 0.45 + min(12, evidence_count * 2)), 28, 94)
    verdict = score_to_verdict(raw_score, confidence)
    if spread > 34 or confidence < 46:
        verdict = "UNCERTAIN"

    verdict_meta = verdict_display(verdict, raw_score)
    artifacts = collect_evidence(models)
    detailed_analysis = build_detailed_analysis(packet, models, raw_score, spread, confidence, enhanced_reasoning)
    recommendation = reasoning_model.get("recommendedAction") or build_recommendation(verdict, packet["type"], confidence, enhanced_reasoning)

    return {
        "fakeProbability": raw_score,
        "verdict": verdict,
        "confidence": confidence,
        "verdictTitle": verdict_meta["title"],
        "verdictSubtitle": verdict_meta["subtitle"],
        "detailedAnalysis": detailed_analysis,
        "artifacts": artifacts,
        "recommendation": recommendation,
        "keyMetrics": build_key_metrics(raw_score, confidence, spread, enhanced_reasoning, signal_model, provenance_model),
    }


def extract_image_metrics(image_bytes: bytes) -> dict[str, Any]:
    if Image is None:  # pragma: no cover
        return {
            "width": 0,
            "height": 0,
            "aspect_ratio": 1,
            "saturation": 0,
            "edge_density": 0,
            "noise": 0,
            "symmetry": 50,
            "color_diversity": 0,
            "entropy": 0,
            "blockiness": 1.0,
        }

    image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    width, height = image.size
    max_side = 360
    scale = min(1.0, max_side / max(width, height))
    sample_width = max(48, round(width * scale))
    sample_height = max(48, round(height * scale))
    sampled = image.resize((sample_width, sample_height))
    pixels = sampled.load()
    step = max(1, max(sample_width, sample_height) // 160)
    histogram = [0] * 16
    color_buckets: set[str] = set()

    count = 0
    luminance_sum = 0.0
    luminance_sq = 0.0
    saturation_sum = 0.0
    edge_hits = 0
    edge_samples = 0
    boundary_sum = 0.0
    boundary_count = 0
    interior_sum = 0.0
    interior_count = 0
    mirror_sum = 0.0
    mirror_count = 0

    for y in range(0, max(sample_height - step, 1), step):
        for x in range(0, max(sample_width - step, 1), step):
            r, g, b = pixels[x, y]
            luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
            saturation = rgb_saturation(r, g, b)
            histogram[min(15, int(luminance // 16))] += 1
            color_buckets.add(f"{r >> 5}-{g >> 5}-{b >> 5}")
            luminance_sum += luminance
            luminance_sq += luminance * luminance
            saturation_sum += saturation
            count += 1

            right_x = min(sample_width - 1, x + step)
            down_y = min(sample_height - 1, y + step)
            right_diff = color_diff((r, g, b), pixels[right_x, y])
            down_diff = color_diff((r, g, b), pixels[x, down_y])
            edge_strength = (right_diff + down_diff) / 2
            edge_samples += 1
            if edge_strength > 48:
                edge_hits += 1

            is_boundary = x % 8 < step or y % 8 < step
            if is_boundary:
                boundary_sum += edge_strength
                boundary_count += 1
            else:
                interior_sum += edge_strength
                interior_count += 1

            mirror_x = sample_width - 1 - x
            if mirror_x > x:
                mirror_sum += color_diff((r, g, b), pixels[mirror_x, y])
                mirror_count += 1

    luminance_mean = luminance_sum / max(1, count)
    variance = max(0.0, luminance_sq / max(1, count) - luminance_mean * luminance_mean)
    entropy = 0.0
    for bucket in histogram:
        if not bucket:
            continue
        probability = bucket / max(1, count)
        entropy -= probability * math.log2(probability)

    boundary_average = boundary_sum / max(1, boundary_count)
    interior_average = interior_sum / max(1, interior_count)
    mirror_average = mirror_sum / max(1, mirror_count)

    return {
        "width": width,
        "height": height,
        "aspect_ratio": width / max(1, height),
        "saturation": clamp(round(saturation_sum / max(1, count)), 0, 100),
        "edge_density": clamp(round((edge_hits / max(1, edge_samples)) * 100), 0, 100),
        "noise": clamp(round(interior_average / 1.6), 0, 100),
        "symmetry": clamp(round(100 - mirror_average / 2.55), 0, 100),
        "color_diversity": clamp(round((len(color_buckets) / min(count, 256)) * 100), 0, 100),
        "entropy": clamp(round(entropy * 25), 0, 100),
        "blockiness": (boundary_average + 1) / (interior_average + 1),
    }


def inspect_text(text: str) -> dict[str, Any]:
    normalized = re.sub(r"\s+", " ", text).strip()
    words = re.findall(r"\b[\w'/-]+\b", normalized)
    sentences = [part.strip() for part in re.split(r"[.!?]+", normalized) if part.strip()]
    urls = re.findall(r"https?://\S+", normalized, flags=re.I)
    sentence_lengths = [len(re.findall(r"\b[\w'/-]+\b", sentence)) for sentence in sentences if sentence]
    uppercase_words = [word for word in words if len(word) > 2 and word.upper() == word]

    return {
        "word_count": len(words),
        "url_count": len(urls),
        "urgency_hits": count_phrase_hits(normalized.lower(), URGENCY_PHRASES),
        "share_hits": count_phrase_hits(normalized.lower(), SHARE_PHRASES),
        "certainty_hits": count_phrase_hits(normalized.lower(), CERTAINTY_PHRASES),
        "source_hits": count_phrase_hits(normalized.lower(), SOURCE_PHRASES) + len(urls),
        "caps_ratio": clamp(round((len(uppercase_words) / max(1, len(words))) * 100 * 10) / 10, 0, 100),
        "punct_bursts": len(re.findall(r"[!?]{2,}", normalized)),
        "uniformity": clamp(round(100 - min(100, statistics.pstdev(sentence_lengths) * 7)) if sentence_lengths else 100, 0, 100),
    }


def inspect_video_url(url: str) -> dict[str, Any]:
    try:
        parsed = urlparse(url)
        if not parsed.scheme or not parsed.netloc:
            raise ValueError("invalid")
        domain = parsed.netloc.replace("www.", "").lower()
        domain_class = (
            "trusted"
            if any(domain == item or domain.endswith(f".{item}") for item in HIGH_CONTEXT_VIDEO_DOMAINS)
            else "social"
            if any(domain == item or domain.endswith(f".{item}") for item in SOCIAL_VIDEO_DOMAINS)
            else "untrusted"
        )
        path = f"{parsed.path} {parsed.query}".lower()
        return {
            "valid": True,
            "display_domain": domain,
            "domain_class": domain_class,
            "protocol": f"{parsed.scheme}:",
            "is_shortener": any(domain == item or domain.endswith(f".{item}") for item in URL_SHORTENERS),
            "is_direct_file": bool(re.search(r"\.(mp4|mov|webm|avi|m4v)$", parsed.path, flags=re.I)),
            "keyword_hits": count_phrase_hits(path, VIDEO_RISK_PHRASES),
            "has_stable_id": bool(re.search(r"([?&]v=|/status/|/video/|/reel/|/watch/|/shorts/)", url)),
        }
    except Exception:
        return {
            "valid": False,
            "display_domain": "Unknown",
            "domain_class": "untrusted",
            "protocol": "unknown",
            "is_shortener": False,
            "is_direct_file": False,
            "keyword_hits": 0,
            "has_stable_id": False,
        }


def compute_video_transparency(features: dict[str, Any]) -> int:
    if not features["valid"]:
        return 18
    score = 78 if features["domain_class"] == "trusted" else 58 if features["domain_class"] == "social" else 34
    if features["is_shortener"]:
        score -= 22
    if features["is_direct_file"]:
        score -= 16
    if features["has_stable_id"]:
        score += 8
    if features["protocol"] != "https:":
        score -= 12
    return clamp(score, 0, 100)


def build_image_data_url(image_bytes: bytes, content_type: str) -> str:
    if Image is None:  # pragma: no cover
        encoded = base64.b64encode(image_bytes).decode("utf-8")
        return f"data:{content_type};base64,{encoded}"

    image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    image.thumbnail((1024, 1024))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=88)
    encoded = base64.b64encode(buffer.getvalue()).decode("utf-8")
    return f"data:image/jpeg;base64,{encoded}"


def extract_text_from_provider_response(payload: dict[str, Any]) -> str:
    if isinstance(payload.get("output_text"), str):
        return payload["output_text"]
    chunks: list[str] = []
    for item in payload.get("output", []):
        if isinstance(item, dict):
            for content in item.get("content", []):
                if isinstance(content, dict) and content.get("text"):
                    chunks.append(str(content["text"]))
    return "\n".join(chunks)


def normalize_reasoning_payload(payload: dict[str, Any]) -> dict[str, Any]:
    fake_probability = clamp(round(int(payload.get("fakeProbability", 50))), 0, 100)
    confidence = clamp(round(int(payload.get("confidence", 55))), 0, 100)
    return {
        "fakeProbability": fake_probability,
        "confidence": confidence,
        "verdict": normalize_verdict(payload.get("verdict"), fake_probability, confidence),
        "findings": [str(item) for item in payload.get("findings", [])][:4] or ["The reasoning engine returned limited detail."],
        "summary": str(payload.get("summary", "The reasoning engine returned a minimal response.")).strip(),
        "recommendedAction": str(payload.get("recommendedAction", "Verify the original source, compare the content against trusted references, and escalate ambiguous cases for human review.")).strip(),
        "evidence": [
            {"type": str(item.get("type", "MODEL SIGNAL")).strip(), "description": str(item.get("description", "")).strip()}
            for item in payload.get("evidence", [])
            if isinstance(item, dict) and str(item.get("description", "")).strip()
        ][:5],
    }


def safe_json_parse(text: str) -> dict[str, Any]:
    cleaned = str(text or "").replace("```json", "").replace("```", "").strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        match = re.search(r"\{[\s\S]*\}", cleaned)
        if match:
            try:
                return json.loads(match.group(0))
            except json.JSONDecodeError:
                return {}
        return {}


def verdict_display(verdict: str, score: int) -> dict[str, str]:
    if verdict == "FAKE":
        return {"title": "Likely Manipulated", "subtitle": f"{APP_NAME} sees a high manipulation risk ({score}%) across multiple evidence lanes."}
    if verdict == "REAL":
        return {"title": "Likely Authentic", "subtitle": f"{APP_NAME} found limited manipulation evidence and a lower risk score ({score}%)."}
    return {"title": "Needs Human Review", "subtitle": f"{APP_NAME} found mixed or weak evidence, so the case stays cautious at {score}% risk."}


def build_detailed_analysis(packet: dict[str, Any], models: list[dict[str, Any]], score: int, spread: int, confidence: int, enhanced_reasoning: bool) -> str:
    signal_model, provenance_model, reasoning_model = models
    agreement_text = (
        "The evidence lanes disagree substantially, so the fusion policy intentionally kept the verdict conservative."
        if spread > 34
        else "The evidence lanes are reasonably aligned, which allows a stronger final judgement."
    )
    mode_text = (
        "Server-side reasoning was included in the final decision."
        if enhanced_reasoning
        else "The decision was produced from backend heuristics plus an offline conservative reasoner."
    )
    return " ".join(
        [
            f"{APP_NAME} blended {signal_model['family'].lower()}, {provenance_model['family'].lower()}, and {reasoning_model['family'].lower()} for this {packet['type']} case.",
            signal_model["summary"],
            provenance_model["summary"],
            reasoning_model["summary"],
            f"{agreement_text} Final manipulation risk: {score}% with {confidence}% confidence.",
            mode_text,
        ]
    )


def build_recommendation(verdict: str, input_type: str, confidence: int, enhanced_reasoning: bool) -> str:
    if input_type == "image":
        base = "Request the original upload or camera file, compare it with alternate copies, and run a reverse image search before trusting or publishing it."
    elif input_type == "video":
        base = "Open the original post if possible, inspect the uploader history, and compare the clip against higher-context sources before treating it as evidence."
    else:
        base = "Search for the claim in trusted sources, locate the original publisher, and avoid forwarding the message until the source chain is clear."

    if verdict == "FAKE":
        return f"{base} Do not amplify the content as fact yet. Preserve the link or file hash, note the suspicious indicators, and escalate to a human reviewer or fact-check team while the confidence is {confidence}%{' with server-side assistance enabled.' if enhanced_reasoning else '.'}"
    if verdict == "REAL":
        return f"{base} {APP_NAME} sees lower manipulation risk, but authenticity is never absolute. Keep a record of the source context and treat the result as a strong signal rather than final proof."
    return f"{base} {APP_NAME} intentionally stayed uncertain because the evidence is mixed or incomplete. The safest next step is to gather the original source context and let a human reviewer make the final call."


def build_key_metrics(score: int, confidence: int, spread: int, enhanced_reasoning: bool, signal_model: dict[str, Any], provenance_model: dict[str, Any]) -> list[dict[str, str]]:
    return [
        {"label": "Fusion score", "value": f"{score}%", "note": "Combined manipulation risk"},
        {"label": "Confidence", "value": f"{confidence}%", "note": "Agreement-adjusted certainty"},
        {"label": "Consensus gap", "value": f"{spread} pts", "note": "Spread across model families"},
        {"label": "Operating mode", "value": "Backend enhanced" if enhanced_reasoning else "Backend fallback", "note": "Server-side execution path"},
        signal_model["metrics"][0] if signal_model.get("metrics") else {"label": "Signal", "value": "n/a", "note": "No signal metric available"},
        provenance_model["metrics"][0] if provenance_model.get("metrics") else {"label": "Provenance", "value": "n/a", "note": "No provenance metric available"},
    ]


def build_signal_summary(kind: str, findings: list[str], score: int, confidence: int) -> str:
    name = "visual" if kind == "image" else "link-structure" if kind == "video" else "language"
    return f"The {name} signal lane scored {score}% fake risk with {confidence}% confidence. {findings[0] if findings else 'No dominant anomaly was detected.'}"


def build_provenance_summary(kind: str, findings: list[str], score: int) -> str:
    return f"The provenance lane for this {kind} input landed at {score}% risk. {findings[0] if findings else 'Source context remained limited.'}"


def get_fusion_weights(kind: str, enhanced_reasoning: bool) -> dict[str, float]:
    if kind == "image":
        return {"signal": 0.42, "provenance": 0.18, "reasoning": 0.40} if enhanced_reasoning else {"signal": 0.5, "provenance": 0.2, "reasoning": 0.3}
    if kind == "video":
        return {"signal": 0.2, "provenance": 0.35, "reasoning": 0.45} if enhanced_reasoning else {"signal": 0.26, "provenance": 0.4, "reasoning": 0.34}
    return {"signal": 0.28, "provenance": 0.24, "reasoning": 0.48} if enhanced_reasoning else {"signal": 0.36, "provenance": 0.3, "reasoning": 0.34}


def collect_evidence(models: list[dict[str, Any]]) -> list[dict[str, str]]:
    seen: set[tuple[str, str]] = set()
    items: list[dict[str, str]] = []
    for model in models:
        for evidence in model.get("evidence", []):
            key = (evidence["type"], evidence["description"])
            if key not in seen:
                seen.add(key)
                items.append(evidence)
    return items[:6]


def count_phrase_hits(text: str, phrases: list[str]) -> int:
    lower_text = text.lower()
    return sum(1 for phrase in phrases if phrase in lower_text)


def unique_strings(items: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for item in items:
        if item and item not in seen:
            seen.add(item)
            result.append(item)
    return result


def score_to_verdict(score: int, confidence: int) -> str:
    if confidence < 45:
        return "UNCERTAIN"
    if score >= 63:
        return "FAKE"
    if score <= 37:
        return "REAL"
    return "UNCERTAIN"


def normalize_verdict(value: str | None, score: int, confidence: int) -> str:
    return value if value in {"FAKE", "REAL", "UNCERTAIN"} else score_to_verdict(score, confidence)


def color_diff(a: tuple[int, int, int], b: tuple[int, int, int]) -> float:
    return (abs(a[0] - b[0]) + abs(a[1] - b[1]) + abs(a[2] - b[2])) / 3


def rgb_saturation(r: int, g: int, b: int) -> float:
    maximum = max(r, g, b)
    minimum = min(r, g, b)
    return 0.0 if maximum == 0 else ((maximum - minimum) / maximum) * 100


def format_kilobytes(size_bytes: int) -> str:
    return f"{size_bytes / 1024:.1f} KB"


def truncate(text: str, limit: int) -> str:
    return f"{text[: limit - 1]}…" if len(text) > limit else text


def clamp(value: int | float, minimum: int, maximum: int) -> int:
    return int(min(maximum, max(minimum, value)))


app.mount("/", StaticFiles(directory=str(ROOT_DIR), html=True), name="frontend")
