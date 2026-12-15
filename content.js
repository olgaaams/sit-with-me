// Runs inside the lesson page. It only reports THAT the child tapped or pressed a key
// (never what or where), so the side panel can tell "thinking" from "tapping without progress".

let lastSent = 0;

function report() {
  const now = Date.now();
  if (now - lastSent < 250) {
    return; // one report per quarter second is plenty
  }
  lastSent = now;
  try {
    chrome.runtime.sendMessage({ type: "interaction" }, () => void chrome.runtime.lastError);
  } catch {
    // The extension was reloaded; this page needs a refresh.
  }
}

for (const type of ["pointerdown", "keydown", "touchstart"]) {
  window.addEventListener(type, report, { capture: true, passive: true });
}
