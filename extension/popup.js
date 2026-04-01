const statusText = document.getElementById("status-text");
const THEME_KEY = "vs_theme";

initializeTheme();
setupThemeControls();

document.getElementById("analyze-page-btn").addEventListener("click", () => {
  statusText.textContent = "Analyzing current page and opening VeriSight...";
  chrome.runtime.sendMessage({ type: "TRUTHLENS_ANALYZE_ACTIVE_TAB" }, () => {
    window.close();
  });
});

document.getElementById("open-console-btn").addEventListener("click", () => {
  statusText.textContent = "Opening the full VeriSight console...";
  chrome.runtime.sendMessage({ type: "TRUTHLENS_OPEN_CONSOLE" }, () => {
    window.close();
  });
});

function setupThemeControls() {
  document.querySelectorAll("[data-theme-choice]").forEach((button) => {
    button.addEventListener("click", () => {
      applyTheme(button.dataset.themeChoice, true);
    });
  });
}

function initializeTheme() {
  const stored = localStorage.getItem(THEME_KEY);
  const theme = stored === "dark" ? "dark" : "light";
  applyTheme(theme, false);
}

function applyTheme(theme, persist) {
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
