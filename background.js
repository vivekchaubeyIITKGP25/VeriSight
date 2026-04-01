const CONTEXT_MENU_ID = "truthlens-analyze-media";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: CONTEXT_MENU_ID,
    title: "Analyze Media with VeriSight",
    contexts: ["image", "video", "link"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID) return;

  const targetUrl = info.srcUrl || info.linkUrl || tab?.url || "";
  const quickResult = analyzeUrlRisk(targetUrl);

  if (tab?.id) {
    chrome.tabs.sendMessage(tab.id, {
      type: "TRUTHLENS_SHOW_RESULT",
      payload: {
        ...quickResult,
        sourceUrl: targetUrl,
      },
    });
  }

  chrome.tabs.create({
    url: chrome.runtime.getURL(`index.html?tab=video&url=${encodeURIComponent(targetUrl)}`),
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "TRUTHLENS_ANALYZE_ACTIVE_TAB") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const activeTab = tabs[0];
      const url = activeTab?.url || "";
      const quickResult = analyzeUrlRisk(url);

      if (activeTab?.id) {
        chrome.tabs.sendMessage(activeTab.id, {
          type: "TRUTHLENS_SHOW_RESULT",
          payload: {
            ...quickResult,
            sourceUrl: url,
          },
        });
      }

      chrome.tabs.create({
        url: chrome.runtime.getURL(`index.html?tab=video&url=${encodeURIComponent(url)}`),
      });

      sendResponse({ ok: true, result: quickResult });
    });

    return true;
  }

  if (message.type === "TRUTHLENS_OPEN_CONSOLE") {
    chrome.tabs.create({
      url: chrome.runtime.getURL("index.html"),
    });
    sendResponse({ ok: true });
  }
});

function analyzeUrlRisk(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return {
      verdict: "Needs review",
      fakeProbability: 68,
      summary: "The selected media link could not be parsed cleanly, so VeriSight could not establish provenance.",
    };
  }

  const domain = parsed.hostname.replace(/^www\./, "").toLowerCase();
  const path = `${parsed.pathname} ${parsed.search}`.toLowerCase();
  const isShortener = ["bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly"].some(
    (item) => domain === item || domain.endsWith(`.${item}`)
  );
  const isDirectFile = /\.(mp4|mov|webm|avi|m4v|jpg|jpeg|png|gif|webp)$/i.test(parsed.pathname);
  const keywordHits = ["deepfake", "swap", "viral", "leak", "mirror", "edited", "exposed", "synthetic", "generated"].filter((term) =>
    path.includes(term)
  ).length;
  const trusted = ["youtube.com", "youtu.be", "vimeo.com"].some((item) => domain === item || domain.endsWith(`.${item}`));
  const social = ["x.com", "twitter.com", "instagram.com", "tiktok.com", "facebook.com", "reddit.com"].some(
    (item) => domain === item || domain.endsWith(`.${item}`)
  );

  let score = 24;
  if (isShortener) score += 14;
  if (isDirectFile) score += 14;
  if (keywordHits) score += Math.min(18, keywordHits * 5);
  if (trusted) score -= 8;
  if (!trusted && !social) score += 8;

  score = Math.min(95, Math.max(8, score));

  const verdict = score >= 63 ? "Likely suspicious" : score <= 37 ? "Lower risk" : "Needs review";
  const summary = trusted
    ? "The host is traceable, but VeriSight still recommends opening the full console for provenance and context checks."
    : "This link has weaker provenance or context signals. Open the full console to inspect it in more detail.";

  return {
    verdict,
    fakeProbability: score,
    summary,
  };
}
