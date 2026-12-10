chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "capture-screen") {
    return;
  }

  captureActiveTab()
    .then((dataUrl) => sendResponse({ ok: true, dataUrl }))
    .catch((error) => {
      const text = error instanceof Error ? error.message : "Could not capture the screen.";
      sendResponse({ ok: false, error: text });
    });

  return true;
});

async function captureActiveTab() {
  const browserWindow = await chrome.windows.getLastFocused({
    populate: true,
    windowTypes: ["normal"],
  });
  const tab = browserWindow?.tabs?.find((candidate) => candidate.active);
  if (!tab?.id || tab.windowId === undefined) {
    throw new Error("No active tab is available to capture.");
  }

  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  if (!dataUrl) {
    throw new Error("The browser did not return an image.");
  }

  return dataUrl;
}
