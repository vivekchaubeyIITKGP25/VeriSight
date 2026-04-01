let truthLensOverlay;

chrome.runtime.onMessage.addListener((message) => {
  if (message.type === "TRUTHLENS_SHOW_RESULT") {
    showTruthLensOverlay(message.payload);
  }
});

function showTruthLensOverlay(payload) {
  if (truthLensOverlay) truthLensOverlay.remove();
  const darkTheme = localStorage.getItem("vs_theme") === "dark";

  truthLensOverlay = document.createElement("div");
  truthLensOverlay.style.position = "fixed";
  truthLensOverlay.style.top = "20px";
  truthLensOverlay.style.right = "20px";
  truthLensOverlay.style.zIndex = "2147483647";
  truthLensOverlay.style.width = "320px";
  truthLensOverlay.style.padding = "18px";
  truthLensOverlay.style.borderRadius = "18px";
  truthLensOverlay.style.background = darkTheme
    ? "linear-gradient(180deg, rgba(16, 16, 20, 0.98), rgba(10, 10, 13, 0.98))"
    : "rgba(255, 255, 255, 0.96)";
  truthLensOverlay.style.color = darkTheme ? "#e7dfd3" : "#0f172a";
  truthLensOverlay.style.border = darkTheme
    ? "1px solid rgba(255, 255, 255, 0.08)"
    : "1px solid rgba(226, 232, 240, 0.95)";
  truthLensOverlay.style.boxShadow = darkTheme
    ? "0 28px 56px rgba(0, 0, 0, 0.56)"
    : "0 20px 40px rgba(15, 23, 42, 0.14)";
  truthLensOverlay.style.backdropFilter = "blur(12px)";
  truthLensOverlay.style.fontFamily = "Inter, system-ui, sans-serif";
  truthLensOverlay.innerHTML = `
    <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;margin-bottom:12px;">
      <div>
        <div style="font-size:12px;letter-spacing:0.16em;text-transform:uppercase;color:${darkTheme ? "#9cb0ff" : "#3457d5"};">VeriSight</div>
        <div style="font-size:20px;font-weight:800;margin-top:6px;">${escapeHtml(payload.verdict || "Needs review")}</div>
      </div>
      <button id="truthlens-close-overlay" style="border:0;background:none;color:${darkTheme ? "#8d857b" : "#64748b"};font-size:16px;cursor:pointer;">✕</button>
    </div>
    <div style="font-size:32px;font-weight:800;color:${riskColor(payload.fakeProbability)};">${payload.fakeProbability || 0}%</div>
    <div style="font-size:13px;color:${darkTheme ? "#b7ada0" : "#475569"};margin-top:6px;line-height:1.55;">${escapeHtml(payload.summary || "")}</div>
    <div style="margin-top:14px;font-size:12px;color:${darkTheme ? "#8d857b" : "#64748b"};">VeriSight also opened the full console for a deeper check.</div>
  `;

  document.body.appendChild(truthLensOverlay);

  truthLensOverlay.querySelector("#truthlens-close-overlay").addEventListener("click", () => {
    truthLensOverlay.remove();
    truthLensOverlay = null;
  });

  setTimeout(() => {
    if (truthLensOverlay) {
      truthLensOverlay.style.transition = "opacity 0.3s ease";
      truthLensOverlay.style.opacity = "0.98";
    }
  }, 10);
}

function riskColor(score) {
  if (score >= 63) return "#dc2626";
  if (score <= 37) return "#16a34a";
  return "#d97706";
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
