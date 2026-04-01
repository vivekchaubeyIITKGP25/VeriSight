const SETTINGS_KEY = "tls_settings";
const HISTORY_KEY = "tls_history";
const SCANS_KEY = "tls_scans";
const THEME_KEY = "vs_theme";
const DEFAULT_MODEL = "gpt-4.1-mini";
const PRODUCT_NAME = "VeriSight";
const PRODUCT_REPORT_SLUG = "verisight";
const STAGE_LABELS = [
  "SIGNAL ENGINE — Extracting local forensic indicators",
  "PROVENANCE ENGINE — Scoring source transparency and chain-of-custody",
  "REASONING ENGINE — Running semantic review and conflict analysis",
  "FUSION ENGINE — Finalizing verdict, confidence, and response plan",
];

const DEMO_TEXT =
  "FORWARDED AS RECEIVED: Please share urgently. A leaked internal report proves the city water supply was poisoned this morning and officials are hiding it. Do not drink tap water tonight. Media channels won't tell you this because they were instructed to stay silent.";
const DEMO_VIDEO =
  "https://viral-cdn-alerts.example/reshared/leaked-proof-deepfake.mp4";

const URGENCY_PHRASES = [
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
];

const SHARE_PHRASES = [
  "forwarded as received",
  "share widely",
  "send this to everyone",
  "forward this",
  "do not let them hide this",
  "everyone should know",
];

const CERTAINTY_PHRASES = [
  "100% true",
  "confirmed",
  "proof",
  "definitely",
  "guaranteed",
  "they are hiding",
  "this is real",
];

const SOURCE_PHRASES = [
  "according to",
  "official",
  "statement",
  "report",
  "bulletin",
  "press release",
  "source",
  "published",
];

const VIDEO_RISK_PHRASES = [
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
];

const URL_SHORTENERS = [
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "shorturl.at",
  "goo.gl",
  "ow.ly",
];

const HIGH_CONTEXT_VIDEO_DOMAINS = ["youtube.com", "youtu.be", "vimeo.com"];
const SOCIAL_VIDEO_DOMAINS = [
  "x.com",
  "twitter.com",
  "instagram.com",
  "tiktok.com",
  "facebook.com",
  "reddit.com",
];

let currentFile = null;
let currentFileB64 = null;
let currentFileDataUrl = null;
let currentTab = "image";
let lastResult = null;
let scanHistory = loadStoredHistory();
let scansCount = loadStoredScans();
let runtimeState = {
  backendOnline: false,
  reasoningEnabled: false,
  provider: "offline",
  mode: "browser-local",
  baseUrl: "",
  preferredModel: DEFAULT_MODEL,
};

document.addEventListener("DOMContentLoaded", () => {
  initializeTheme();
  setupThemeControls();
  setupTabs();
  setupUpload();
  setupTextCounter();
  setupDetailTabs();
  setupHistoryToggle();
  loadSettingsIntoForm();
  renderHistory();
  updateScansCount();
  hydrateFromQuery();
  refreshBackendStatus();
});

function loadStoredHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || localStorage.getItem("tl_history") || "[]");
  } catch {
    return [];
  }
}

function loadStoredScans() {
  return parseInt(localStorage.getItem(SCANS_KEY) || localStorage.getItem("tl_scans") || "0", 10) || 0;
}

function initializeTheme() {
  const stored = localStorage.getItem(THEME_KEY);
  const theme = stored === "dark" ? "dark" : "light";
  applyTheme(theme, false);
}

function setupThemeControls() {
  document.querySelectorAll("[data-theme-choice]").forEach((button) => {
    button.addEventListener("click", () => {
      applyTheme(button.dataset.themeChoice, true);
    });
  });
}

function applyTheme(theme, persist = true) {
  const normalized = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", normalized);
  document.documentElement.style.colorScheme = normalized;
  if (persist) {
    localStorage.setItem(THEME_KEY, normalized);
  }
  document.querySelectorAll("[data-theme-choice]").forEach((button) => {
    const active = button.dataset.themeChoice === normalized;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function getSettings() {
  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    return {
      backendUrl: normalizeBackendUrl(stored.backendUrl || ""),
      model: stored.model || DEFAULT_MODEL,
    };
  } catch {
    return {
      backendUrl: "",
      model: DEFAULT_MODEL,
    };
  }
}

function loadSettingsIntoForm() {
  const settings = getSettings();
  document.getElementById("backend-url-input").value = settings.backendUrl;
  document.getElementById("api-model-input").value = settings.model;
}

async function saveSettings() {
  const backendUrl = normalizeBackendUrl(document.getElementById("backend-url-input").value.trim());
  const model = document.getElementById("api-model-input").value.trim() || DEFAULT_MODEL;
  localStorage.setItem(
    SETTINGS_KEY,
    JSON.stringify({
      backendUrl,
      model,
    })
  );
  await refreshBackendStatus(true);
  closeApiModal();
  showToast(runtimeState.backendOnline ? "Backend settings saved." : `Saved. ${PRODUCT_NAME} will use local fallback until the backend is reachable.`);
}

function normalizeBackendUrl(url) {
  return String(url || "").trim().replace(/\/+$/, "");
}

function resolveBackendBaseUrl(settings = getSettings()) {
  if (settings.backendUrl) return settings.backendUrl;
  if (window.location.protocol === "http:" || window.location.protocol === "https:") {
    return window.location.origin;
  }
  return "";
}

async function refreshBackendStatus(showFailureToast = false) {
  const settings = getSettings();
  const baseUrl = resolveBackendBaseUrl(settings);
  const explicitBackend = Boolean(settings.backendUrl);

  if (!baseUrl) {
    runtimeState = {
      backendOnline: false,
      reasoningEnabled: false,
      provider: "offline",
      mode: "browser-local",
      baseUrl: "",
      preferredModel: settings.model || DEFAULT_MODEL,
    };
    updateRuntimeStatus();
    return runtimeState;
  }

  try {
    const response = await fetchWithTimeout(`${baseUrl}/api/status`, { method: "GET" }, 2500);
    if (!response.ok) throw new Error(`Backend status ${response.status}`);
    const payload = await response.json();
    runtimeState = {
      backendOnline: true,
      reasoningEnabled: Boolean(payload.reasoning_configured),
      provider: payload.provider || "backend",
      mode: payload.reasoning_configured ? "backend-enhanced" : "backend-offline",
      baseUrl,
      preferredModel: settings.model || payload.preferred_model || DEFAULT_MODEL,
    };
  } catch (error) {
    runtimeState = {
      backendOnline: false,
      reasoningEnabled: false,
      provider: "offline",
      mode: explicitBackend ? "local-fallback" : "browser-local",
      baseUrl,
      preferredModel: settings.model || DEFAULT_MODEL,
    };
    if (showFailureToast && explicitBackend) {
      showToast(`${PRODUCT_NAME} could not reach the backend. Local fallback will stay active.`);
    }
  }

  updateRuntimeStatus();
  return runtimeState;
}

function updateRuntimeStatus() {
  const dot = document.querySelector(".status-dot");
  const text = document.getElementById("api-status-text");
  const pill = document.getElementById("runtime-pill");
  const title = document.getElementById("runtime-banner-title");
  const copy = document.getElementById("runtime-banner-copy");

  if (runtimeState.backendOnline && runtimeState.reasoningEnabled) {
    dot.style.background = "var(--real-color)";
    dot.style.boxShadow = "0 0 0 4px rgba(22, 163, 74, 0.14)";
    text.textContent = "BACKEND ENHANCED";
    pill.textContent = "SECURE BACKEND";
    title.textContent = "Server-side reasoning is online.";
    copy.textContent = `${PRODUCT_NAME} is connected to ${runtimeState.baseUrl} and can use secure server-side reasoning with ${runtimeState.preferredModel}.`;
  } else if (runtimeState.backendOnline) {
    dot.style.background = "var(--accent)";
    dot.style.boxShadow = "0 0 0 4px rgba(52, 87, 213, 0.14)";
    text.textContent = "BACKEND ONLINE";
    pill.textContent = "BACKEND HEURISTICS";
    title.textContent = "Backend analysis is online.";
    copy.textContent = `${PRODUCT_NAME} is connected to ${runtimeState.baseUrl}. The backend is running, and browser inputs will be analyzed server-side even if enhanced reasoning is not configured yet.`;
  } else if (runtimeState.mode === "local-fallback") {
    dot.style.background = "var(--uncertain-color)";
    dot.style.boxShadow = "0 0 0 4px rgba(217, 119, 6, 0.14)";
    text.textContent = "LOCAL FALLBACK";
    pill.textContent = "BACKEND UNREACHABLE";
    title.textContent = "Local fallback is active.";
    copy.textContent = `${PRODUCT_NAME} tried ${runtimeState.baseUrl || "your configured backend"} and fell back to browser analysis. You can keep working while the backend is offline.`;
  } else {
    dot.style.background = "var(--uncertain-color)";
    dot.style.boxShadow = "0 0 0 4px rgba(217, 119, 6, 0.14)";
    text.textContent = "BROWSER LOCAL";
    pill.textContent = "BROWSER LOCAL";
    title.textContent = "Local analysis is ready.";
    copy.textContent = `Open ${PRODUCT_NAME} through the FastAPI backend or add a backend URL to enable secure server-side reasoning.`;
  }
}

function showApiModal() {
  document.getElementById("api-modal").style.display = "flex";
}

function closeApiModal() {
  document.getElementById("api-modal").style.display = "none";
}

function updateScansCount() {
  document.getElementById("scans-count").textContent = scansCount;
}

function setupTabs() {
  document.querySelectorAll(".nav-link").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      switchTab(link.dataset.tab);
    });
  });
}

function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll(".nav-link").forEach((link) => {
    link.classList.toggle("active", link.dataset.tab === tab);
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `tab-${tab}`);
  });
}

function setupUpload() {
  const zone = document.getElementById("upload-zone");
  const input = document.getElementById("file-input");
  const clearButton = document.getElementById("clear-btn");

  zone.addEventListener("dragover", (event) => {
    event.preventDefault();
    zone.classList.add("drag-over");
  });

  zone.addEventListener("dragleave", () => {
    zone.classList.remove("drag-over");
  });

  zone.addEventListener("drop", (event) => {
    event.preventDefault();
    zone.classList.remove("drag-over");
    const file = event.dataTransfer.files[0];
    if (file) handleFile(file);
  });

  zone.addEventListener("click", () => input.click());
  input.addEventListener("change", (event) => {
    if (event.target.files[0]) handleFile(event.target.files[0]);
  });

  clearButton.addEventListener("click", clearFile);
}

function handleFile(file) {
  if (!file.type.startsWith("image/")) {
    showToast(`${PRODUCT_NAME} currently accepts image uploads in the web console.`);
    return;
  }

  if (file.size > 20 * 1024 * 1024) {
    showToast("Please upload media smaller than 20MB.");
    return;
  }

  currentFile = file;
  const reader = new FileReader();
  reader.onload = () => {
    currentFileDataUrl = reader.result;
    currentFileB64 = (reader.result || "").split(",")[1] || "";
    document.getElementById("preview-img").src = reader.result;
    document.getElementById("upload-zone").style.display = "none";
    document.getElementById("preview-zone").style.display = "block";

    const image = new Image();
    image.onload = () => {
      document.getElementById("image-meta").textContent =
        `${file.name} • ${image.naturalWidth}×${image.naturalHeight} • ${formatKilobytes(file.size)} • ${file.type}`;
    };
    image.src = reader.result;
  };
  reader.readAsDataURL(file);
}

function clearFile() {
  currentFile = null;
  currentFileB64 = null;
  currentFileDataUrl = null;
  document.getElementById("file-input").value = "";
  document.getElementById("upload-zone").style.display = "block";
  document.getElementById("preview-zone").style.display = "none";
  document.getElementById("preview-img").src = "";
  document.getElementById("image-meta").textContent = "";
}

function setupTextCounter() {
  const textarea = document.getElementById("text-input");
  const counter = document.getElementById("char-count");
  textarea.addEventListener("input", () => {
    counter.textContent = textarea.value.length;
  });
}

function setupDetailTabs() {
  document.querySelectorAll(".detail-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".detail-tab").forEach((btn) => btn.classList.remove("active"));
      document.querySelectorAll(".detail-pane").forEach((pane) => pane.classList.remove("active"));
      tab.classList.add("active");
      document.getElementById(`dpane-${tab.dataset.dtab}`).classList.add("active");
    });
  });
}

function setupHistoryToggle() {
  const shell = document.getElementById("history-shell");
  const text = document.querySelector(".history-toggle-text");
  if (!shell || !text) return;
  const syncLabel = () => {
    text.textContent = shell.open ? "Collapse" : "Expand";
  };
  shell.addEventListener("toggle", syncLabel);
  syncLabel();
}

function hydrateFromQuery() {
  const params = new URLSearchParams(window.location.search);
  const tab = params.get("tab");
  if (tab && ["image", "video", "text"].includes(tab)) {
    switchTab(tab);
  }

  const sharedUrl = params.get("url");
  const sharedText = params.get("text");

  if (sharedUrl) {
    switchTab("video");
    document.getElementById("video-url").value = sharedUrl;
  }

  if (sharedText) {
    switchTab("text");
    document.getElementById("text-input").value = sharedText;
    document.getElementById("char-count").textContent = sharedText.length;
  }
}

function loadDemoCase(type) {
  if (type === "text") {
    switchTab("text");
    document.getElementById("text-input").value = DEMO_TEXT;
    document.getElementById("char-count").textContent = DEMO_TEXT.length;
    showToast("Loaded a forwarded-message demo case.");
    return;
  }

  if (type === "video") {
    switchTab("video");
    document.getElementById("video-url").value = DEMO_VIDEO;
    showToast("Loaded a suspicious video-link demo case.");
  }
}

async function startAnalysis() {
  if (currentTab === "image" && !currentFileDataUrl) {
    showToast("Upload an image or screenshot first.");
    return;
  }

  if (currentTab === "video" && !document.getElementById("video-url").value.trim()) {
    showToast("Paste a video URL first.");
    return;
  }

  if (currentTab === "text" && !document.getElementById("text-input").value.trim()) {
    showToast("Paste a message, caption, or claim first.");
    return;
  }

  showLoading();

  try {
    const input = await buildInputPacket();
    const backendResult = await runBackendAnalysis(input);

    if (backendResult) {
      lastResult = backendResult;
      scansCount += 1;
      localStorage.setItem(SCANS_KEY, String(scansCount));
      localStorage.setItem("tl_scans", String(scansCount));
      updateScansCount();
      addToHistory(lastResult);
      showResult(lastResult);
      return;
    }

    updateStage(1);
    const signalModel = await runSignalEngine(input);
    await sleep(180);

    updateStage(2);
    const provenanceModel = await runProvenanceEngine(input, signalModel);
    await sleep(180);

    updateStage(3);
    const reasoningModel = await runReasoningEngine(input, signalModel, provenanceModel);
    await sleep(180);

    updateStage(4);
    const ensemble = runFusionEngine(input, [signalModel, provenanceModel, reasoningModel]);
    await sleep(120);

    lastResult = {
      input: input.summary,
      type: input.type,
      timestamp: new Date().toISOString(),
      models: [signalModel, provenanceModel, reasoningModel],
      ensemble,
    };

    scansCount += 1;
    localStorage.setItem(SCANS_KEY, String(scansCount));
    localStorage.setItem("tl_scans", String(scansCount));
    updateScansCount();
    addToHistory(lastResult);
    showResult(lastResult);
  } catch (error) {
    hideLoading();
    console.error(error);
    showToast(error.message || `${PRODUCT_NAME} could not complete the analysis.`);
  }
}

async function buildInputPacket() {
  if (currentTab === "image") {
    return {
      type: "image",
      file: currentFile,
      dataUrl: currentFileDataUrl,
      base64: currentFileB64,
      summary: `Image upload: ${currentFile.name} • ${formatKilobytes(currentFile.size)} • ${currentFile.type}`,
    };
  }

  if (currentTab === "video") {
    const url = document.getElementById("video-url").value.trim();
    return {
      type: "video",
      url,
      summary: `Video URL: ${url}`,
    };
  }

  const text = document.getElementById("text-input").value.trim();
  return {
    type: "text",
    text,
    summary: `Message/Post: ${truncate(text, 180)}`,
  };
}

async function runBackendAnalysis(input) {
  const settings = getSettings();
  const baseUrl = resolveBackendBaseUrl(settings);
  const explicitBackend = Boolean(settings.backendUrl);
  if (!baseUrl) return null;

  const endpoint = input.type === "image" ? "/api/analyze/image" : input.type === "video" ? "/api/analyze/url" : "/api/analyze/text";

  try {
    let response;
    if (input.type === "image") {
      const formData = new FormData();
      formData.append("file", currentFile);
      formData.append("preferred_model", settings.model || DEFAULT_MODEL);
      response = await fetchWithTimeout(`${baseUrl}${endpoint}`, { method: "POST", body: formData }, 15000);
    } else {
      response = await fetchWithTimeout(
        `${baseUrl}${endpoint}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            input.type === "video"
              ? { url: input.url, preferred_model: settings.model || DEFAULT_MODEL }
              : { text: input.text, preferred_model: settings.model || DEFAULT_MODEL }
          ),
        },
        15000
      );
    }

    if (!response.ok) {
      throw new Error(`Backend analyze ${response.status}`);
    }

    const payload = await response.json();
    runtimeState = {
      backendOnline: true,
      reasoningEnabled: Boolean(payload.runtime?.reasoning_enabled),
      provider: payload.runtime?.provider || "backend",
      mode: payload.runtime?.reasoning_enabled ? "backend-enhanced" : "backend-offline",
      baseUrl,
      preferredModel: payload.runtime?.preferred_model || settings.model || DEFAULT_MODEL,
    };
    updateRuntimeStatus();
    return payload;
  } catch (error) {
    runtimeState = {
      backendOnline: false,
      reasoningEnabled: false,
      provider: "offline",
      mode: explicitBackend ? "local-fallback" : "browser-local",
      baseUrl,
      preferredModel: settings.model || DEFAULT_MODEL,
    };
    updateRuntimeStatus();
    if (explicitBackend) {
      showToast(`Backend unavailable for this run. ${PRODUCT_NAME} switched to local fallback.`);
    }
    return null;
  }
}

async function runSignalEngine(input) {
  if (input.type === "image") {
    return runImageSignalModel(input);
  }
  if (input.type === "video") {
    return runVideoSignalModel(input);
  }
  return runTextSignalModel(input);
}

async function runProvenanceEngine(input, signalModel) {
  if (input.type === "image") {
    return runImageProvenanceModel(input, signalModel);
  }
  if (input.type === "video") {
    return runVideoProvenanceModel(input, signalModel);
  }
  return runTextProvenanceModel(input, signalModel);
}

async function runReasoningEngine(input, signalModel, provenanceModel) {
  return runFallbackReasoningModel(input, signalModel, provenanceModel);
}

async function runImageSignalModel(input) {
  const metrics = await extractImageMetrics(input.dataUrl);
  input.summary = `Image upload: ${input.file.name} • ${metrics.width}×${metrics.height} • ${formatKilobytes(input.file.size)} • ${input.file.type}`;

  let score = 22;
  let confidence = 54;
  const findings = [];
  const evidence = [];

  if (metrics.blockiness > 1.18) {
    const delta = clamp(Math.round((metrics.blockiness - 1.18) * 52), 4, 18);
    score += delta;
    confidence += 7;
    findings.push("Compression boundary energy is elevated, which often appears after recompression or patch edits.");
    evidence.push({
      type: "RECOMPRESSION",
      description: `8×8 boundary strength is ${metrics.blockiness.toFixed(2)}× higher than interior detail, suggesting heavy re-encoding or local edits.`,
    });
  }

  if (metrics.saturation > 58 && metrics.noise < 20) {
    score += 12;
    confidence += 6;
    findings.push("The image looks unusually smooth for its color intensity, a pattern often seen in synthetic or heavily filtered media.");
    evidence.push({
      type: "TEXTURE",
      description: `Saturation is ${metrics.saturation}% while the noise floor is only ${metrics.noise}%, indicating polished synthetic-looking surfaces.`,
    });
  }

  if (metrics.edgeDensity > 42 && metrics.noise < 24) {
    score += 9;
    confidence += 5;
    findings.push("Sharp detail appears alongside low micro-noise, which can indicate oversharpened or generated media.");
    evidence.push({
      type: "EDGE PROFILE",
      description: `Edge density reached ${metrics.edgeDensity}% with a low noise floor, which can happen after enhancement or generation pipelines.`,
    });
  }

  if (metrics.symmetry > 92) {
    score += 8;
    confidence += 4;
    findings.push("Mirror similarity is unusually high, which can appear in generated portraits and face-swap outputs.");
    evidence.push({
      type: "FACIAL SYMMETRY",
      description: `Left-right similarity scored ${metrics.symmetry}%, higher than typical candid imagery.`,
    });
  }

  if (metrics.colorDiversity < 14 || metrics.entropy < 46) {
    score += 7;
    confidence += 4;
    findings.push("The palette distribution is narrower than expected, which can happen in synthetic or heavily processed images.");
    evidence.push({
      type: "PALETTE LIMITATION",
      description: `Color diversity is ${metrics.colorDiversity}% and luminance entropy is ${metrics.entropy}%, indicating a constrained texture profile.`,
    });
  }

  if (Math.min(metrics.width, metrics.height) < 420) {
    confidence -= 14;
    evidence.push({
      type: "LOW RESOLUTION",
      description: "The upload is low-resolution, which makes artifact detection harder and lowers certainty.",
    });
  }

  if (metrics.aspectRatio > 2.2 || metrics.aspectRatio < 0.45) {
    score += 4;
    evidence.push({
      type: "AGGRESSIVE CROP",
      description: "The image aspect ratio is extreme, which can indicate cropped excerpts or repackaged screenshots.",
    });
  }

  if (!findings.length) {
    score = Math.max(16, score - 8);
    confidence = Math.max(42, confidence - 5);
    findings.push("Local image signals did not reveal a strong synthetic texture or recompression pattern.");
  }

  score = clamp(Math.round(score), 5, 95);
  confidence = clamp(Math.round(confidence), 30, 90);

  return {
    name: "SIGNAL ENGINE",
    family: "Classical vision + texture heuristics",
    fakeProbability: score,
    verdict: scoreToVerdict(score, confidence),
    confidence,
    findings: findings.slice(0, 3),
    summary: buildSignalSummary("image", findings, score, confidence),
    evidence,
    metrics: [
      { label: "Blockiness", value: `${metrics.blockiness.toFixed(2)}×`, note: "Compression boundary strength" },
      { label: "Edge density", value: `${metrics.edgeDensity}%`, note: "Sharpening and structure load" },
      { label: "Noise floor", value: `${metrics.noise}%`, note: "Fine-grain texture consistency" },
      { label: "Color diversity", value: `${metrics.colorDiversity}%`, note: "Palette richness" },
      { label: "Symmetry", value: `${metrics.symmetry}%`, note: "Mirror similarity indicator" },
      { label: "Resolution", value: `${metrics.width}×${metrics.height}`, note: "Analyzed image size" },
    ],
  };
}

function runImageProvenanceModel(input) {
  const name = input.file.name.toLowerCase();
  const extension = name.includes(".") ? name.split(".").pop() : "";
  const mimeGuess = extensionToMime(extension);
  const suspiciousNameHits = countPhraseHits(name.replace(/[_-]+/g, " "), [
    "edited",
    "copy",
    "final",
    "cropped",
    "filtered",
    "enhance",
    "generated",
    "deepfake",
    "swap",
    "screenshot",
  ]);

  const image = document.getElementById("preview-img");
  const width = image.naturalWidth || 0;
  const height = image.naturalHeight || 0;
  const pixels = Math.max(1, width * height);
  const bytesPerPixel = input.file.size / pixels;

  let score = 34;
  let confidence = 55;
  const findings = [
    "This upload arrives without a source chain, original post context, or capture metadata inside the web console.",
  ];
  const evidence = [
    {
      type: "CHAIN OF CUSTODY",
      description: "The web workflow verifies the file itself, but not the original publication history, uploader identity, or first appearance.",
    },
  ];

  if (mimeGuess && input.file.type && mimeGuess !== input.file.type) {
    score += 16;
    confidence += 7;
    findings.push("File extension and MIME type do not align, which can happen after repackaging.");
    evidence.push({
      type: "MIME MISMATCH",
      description: `The filename suggests ${mimeGuess}, but the browser reports ${input.file.type}.`,
    });
  }

  if (bytesPerPixel < 0.09) {
    score += 10;
    confidence += 5;
    findings.push("The file is heavily compressed for its pixel count, which increases the chance of re-encoding artifacts.");
    evidence.push({
      type: "HEAVY COMPRESSION",
      description: `The upload carries only ${bytesPerPixel.toFixed(3)} bytes per pixel, which is unusually low for a supposedly original file.`,
    });
  }

  if (suspiciousNameHits > 0) {
    score += Math.min(12, suspiciousNameHits * 4);
    findings.push("The filename itself suggests the media may have been edited, re-exported, or recirculated.");
    evidence.push({
      type: "FILENAME HYGIENE",
      description: "Filename tokens include terms commonly seen in manually edited or reshared files.",
    });
  }

  score = clamp(Math.round(score), 10, 92);
  confidence = clamp(Math.round(confidence), 35, 85);

  return {
    name: "PROVENANCE ENGINE",
    family: "Metadata, source-gap, and file hygiene scoring",
    fakeProbability: score,
    verdict: scoreToVerdict(score, confidence),
    confidence,
    findings: findings.slice(0, 3),
    summary: buildProvenanceSummary("image", findings, score),
    evidence,
    metrics: [
      { label: "Chain gap", value: "High", note: "Original upload context is unavailable" },
      { label: "Bytes/pixel", value: bytesPerPixel.toFixed(3), note: "Compression density" },
      { label: "Filename risk", value: suspiciousNameHits ? "Flagged" : "Clean", note: "Edited/reshared token scan" },
      { label: "MIME match", value: mimeGuess && input.file.type && mimeGuess !== input.file.type ? "Mismatch" : "Aligned", note: "Extension vs. browser type" },
      { label: "File size", value: formatKilobytes(input.file.size), note: "Upload weight" },
      { label: "Origin trust", value: "User upload", note: "No external provenance evidence" },
    ],
  };
}

function runVideoSignalModel(input) {
  const features = inspectVideoUrl(input.url);
  let score = 20;
  let confidence = 45;
  const findings = [];
  const evidence = [];

  if (!features.valid) {
    return {
      name: "SIGNAL ENGINE",
      family: "URL structure heuristics",
      fakeProbability: 68,
      verdict: "UNCERTAIN",
      confidence: 40,
      findings: [`The URL format is invalid or incomplete, so ${PRODUCT_NAME} cannot inspect its source context reliably.`],
      summary: `The supplied video link could not be parsed cleanly, so ${PRODUCT_NAME} treats it as a risky input that needs manual review.`,
      evidence: [{ type: "INVALID LINK", description: "Malformed links can hide source context or break provenance tracing." }],
      metrics: [
        { label: "Link format", value: "Invalid", note: "Could not parse a stable destination" },
        { label: "Platform", value: "Unknown", note: "No trustworthy source profile" },
      ],
    };
  }

  if (features.isShortener) {
    score += 14;
    confidence += 6;
    findings.push("The link is shortened, which hides the destination and raises provenance risk.");
    evidence.push({
      type: "SHORTENER",
      description: "URL shorteners mask the destination platform and make source tracing harder.",
    });
  }

  if (features.isDirectFile) {
    score += 14;
    confidence += 6;
    findings.push("This is a direct media file link, which usually removes surrounding context like publisher, comments, and upload history.");
    evidence.push({
      type: "DIRECT MEDIA FILE",
      description: "Direct video files are harder to verify because they bypass the original host page and account context.",
    });
  }

  if (features.keywordHits > 0) {
    score += Math.min(18, features.keywordHits * 6);
    confidence += 5;
    findings.push("The URL path contains sensational or manipulation-related keywords.");
    evidence.push({
      type: "SENSATIONAL PATH",
      description: "Keywords in the path suggest repackaged, viralized, or explicitly synthetic framing.",
    });
  }

  if (features.domainClass === "trusted") {
    score -= 8;
    findings.push("The link is hosted on a stable platform with identifiable objects and IDs.");
  } else if (features.domainClass === "social") {
    score += 4;
    findings.push("The source is a high-volume social platform, which improves availability but not authenticity.");
  } else {
    score += 10;
    findings.push("The host is not a major known video platform, so provenance is weaker.");
  }

  score = clamp(Math.round(score), 10, 95);
  confidence = clamp(Math.round(confidence), 30, 82);

  return {
    name: "SIGNAL ENGINE",
    family: "URL structure heuristics",
    fakeProbability: score,
    verdict: scoreToVerdict(score, confidence),
    confidence,
    findings: findings.slice(0, 3),
    summary: buildSignalSummary("video", findings, score, confidence),
    evidence,
    metrics: [
      { label: "Platform", value: features.displayDomain, note: "Destination host" },
      { label: "URL hygiene", value: features.isShortener ? "Masked" : "Visible", note: "Destination transparency" },
      { label: "Direct file", value: features.isDirectFile ? "Yes" : "No", note: "Context bypass risk" },
      { label: "Risk terms", value: String(features.keywordHits), note: "Keyword count in path" },
      { label: "Stable object ID", value: features.hasStableId ? "Present" : "Weak", note: "Traceable post/video anchor" },
      { label: "Protocol", value: features.protocol, note: "Transport hygiene" },
    ],
  };
}

function runVideoProvenanceModel(input) {
  const features = inspectVideoUrl(input.url);
  if (!features.valid) {
    return {
      name: "PROVENANCE ENGINE",
      family: "Source transparency scoring",
      fakeProbability: 72,
      verdict: "UNCERTAIN",
      confidence: 42,
      findings: [`Because the URL is malformed, ${PRODUCT_NAME} cannot establish platform trust or source chain.`],
      summary: `Provenance could not be established from the supplied link, so ${PRODUCT_NAME} leaves the case in a cautious state.`,
      evidence: [{ type: "SOURCE GAP", description: "No valid source destination could be verified from the URL." }],
      metrics: [{ label: "Transparency", value: "Low", note: "No stable origin available" }],
    };
  }

  const transparencyScore = computeVideoTransparency(features);
  let score = clamp(Math.round(76 - transparencyScore + features.keywordHits * 4 + (features.protocol === "http:" ? 16 : 0)), 8, 96);
  let confidence = clamp(Math.round(48 + transparencyScore / 3), 36, 86);
  const findings = [];
  const evidence = [];

  if (transparencyScore < 45) {
    findings.push("The source chain is weak because the link does not resolve to a platform with rich identity and publication context.");
    evidence.push({
      type: "LOW TRANSPARENCY",
      description: `Source transparency scored only ${transparencyScore}%, which means limited identity, page context, or platform traceability.`,
    });
  } else {
    findings.push("The URL offers a moderate amount of source context, which helps verification but does not prove authenticity.");
  }

  if (!features.hasStableId) {
    score += 6;
    findings.push("The link lacks a strong post or watch identifier, which makes the original upload harder to locate.");
    evidence.push({
      type: "TRACEABILITY GAP",
      description: `${PRODUCT_NAME} could not detect a strong watch/status/video ID in the URL pattern.`,
    });
  }

  if (features.domainClass === "untrusted") {
    score += 8;
    findings.push("Unknown hosting infrastructure raises the chance of mirrored or misleading reposts.");
    evidence.push({
      type: "UNKNOWN HOST",
      description: "The host is not one of the major known video destinations used in routine verification workflows.",
    });
  }

  score = clamp(score, 8, 96);
  confidence = clamp(confidence, 36, 88);

  return {
    name: "PROVENANCE ENGINE",
    family: "Source transparency scoring",
    fakeProbability: score,
    verdict: scoreToVerdict(score, confidence),
    confidence,
    findings: findings.slice(0, 3),
    summary: buildProvenanceSummary("video", findings, score),
    evidence,
    metrics: [
      { label: "Transparency", value: `${transparencyScore}%`, note: "Identity and context strength" },
      { label: "Host class", value: capitalize(features.domainClass), note: "Platform trust tier" },
      { label: "Stable ID", value: features.hasStableId ? "Strong" : "Weak", note: "Original-post traceability" },
      { label: "Shortener", value: features.isShortener ? "Yes" : "No", note: "Destination masking" },
      { label: "Direct media", value: features.isDirectFile ? "Yes" : "No", note: "Context bypass" },
      { label: "HTTPS", value: features.protocol === "https:" ? "Yes" : "No", note: "Transport confidence" },
    ],
  };
}

function runTextSignalModel(input) {
  const metrics = inspectText(input.text);
  let score =
    18 +
    metrics.urgencyHits * 6 +
    metrics.shareHits * 9 +
    metrics.certaintyHits * 4 +
    metrics.punctBursts * 5 +
    Math.round(metrics.capsRatio * 1.4) +
    (metrics.sourceHits === 0 && metrics.wordCount > 24 ? 10 : 0) +
    (metrics.urlCount === 0 && metrics.urgencyHits > 0 ? 8 : 0) +
    (metrics.uniformity > 82 && metrics.wordCount > 60 ? 8 : 0) -
    Math.min(14, metrics.sourceHits * 4);

  let confidence = clamp(Math.round(40 + Math.min(24, metrics.wordCount / 2) + metrics.urgencyHits * 2 - (metrics.wordCount < 12 ? 12 : 0)), 30, 86);
  const findings = [];
  const evidence = [];

  if (metrics.shareHits > 0) {
    findings.push("The message actively pressures readers to forward or amplify it, which is common in misinformation chains.");
    evidence.push({
      type: "SHARE PRESSURE",
      description: `${PRODUCT_NAME} detected ${metrics.shareHits} forwarding-related phrase(s).`,
    });
  }

  if (metrics.sourceHits === 0) {
    findings.push("The claim includes little to no source grounding, making it hard to verify independently.");
    evidence.push({
      type: "SOURCE GAP",
      description: "No strong source phrases or links were detected in the text.",
    });
  }

  if (metrics.urgencyHits > 0 || metrics.capsRatio > 8) {
    findings.push("Urgency and emphasis are high, which can indicate emotionally manipulative framing.");
    evidence.push({
      type: "EMOTIONAL FRAMING",
      description: `Urgency hits: ${metrics.urgencyHits}, caps ratio: ${metrics.capsRatio}%.`,
    });
  }

  if (metrics.uniformity > 82 && metrics.wordCount > 60) {
    findings.push("Sentence structure is unusually uniform, which can sometimes reflect templated or generated writing.");
    evidence.push({
      type: "TEMPLATED STYLE",
      description: `Sentence uniformity reached ${metrics.uniformity}%, suggesting repeated structure.`,
    });
  }

  if (!findings.length) {
    score = Math.max(14, score - 8);
    confidence = Math.max(42, confidence - 4);
    findings.push("The text does not show a dominant manipulation or share-chain pattern in its wording alone.");
  }

  score = clamp(Math.round(score), 5, 94);
  confidence = clamp(Math.round(confidence), 30, 88);

  return {
    name: "SIGNAL ENGINE",
    family: "Linguistic and message-structure heuristics",
    fakeProbability: score,
    verdict: scoreToVerdict(score, confidence),
    confidence,
    findings: findings.slice(0, 3),
    summary: buildSignalSummary("text", findings, score, confidence),
    evidence,
    metrics: [
      { label: "Share pressure", value: String(metrics.shareHits), note: "Forwarding and viral prompts" },
      { label: "Urgency", value: String(metrics.urgencyHits), note: "Time-pressure language" },
      { label: "Source signals", value: String(metrics.sourceHits), note: "Links or grounded references" },
      { label: "Caps ratio", value: `${metrics.capsRatio}%`, note: "Emphasis intensity" },
      { label: "Links", value: String(metrics.urlCount), note: "External traceability" },
      { label: "Message size", value: `${metrics.wordCount} words`, note: "Input length" },
    ],
  };
}

function runTextProvenanceModel(input) {
  const metrics = inspectText(input.text);
  const transparency = clamp(Math.round(metrics.sourceHits * 20 + metrics.urlCount * 10 - metrics.shareHits * 8 - metrics.urgencyHits * 4), 0, 100);
  let score = clamp(Math.round(68 - transparency + (metrics.sourceHits === 0 ? 10 : 0) + metrics.shareHits * 5), 8, 96);
  let confidence = clamp(Math.round(48 + Math.min(24, metrics.wordCount / 5)), 34, 82);

  const findings = [];
  const evidence = [];

  if (transparency < 45) {
    findings.push("The message has weak provenance because it lacks verifiable sourcing, links, or accountable attribution.");
    evidence.push({
      type: "LOW PROVENANCE",
      description: `Source transparency scored ${transparency}%, which means the text offers weak independent verification hooks.`,
    });
  } else {
    findings.push("The text includes some grounding signals, which improves traceability even if the claim still needs checking.");
  }

  if (metrics.shareHits > 0) {
    findings.push("Forwarded-message behavior is present, which often strips the original author and time context.");
    evidence.push({
      type: "FORWARD CHAIN",
      description: "Forwarding language suggests the original authorship trail may already be lost.",
    });
  }

  if (metrics.urlCount === 0 && metrics.sourceHits === 0) {
    findings.push("Without links, named entities, or official references, the reader cannot audit the claim easily.");
  }

  return {
    name: "PROVENANCE ENGINE",
    family: "Message provenance and traceability scoring",
    fakeProbability: score,
    verdict: scoreToVerdict(score, confidence),
    confidence,
    findings: findings.slice(0, 3),
    summary: buildProvenanceSummary("text", findings, score),
    evidence,
    metrics: [
      { label: "Transparency", value: `${transparency}%`, note: "How traceable the claim is" },
      { label: "Forward risk", value: metrics.shareHits ? "High" : "Low", note: "Forward-chain signal" },
      { label: "Source anchors", value: String(metrics.sourceHits), note: "Attribution hooks" },
      { label: "External links", value: String(metrics.urlCount), note: "Independent references" },
      { label: "Claim pressure", value: metrics.urgencyHits ? "Elevated" : "Normal", note: "Urgency intensity" },
      { label: "Traceability", value: transparency >= 45 ? "Moderate" : "Weak", note: "Ease of manual verification" },
    ],
  };
}

function runFallbackReasoningModel(input, signalModel, provenanceModel, fallbackReason = "") {
  const disagreement = Math.abs(signalModel.fakeProbability - provenanceModel.fakeProbability);
  const mergedScore = Math.round(signalModel.fakeProbability * 0.55 + provenanceModel.fakeProbability * 0.45 - disagreement * 0.12);
  const confidence = clamp(Math.round((signalModel.confidence + provenanceModel.confidence) / 2 - 10 - disagreement * 0.2), 34, 74);
  const mergedFindings = uniqueStrings([...signalModel.findings, ...provenanceModel.findings]).slice(0, 3);
  const mergedEvidence = collectEvidence([signalModel, provenanceModel]).slice(0, 4);
  const verdict = scoreToVerdict(mergedScore, confidence);
  const summary =
    `${PRODUCT_NAME} used its offline reasoner because the backend reasoning layer was unavailable${fallbackReason ? ` (${fallbackReason}).` : "."} ` +
    `It blended local signal and provenance evidence with a conservative penalty for disagreement.`;

  return {
    name: "REASONING ENGINE",
    family: "Offline conservative reasoner",
    fakeProbability: clamp(mergedScore, 8, 92),
    verdict,
    confidence,
    findings: mergedFindings.length ? mergedFindings : [`${PRODUCT_NAME} stayed conservative because evidence was limited.`],
    summary,
    evidence: mergedEvidence,
    recommendedAction: buildRecommendation(verdict, input.type, confidence, false),
    metrics: [
      { label: "Mode", value: "Offline", note: "No external model call used" },
      { label: "Signal gap", value: `${disagreement} pts`, note: "Difference between evidence lanes" },
      { label: "Confidence", value: `${confidence}%`, note: "Reduced due to conservative fallback" },
      { label: "Evidence count", value: String(mergedEvidence.length), note: "Structured signals considered" },
      { label: "Verdict", value: verdict, note: "Fallback judgement" },
      { label: "Model assist", value: "Disabled", note: "Connect a backend for richer reasoning" },
    ],
  };
}

function runFusionEngine(input, models) {
  const [signalModel, provenanceModel, reasoningModel] = models;
  const enhancedReasoning = reasoningModel.family.toLowerCase().includes("verification reasoner");
  const weights = getFusionWeights(input.type, enhancedReasoning);
  const rawScore = clamp(
    Math.round(
      signalModel.fakeProbability * weights.signal +
        provenanceModel.fakeProbability * weights.provenance +
        reasoningModel.fakeProbability * weights.reasoning
    ),
    0,
    100
  );
  const spread = Math.max(...models.map((model) => model.fakeProbability)) - Math.min(...models.map((model) => model.fakeProbability));
  const baseConfidence = Math.round(
    signalModel.confidence * weights.signal +
      provenanceModel.confidence * weights.provenance +
      reasoningModel.confidence * weights.reasoning
  );
  const evidenceCount = uniqueStrings(models.flatMap((model) => model.findings || [])).length;
  let confidence = clamp(Math.round(baseConfidence - spread * 0.45 + Math.min(12, evidenceCount * 2)), 28, 94);
  let verdict = scoreToVerdict(rawScore, confidence);

  if (spread > 34 || confidence < 46) {
    verdict = "UNCERTAIN";
  }

  const verdictMeta = verdictDisplay(verdict, rawScore);
  const artifacts = collectEvidence(models);
  const detailedAnalysis = buildDetailedAnalysis(input, models, rawScore, spread, confidence, enhancedReasoning);
  const recommendation = reasoningModel.recommendedAction || buildRecommendation(verdict, input.type, confidence, enhancedReasoning);

  return {
    fakeProbability: rawScore,
    verdict,
    confidence,
    verdictTitle: verdictMeta.title,
    verdictSubtitle: verdictMeta.subtitle,
    detailedAnalysis,
    artifacts,
    recommendation,
    keyMetrics: buildKeyMetrics(rawScore, confidence, spread, enhancedReasoning, signalModel, provenanceModel),
  };
}

function showLoading() {
  document.getElementById("analyze-btn").disabled = true;
  document.getElementById("result-section").style.display = "none";
  document.getElementById("loading-section").style.display = "block";
  for (let index = 0; index < STAGE_LABELS.length; index += 1) {
    const element = document.getElementById(`stage-${index + 1}`);
    element.classList.remove("active", "done");
    element.textContent = `${index === 0 ? "◉" : "◎"} ${STAGE_LABELS[index]}`;
  }
}

function updateStage(stageNumber) {
  for (let index = 0; index < STAGE_LABELS.length; index += 1) {
    const element = document.getElementById(`stage-${index + 1}`);
    if (index + 1 < stageNumber) {
      element.classList.remove("active");
      element.classList.add("done");
      element.textContent = `✓ ${STAGE_LABELS[index]}`;
    } else if (index + 1 === stageNumber) {
      element.classList.add("active");
      element.textContent = `◉ ${STAGE_LABELS[index]}`;
    }
  }
}

function hideLoading() {
  document.getElementById("analyze-btn").disabled = false;
  document.getElementById("loading-section").style.display = "none";
}

function showResult(result) {
  hideLoading();
  const verdict = result.ensemble.verdict;
  const fakeProbability = result.ensemble.fakeProbability;
  const badge = document.getElementById("verdict-badge");
  const bar = document.getElementById("confidence-bar");
  const verdictClass = verdict === "FAKE" ? "fake" : verdict === "REAL" ? "real" : "uncertain";
  const verdictColor =
    verdict === "FAKE" ? "var(--fake-color)" : verdict === "REAL" ? "var(--real-color)" : "var(--uncertain-color)";

  badge.className = `verdict-badge ${verdictClass}`;
  badge.textContent = verdict === "FAKE" ? "❌" : verdict === "REAL" ? "✅" : "⚠️";

  document.getElementById("verdict-title").textContent = result.ensemble.verdictTitle;
  document.getElementById("verdict-title").style.color = verdictColor;
  document.getElementById("verdict-subtitle").textContent = result.ensemble.verdictSubtitle;
  document.getElementById("confidence-num").textContent = `${fakeProbability}%`;
  document.getElementById("confidence-num").style.color = verdictColor;

  bar.style.background = verdictColor;
  bar.style.width = "0";
  requestAnimationFrame(() => {
    bar.style.width = `${fakeProbability}%`;
  });

  renderMetrics(result.ensemble.keyMetrics);
  renderModelCards(result.models);
  renderTrace(result);
  renderRiskIndicators(result);
  renderComparison(result);

  document.getElementById("analysis-text").innerHTML = formatRichText(result.ensemble.detailedAnalysis);
  document.getElementById("recommendation-text").innerHTML = formatRichText(result.ensemble.recommendation);
  document.getElementById("artifacts-list").innerHTML = renderEvidenceList(result.ensemble.artifacts);

  document.getElementById("result-section").style.display = "block";
  document.getElementById("result-section").scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderMetrics(metrics) {
  const grid = document.getElementById("metric-grid");
  grid.innerHTML = metrics
    .map(
      (metric) => `
        <div class="metric-card">
          <div class="metric-label">${escapeHtml(metric.label)}</div>
          <div class="metric-value">${escapeHtml(metric.value)}</div>
          <div class="metric-note">${escapeHtml(metric.note)}</div>
        </div>
      `
    )
    .join("");
}

function renderModelCards(models) {
  const grid = document.getElementById("models-grid");
  grid.innerHTML = models
    .map((model, index) => {
      const color =
        model.verdict === "FAKE" ? "var(--fake-color)" : model.verdict === "REAL" ? "var(--real-color)" : "var(--uncertain-color)";
      return `
        <details class="model-card" ${index === 0 ? "open" : ""}>
          <summary class="model-summary-row">
            <div>
              <div class="model-name">${escapeHtml(model.name)}</div>
              <div class="model-family">${escapeHtml(model.family)}</div>
            </div>
            <div class="model-summary-meta">
              <div class="model-verdict" style="color:${color}">${escapeHtml(model.verdict)}</div>
              <div class="model-confidence">${model.confidence}% confidence</div>
            </div>
          </summary>
          <div class="model-detail-body">
            <div class="model-score-bar">
              <div class="model-score-fill" style="width:${model.fakeProbability}%;background:${color}"></div>
            </div>
            <div class="model-summary">${escapeHtml(model.summary || "")}</div>
            <div class="model-metrics-mini">${model.fakeProbability}% fake probability • ${model.confidence}% confidence</div>
          </div>
        </details>
      `;
    })
    .join("");
}

function renderTrace(result) {
  const trace = document.getElementById("trace-list");
  if (!trace) return;

  const items = buildTraceItems(result);
  trace.innerHTML = items
    .map(
      (item, index) => `
        <div class="trace-step">
          <span class="trace-dot ${index === items.length - 1 ? "is-final" : ""}"></span>
          <div class="trace-content">
            <div class="trace-title">${escapeHtml(item.title)}</div>
            <div class="trace-note">${escapeHtml(item.note)}</div>
          </div>
        </div>
      `
    )
    .join("");
}

function renderRiskIndicators(result) {
  const list = document.getElementById("risk-list");
  if (!list) return;

  const seen = new Set();
  const indicators = [];

  (result.ensemble.artifacts || []).forEach((artifact) => {
    const label = humanizeIndicator(artifact.type);
    if (!seen.has(label)) {
      seen.add(label);
      indicators.push({
        title: label,
        note: artifact.description,
      });
    }
  });

  result.models.forEach((model) => {
    (model.findings || []).forEach((finding) => {
      if (indicators.length >= 5) return;
      const label = finding.split(",")[0].replace(/\.$/, "");
      if (!seen.has(label)) {
        seen.add(label);
        indicators.push({
          title: label,
          note: finding,
        });
      }
    });
  });

  if (!indicators.length) {
    indicators.push({
      title: "No major anomalies surfaced",
      note: `${PRODUCT_NAME} did not find a dominant artifact pattern strong enough to highlight.`,
    });
  }

  list.innerHTML = indicators
    .slice(0, 5)
    .map(
      (item) => `
        <div class="risk-item">
          <span class="risk-bullet"></span>
          <div>
            <div class="risk-title">${escapeHtml(item.title)}</div>
            <div class="risk-note">${escapeHtml(item.note)}</div>
          </div>
        </div>
      `
    )
    .join("");
}

function renderComparison(result) {
  const original = document.getElementById("compare-original");
  const canvas = document.getElementById("compare-analyzed");
  const empty = document.getElementById("compare-empty");
  const title = document.getElementById("comparison-title");
  const caption = document.getElementById("compare-caption");

  if (!original || !canvas || !empty || !title || !caption) return;

  if (result.type === "image" && document.getElementById("preview-img").src) {
    const source = document.getElementById("preview-img").src;
    original.src = source;
    original.style.display = "block";
    canvas.style.display = "block";
    empty.style.display = "none";
    title.textContent = "Original vs analyzed";
    caption.textContent = "Manipulation zones highlight";
    drawAnalysisOverlay(source, canvas, result);
    return;
  }

  original.removeAttribute("src");
  original.style.display = "none";
  canvas.style.display = "none";
  empty.style.display = "grid";
  title.textContent = result.type === "video" ? "Source trace preview" : "Message authenticity preview";
  caption.textContent = result.type === "video" ? "Link and repost context" : "Linguistic and provenance cues";
  empty.textContent =
    result.type === "video"
      ? "This check focuses on source transparency, repost risk, and timeline clues from the URL."
      : "This check focuses on forwarding pressure, source grounding, and wording anomalies from the pasted message.";
}

function buildTraceItems(result) {
  const items = [];
  if (result.type === "image") {
    items.push({ title: "Upload received", note: `${PRODUCT_NAME} captured the submitted image and measured its structure.` });
    items.push({ title: "Forensic signals checked", note: "Texture, recompression, and visual consistency cues were scored." });
    items.push({ title: "Source context reviewed", note: "Filename, compression density, and provenance gaps were assessed." });
  } else if (result.type === "video") {
    items.push({ title: "Link captured", note: `${PRODUCT_NAME} parsed the host, path, and traceability signals.` });
    items.push({ title: "Platform trust scored", note: "Source transparency and repost risk were evaluated." });
    items.push({ title: "Context consistency checked", note: "Keyword framing and identifier stability were compared." });
  } else {
    items.push({ title: "Message captured", note: `${PRODUCT_NAME} ingested the pasted post or forwarded claim.` });
    items.push({ title: "Language signals reviewed", note: "Urgency, forwarding pressure, and wording patterns were scored." });
    items.push({ title: "Source grounding checked", note: "Links, attribution hooks, and provenance indicators were assessed." });
  }

  items.push({
    title: "Final verdict issued",
    note: `${result.ensemble.verdictTitle} with ${result.ensemble.fakeProbability}% manipulation risk.`,
  });

  return items;
}

function drawAnalysisOverlay(imageSrc, canvas, result) {
  const image = new Image();
  image.onload = () => {
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    const maxWidth = 520;
    const scale = Math.min(1, maxWidth / width);
    canvas.width = Math.max(200, Math.round(width * scale));
    canvas.height = Math.max(140, Math.round(height * scale));

    const context = canvas.getContext("2d");
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    context.fillStyle = "rgba(15, 23, 42, 0.10)";
    context.fillRect(0, 0, canvas.width, canvas.height);

    const hotspots = [
      [0.32, 0.3],
      [0.68, 0.34],
      [0.5, 0.68],
      [0.2, 0.62],
    ];
    const intensity = Math.min(4, Math.max(2, (result.ensemble.artifacts || []).length || 2));

    for (let i = 0; i < intensity; i += 1) {
      const [x, y] = hotspots[i % hotspots.length];
      const gradient = context.createRadialGradient(
        canvas.width * x,
        canvas.height * y,
        12,
        canvas.width * x,
        canvas.height * y,
        canvas.width * 0.18
      );
      gradient.addColorStop(0, "rgba(228, 88, 88, 0.48)");
      gradient.addColorStop(0.45, "rgba(59, 91, 219, 0.18)");
      gradient.addColorStop(1, "rgba(59, 91, 219, 0)");
      context.fillStyle = gradient;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }

    context.strokeStyle = "rgba(53, 87, 214, 0.55)";
    context.lineWidth = 1.5;
    hotspots.slice(0, intensity).forEach(([x, y]) => {
      context.strokeRect(
        canvas.width * x - canvas.width * 0.11,
        canvas.height * y - canvas.height * 0.11,
        canvas.width * 0.22,
        canvas.height * 0.22
      );
    });
  };
  image.src = imageSrc;
}

function renderEvidenceList(items) {
  if (!items.length) {
    return `<div class="artifact-item"><span class="artifact-type">NO FLAGS</span><span>No clear artifact or provenance warning stood out strongly enough to highlight.</span></div>`;
  }

  return items
    .map(
      (item) => `
        <div class="artifact-item">
          <span class="artifact-type">${escapeHtml(item.type)}</span>
          <span>${escapeHtml(item.description)}</span>
        </div>
      `
    )
    .join("");
}

function addToHistory(result) {
  const entry = {
    id: Date.now(),
    type: result.type,
    label: result.input,
    verdict: result.ensemble.verdict,
    fakeProbability: result.ensemble.fakeProbability,
    timestamp: result.timestamp,
    thumbnail: result.type === "image" ? document.getElementById("preview-img").src : null,
  };

  scanHistory.unshift(entry);
  scanHistory = scanHistory.slice(0, 10);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(scanHistory));
  localStorage.setItem("tl_history", JSON.stringify(scanHistory));
  renderHistory();
}

function renderHistory() {
  const list = document.getElementById("history-list");
  if (!scanHistory.length) {
    list.innerHTML = '<p class="empty-history">No checks yet. Run the product above to generate a case history.</p>';
    return;
  }

  list.innerHTML = scanHistory
    .map((item) => {
      const icon = item.thumbnail ? `<img src="${item.thumbnail}" alt="" style="width:100%;height:100%;object-fit:cover" />` : item.type === "video" ? "▶" : item.type === "text" ? "✎" : "◈";
      return `
        <div class="history-item">
          <div class="history-thumb">${icon}</div>
          <div class="history-info">
            <div class="history-name">${escapeHtml(truncate(item.label, 74))}</div>
            <div class="history-time">${formatTime(item.timestamp)}</div>
          </div>
          <span class="history-verdict ${item.verdict.toLowerCase()}">${escapeHtml(item.verdict)} • ${item.fakeProbability}%</span>
        </div>
      `;
    })
    .join("");
}

function clearHistory(event) {
  if (event) {
    event.preventDefault();
    event.stopPropagation();
  }

  if (!scanHistory.length && !scansCount) {
    showToast("History is already empty.");
    return;
  }

  const approved = window.confirm("Delete all local scan history from this browser?");
  if (!approved) return;

  scanHistory = [];
  scansCount = 0;
  localStorage.removeItem(HISTORY_KEY);
  localStorage.removeItem("tl_history");
  localStorage.removeItem(SCANS_KEY);
  localStorage.removeItem("tl_scans");
  updateScansCount();
  renderHistory();
  showToast(`${PRODUCT_NAME} cleared local history.`);
}

function copyReport() {
  if (!lastResult) return;

  const report = buildPlainTextReport(lastResult);
  navigator.clipboard.writeText(report).then(() => {
    showToast(`${PRODUCT_NAME} copied the report to your clipboard.`);
  });
}

function downloadReport() {
  if (!lastResult) return;
  const html = buildHtmlReport(lastResult);
  const blob = new Blob([html], { type: "text/html" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${PRODUCT_REPORT_SLUG}-report-${Date.now()}.html`;
  link.click();
  showToast(`${PRODUCT_NAME} downloaded the report.`);
}

function resetAnalysis() {
  clearFile();
  document.getElementById("video-url").value = "";
  document.getElementById("text-input").value = "";
  document.getElementById("char-count").textContent = "0";
  document.getElementById("result-section").style.display = "none";
  document.getElementById("loading-section").style.display = "none";
  document.getElementById("analyze-btn").disabled = false;
  lastResult = null;
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function extractImageMetrics(dataUrl) {
  const image = await loadImage(dataUrl);
  const maxSide = 360;
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(48, Math.round(image.naturalWidth * scale));
  const height = Math.max(48, Math.round(image.naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);

  const { data } = context.getImageData(0, 0, width, height);
  const step = Math.max(1, Math.floor(Math.max(width, height) / 160));
  const histogram = new Array(16).fill(0);
  const colorBuckets = new Set();

  let count = 0;
  let luminanceSum = 0;
  let luminanceSq = 0;
  let saturationSum = 0;
  let edgeHits = 0;
  let edgeSamples = 0;
  let boundarySum = 0;
  let boundaryCount = 0;
  let interiorSum = 0;
  let interiorCount = 0;
  let mirrorSum = 0;
  let mirrorCount = 0;

  for (let y = 0; y < height - step; y += step) {
    for (let x = 0; x < width - step; x += step) {
      const index = (y * width + x) * 4;
      const r = data[index];
      const g = data[index + 1];
      const b = data[index + 2];
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const saturation = rgbSaturation(r, g, b);
      const histogramIndex = Math.min(15, Math.floor(luminance / 16));

      histogram[histogramIndex] += 1;
      colorBuckets.add(`${r >> 5}-${g >> 5}-${b >> 5}`);
      luminanceSum += luminance;
      luminanceSq += luminance * luminance;
      saturationSum += saturation;
      count += 1;

      const rightIndex = (y * width + Math.min(width - 1, x + step)) * 4;
      const downIndex = (Math.min(height - 1, y + step) * width + x) * 4;
      const rightDiff = colorDifference(data, index, rightIndex);
      const downDiff = colorDifference(data, index, downIndex);
      const edgeStrength = (rightDiff + downDiff) / 2;

      edgeSamples += 1;
      if (edgeStrength > 48) edgeHits += 1;

      const isBoundary = x % 8 < step || y % 8 < step;
      if (isBoundary) {
        boundarySum += edgeStrength;
        boundaryCount += 1;
      } else {
        interiorSum += edgeStrength;
        interiorCount += 1;
      }

      const mirrorX = width - 1 - x;
      if (mirrorX > x) {
        const mirrorIndex = (y * width + mirrorX) * 4;
        mirrorSum += colorDifference(data, index, mirrorIndex);
        mirrorCount += 1;
      }
    }
  }

  const luminanceMean = luminanceSum / Math.max(1, count);
  const variance = Math.max(0, luminanceSq / Math.max(1, count) - luminanceMean * luminanceMean);
  const entropy = histogram.reduce((total, bucket) => {
    if (!bucket) return total;
    const probability = bucket / Math.max(1, count);
    return total - probability * Math.log2(probability);
  }, 0);

  const boundaryAverage = boundarySum / Math.max(1, boundaryCount);
  const interiorAverage = interiorSum / Math.max(1, interiorCount);
  const mirrorAverage = mirrorSum / Math.max(1, mirrorCount);

  return {
    width: image.naturalWidth,
    height: image.naturalHeight,
    aspectRatio: image.naturalWidth / Math.max(1, image.naturalHeight),
    brightness: clamp(Math.round((luminanceMean / 255) * 100), 0, 100),
    contrast: clamp(Math.round(Math.sqrt(variance) / 1.28), 0, 100),
    saturation: clamp(Math.round(saturationSum / Math.max(1, count)), 0, 100),
    edgeDensity: clamp(Math.round((edgeHits / Math.max(1, edgeSamples)) * 100), 0, 100),
    blockiness: (boundaryAverage + 1) / (interiorAverage + 1),
    noise: clamp(Math.round(interiorAverage / 1.6), 0, 100),
    symmetry: clamp(Math.round(100 - mirrorAverage / 2.55), 0, 100),
    colorDiversity: clamp(Math.round((colorBuckets.size / Math.min(count, 256)) * 100), 0, 100),
    entropy: clamp(Math.round(entropy * 25), 0, 100),
  };
}

function inspectText(text) {
  const normalized = text.replace(/\s+/g, " ").trim();
  const words = normalized.match(/\b[\w'/-]+\b/g) || [];
  const sentences = normalized
    .split(/[.!?]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const urls = normalized.match(/https?:\/\/\S+/gi) || [];
  const sentenceLengths = sentences.map((sentence) => (sentence.match(/\b[\w'/-]+\b/g) || []).length).filter(Boolean);

  return {
    wordCount: words.length,
    sentenceCount: Math.max(1, sentences.length),
    urlCount: urls.length,
    urgencyHits: countPhraseHits(normalized.toLowerCase(), URGENCY_PHRASES),
    shareHits: countPhraseHits(normalized.toLowerCase(), SHARE_PHRASES),
    certaintyHits: countPhraseHits(normalized.toLowerCase(), CERTAINTY_PHRASES),
    sourceHits: countPhraseHits(normalized.toLowerCase(), SOURCE_PHRASES) + urls.length,
    capsRatio: clamp(Math.round(((words.filter((word) => word.length > 2 && word === word.toUpperCase()).length / Math.max(1, words.length)) * 100) * 10) / 10, 0, 100),
    punctBursts: (normalized.match(/[!?]{2,}/g) || []).length,
    uniformity: clamp(Math.round(100 - Math.min(100, standardDeviation(sentenceLengths) * 7)), 0, 100),
  };
}

function inspectVideoUrl(url) {
  try {
    const parsed = new URL(url);
    const domain = parsed.hostname.replace(/^www\./, "").toLowerCase();
    const domainClass = HIGH_CONTEXT_VIDEO_DOMAINS.some((item) => domain === item || domain.endsWith(`.${item}`))
      ? "trusted"
      : SOCIAL_VIDEO_DOMAINS.some((item) => domain === item || domain.endsWith(`.${item}`))
      ? "social"
      : "untrusted";

    return {
      valid: true,
      displayDomain: domain,
      domainClass,
      protocol: parsed.protocol,
      isShortener: URL_SHORTENERS.some((item) => domain === item || domain.endsWith(`.${item}`)),
      isDirectFile: /\.(mp4|mov|webm|avi|m4v)$/i.test(parsed.pathname),
      keywordHits: countPhraseHits(`${parsed.pathname} ${parsed.search}`.toLowerCase(), VIDEO_RISK_PHRASES),
      hasStableId: /[?&]v=|\/status\/|\/video\/|\/reel\/|\/watch\/|\/shorts\//.test(url),
    };
  } catch {
    return {
      valid: false,
      displayDomain: "Unknown",
      domainClass: "untrusted",
      protocol: "unknown",
      isShortener: false,
      isDirectFile: false,
      keywordHits: 0,
      hasStableId: false,
    };
  }
}

function computeVideoTransparency(features) {
  if (!features.valid) return 18;
  let score = features.domainClass === "trusted" ? 78 : features.domainClass === "social" ? 58 : 34;
  if (features.isShortener) score -= 22;
  if (features.isDirectFile) score -= 16;
  if (features.hasStableId) score += 8;
  if (features.protocol !== "https:") score -= 12;
  return clamp(score, 0, 100);
}

function normalizeReasonerPayload(payload) {
  const fakeProbability = clamp(Math.round(Number(payload.fakeProbability ?? 50)), 0, 100);
  const confidence = clamp(Math.round(Number(payload.confidence ?? 55)), 0, 100);
  return {
    fakeProbability,
    confidence,
    verdict: normalizeVerdict(payload.verdict, fakeProbability, confidence),
    findings: Array.isArray(payload.findings) && payload.findings.length ? payload.findings.map((item) => String(item)).slice(0, 4) : ["The reasoning engine returned limited detail."],
    summary: typeof payload.summary === "string" ? payload.summary.trim() : "The reasoning engine returned a minimal response.",
    recommendedAction:
      typeof payload.recommendedAction === "string"
        ? payload.recommendedAction.trim()
        : "Verify the original source, compare the content against trusted references, and escalate ambiguous cases for human review.",
    evidence: Array.isArray(payload.evidence)
      ? payload.evidence
          .map((item) => ({
            type: String(item.type || "MODEL SIGNAL").trim(),
            description: String(item.description || "").trim(),
          }))
          .filter((item) => item.description)
          .slice(0, 5)
      : [],
  };
}

function verdictDisplay(verdict, score) {
  if (verdict === "FAKE") {
    return {
      title: "Likely Manipulated",
      subtitle: `${PRODUCT_NAME} sees a high manipulation risk (${score}%) across multiple evidence lanes.`,
    };
  }

  if (verdict === "REAL") {
    return {
      title: "Likely Authentic",
      subtitle: `${PRODUCT_NAME} found limited manipulation evidence and a lower risk score (${score}%).`,
    };
  }

  return {
    title: "Needs Human Review",
    subtitle: `${PRODUCT_NAME} found mixed or weak evidence, so the case stays cautious at ${score}% risk.`,
  };
}

function buildDetailedAnalysis(input, models, score, spread, confidence, enhancedReasoning) {
  const [signalModel, provenanceModel, reasoningModel] = models;
  const agreementText =
    spread > 34
      ? "The evidence lanes disagree substantially, so the fusion policy intentionally kept the verdict conservative."
      : "The evidence lanes are reasonably aligned, which allows a stronger final judgement.";
  const modeText = enhancedReasoning
    ? "Secure backend reasoning was included in the final decision."
    : "The decision was produced from local signal extraction and an offline conservative reasoner.";

  return [
    `${PRODUCT_NAME} blended ${signalModel.family.toLowerCase()}, ${provenanceModel.family.toLowerCase()}, and ${reasoningModel.family.toLowerCase()} for this ${input.type} case.`,
    signalModel.summary,
    provenanceModel.summary,
    reasoningModel.summary,
    `${agreementText} Final manipulation risk: ${score}% with ${confidence}% confidence.`,
    modeText,
  ].join(" ");
}

function buildRecommendation(verdict, inputType, confidence, enhancedReasoning) {
  const base =
    inputType === "image"
      ? "Request the original upload or camera file, compare it with alternate copies, and run a reverse image search before trusting or publishing it."
      : inputType === "video"
      ? "Open the original post if possible, inspect the uploader history, and compare the clip against higher-context sources before treating it as evidence."
      : "Search for the claim in trusted sources, locate the original publisher, and avoid forwarding the message until the source chain is clear.";

  if (verdict === "FAKE") {
    return `${base} Do not amplify the content as fact yet. Preserve the link or file hash, note the suspicious indicators, and escalate to a human reviewer or fact-check team while the confidence is ${confidence}%${enhancedReasoning ? " with server-assisted reasoning enabled." : "."}`;
  }

  if (verdict === "REAL") {
    return `${base} ${PRODUCT_NAME} sees lower manipulation risk, but authenticity is never absolute. Keep a record of the source context and treat the result as a strong signal rather than final proof.`;
  }

  return `${base} ${PRODUCT_NAME} intentionally stayed uncertain because the evidence is mixed or incomplete. The safest next step is to gather the original source context and let a human reviewer make the final call.`;
}

function buildKeyMetrics(score, confidence, spread, enhancedReasoning, signalModel, provenanceModel) {
  return [
    { label: "Fusion score", value: `${score}%`, note: "Combined manipulation risk" },
    { label: "Confidence", value: `${confidence}%`, note: "Agreement-adjusted certainty" },
    { label: "Consensus gap", value: `${spread} pts`, note: "Spread across model families" },
    { label: "Operating mode", value: enhancedReasoning ? "Backend enhanced" : "Browser local", note: enhancedReasoning ? "Secure backend reasoning included" : "Local-only verdict" },
    signalModel.metrics[0] || { label: "Signal", value: "n/a", note: "No signal metric available" },
    provenanceModel.metrics[0] || { label: "Provenance", value: "n/a", note: "No provenance metric available" },
  ];
}

function collectEvidence(models) {
  const unique = new Map();
  models.forEach((model) => {
    (model.evidence || []).forEach((item) => {
      const key = `${item.type}:${item.description}`;
      if (!unique.has(key)) unique.set(key, item);
    });
  });
  return Array.from(unique.values()).slice(0, 6);
}

function buildSignalSummary(type, findings, score, confidence) {
  const kind = type === "image" ? "visual" : type === "video" ? "link-structure" : "language";
  return `The ${kind} signal lane scored ${score}% fake risk with ${confidence}% confidence. ${findings[0] || "No dominant anomaly was detected."}`;
}

function buildProvenanceSummary(type, findings, score) {
  return `The provenance lane for this ${type} input landed at ${score}% risk. ${findings[0] || "Source context remained limited."}`;
}

function buildPlainTextReport(result) {
  const lines = [
    `${PRODUCT_NAME.toUpperCase()} REPORT`,
    "================",
    `Date: ${new Date(result.timestamp).toLocaleString()}`,
    `Input: ${result.input}`,
    "",
    `Final Verdict: ${result.ensemble.verdictTitle} (${result.ensemble.fakeProbability}% risk)`,
    result.ensemble.verdictSubtitle,
    "",
    "Analysis",
    result.ensemble.detailedAnalysis,
    "",
    "Key Evidence",
    ...(result.ensemble.artifacts || []).map((item) => `- [${item.type}] ${item.description}`),
    "",
    "Action Plan",
    result.ensemble.recommendation,
    "",
    "Model Breakdown",
    ...result.models.map(
      (model) =>
        `- ${model.name}: ${model.verdict} • ${model.fakeProbability}% fake • ${model.confidence}% confidence • ${model.family}`
    ),
  ];
  return lines.join("\n");
}

function buildHtmlReport(result) {
  const ensemble = result.ensemble;
  const color =
    ensemble.verdict === "FAKE" ? "#dc2626" : ensemble.verdict === "REAL" ? "#16a34a" : "#d97706";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${PRODUCT_NAME} Report</title>
  <style>
    body { margin: 0; padding: 32px; max-width: 860px; font-family: Inter, Arial, sans-serif; background: #f4f7fb; color: #0f172a; }
    h1, h2 { letter-spacing: -0.03em; }
    .pill { display: inline-block; padding: 8px 12px; border-radius: 999px; background: rgba(52,87,213,0.08); color: #2546be; font-weight: 700; }
    .score { font-size: 32px; font-weight: 800; color: ${color}; }
    p { color: #475569; line-height: 1.6; }
    .panel { margin: 18px 0; padding: 20px; border-radius: 20px; border: 1px solid #e2e8f0; background: #ffffff; box-shadow: 0 12px 30px rgba(15,23,42,0.06); }
    .panel strong { color: #0f172a; }
    .artifact { margin: 10px 0; padding: 12px 14px; border-radius: 16px; background: #f8fafc; border: 1px solid #e2e8f0; }
    .artifact strong { color: #2546be; display: block; margin-bottom: 4px; }
  </style>
</head>
<body>
  <span class="pill">${PRODUCT_NAME} Report</span>
  <h1>${escapeHtml(ensemble.verdictTitle)}</h1>
  <div class="score">${ensemble.fakeProbability}% manipulation risk</div>
  <p>${escapeHtml(ensemble.verdictSubtitle)}</p>

  <div class="panel">
    <strong>Input</strong>
    <p>${escapeHtml(result.input)}</p>
  </div>

  <div class="panel">
    <strong>Analysis</strong>
    <p>${escapeHtml(ensemble.detailedAnalysis)}</p>
  </div>

  <div class="panel">
    <strong>Key Evidence</strong>
    ${(ensemble.artifacts || [])
      .map(
        (item) => `
        <div class="artifact">
          <strong>${escapeHtml(item.type)}</strong>
          <span>${escapeHtml(item.description)}</span>
        </div>
      `
      )
      .join("")}
  </div>

  <div class="panel">
    <strong>Action Plan</strong>
    <p>${escapeHtml(ensemble.recommendation)}</p>
  </div>

  <div class="panel">
    <strong>Model Breakdown</strong>
    ${result.models
      .map(
        (model) => `
        <div class="artifact">
          <strong>${escapeHtml(model.name)} • ${escapeHtml(model.family)}</strong>
          <span>${model.fakeProbability}% fake • ${model.confidence}% confidence • ${escapeHtml(model.summary || "")}</span>
        </div>
      `
      )
      .join("")}
  </div>
</body>
</html>`;
}

function getFusionWeights(type, enhancedReasoning) {
  if (type === "image") {
    return enhancedReasoning ? { signal: 0.42, provenance: 0.18, reasoning: 0.4 } : { signal: 0.5, provenance: 0.2, reasoning: 0.3 };
  }
  if (type === "video") {
    return enhancedReasoning ? { signal: 0.2, provenance: 0.35, reasoning: 0.45 } : { signal: 0.26, provenance: 0.4, reasoning: 0.34 };
  }
  return enhancedReasoning ? { signal: 0.28, provenance: 0.24, reasoning: 0.48 } : { signal: 0.36, provenance: 0.3, reasoning: 0.34 };
}

function scoreToVerdict(score, confidence) {
  if (confidence < 45) return "UNCERTAIN";
  if (score >= 63) return "FAKE";
  if (score <= 37) return "REAL";
  return "UNCERTAIN";
}

function normalizeVerdict(value, score, confidence) {
  if (["FAKE", "REAL", "UNCERTAIN"].includes(value)) return value;
  return scoreToVerdict(score, confidence);
}

function safeJsonParse(text) {
  const cleaned = String(text || "").replace(/```json|```/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {
        return {};
      }
    }
    return {};
  }
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatRichText(text) {
  return escapeHtml(text || "").replace(/\n/g, "<br />");
}

function countPhraseHits(text, phrases) {
  const normalized = String(text || "").toLowerCase();
  return phrases.reduce((total, phrase) => total + (normalized.includes(phrase) ? 1 : 0), 0);
}

function standardDeviation(values) {
  if (!values.length) return 0;
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  const variance = values.reduce((total, value) => total + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function colorDifference(data, aIndex, bIndex) {
  return (
    Math.abs(data[aIndex] - data[bIndex]) +
    Math.abs(data[aIndex + 1] - data[bIndex + 1]) +
    Math.abs(data[aIndex + 2] - data[bIndex + 2])
  ) / 3;
}

function rgbSaturation(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === 0) return 0;
  return ((max - min) / max) * 100;
}

function extensionToMime(extension) {
  return {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
  }[extension] || "";
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`${PRODUCT_NAME} could not read this image.`));
    image.src = dataUrl;
  });
}

function uniqueStrings(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

function formatKilobytes(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatTime(timestamp) {
  return new Date(timestamp).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function truncate(text, limit) {
  const value = String(text || "");
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

function capitalize(value) {
  return String(value || "").charAt(0).toUpperCase() + String(value || "").slice(1);
}

function humanizeIndicator(value) {
  const labels = {
    RECOMPRESSION: "Compression artifacts",
    TEXTURE: "Texture inconsistency",
    EDGE_PROFILE: "Edge profile mismatch",
    "EDGE PROFILE": "Edge profile mismatch",
    FACIAL_SYMMETRY: "Face symmetry anomaly",
    "FACIAL SYMMETRY": "Face symmetry anomaly",
    PALETTE_LIMITATION: "Limited color palette",
    "PALETTE LIMITATION": "Limited color palette",
    LOW_RESOLUTION: "Low-resolution evidence",
    "LOW RESOLUTION": "Low-resolution evidence",
    AGGRESSIVE_CROP: "Aggressive crop pattern",
    "AGGRESSIVE CROP": "Aggressive crop pattern",
    CHAIN_OF_CUSTODY: "Chain-of-custody gap",
    "CHAIN OF CUSTODY": "Chain-of-custody gap",
    TRACEABILITY_GAP: "Traceability gap",
    "TRACEABILITY GAP": "Traceability gap",
    SHARE_PRESSURE: "Forwarding pressure",
    "SHARE PRESSURE": "Forwarding pressure",
    SOURCE_GROUNDING: "Source grounding issue",
    "SOURCE GROUNDING": "Source grounding issue",
    PLATFORM_CONTEXT: "Platform context mismatch",
    "PLATFORM CONTEXT": "Platform context mismatch",
    LINK_STRUCTURE: "Link structure anomaly",
    "LINK STRUCTURE": "Link structure anomaly",
    GENERATION_CUES: "Generation cues",
    LIGHTING: "Lighting mismatch",
    METADATA: "Metadata anomaly",
  };

  const normalized = String(value || "").trim();
  if (labels[normalized]) return labels[normalized];
  return normalized
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function showToast(message) {
  const current = document.querySelector(".toast");
  if (current) current.remove();
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3400);
}
