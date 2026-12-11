import { analyzeScreen, setMockState } from "./model.js";

const captureButton = document.getElementById("capture");
const analyzeButton = document.getElementById("analyze");
const mockState = document.getElementById("mock-state");
const errorEl = document.getElementById("error");
const stateEl = document.getElementById("state");
const resultEl = document.getElementById("result");
const screenshot = document.getElementById("screenshot");

const history = [];

setMockState(mockState.value);
mockState.addEventListener("change", () => {
  setMockState(mockState.value);
});

captureButton.addEventListener("click", async () => {
  clearStatus();
  captureButton.disabled = true;

  try {
    const dataUrl = await captureScreen();
    showScreenshot(dataUrl);
  } catch (error) {
    hideScreenshot();
    showError(error instanceof Error ? error.message : "Could not capture the screen.");
  } finally {
    captureButton.disabled = false;
  }
});

analyzeButton.addEventListener("click", async () => {
  clearStatus();
  analyzeButton.disabled = true;

  try {
    setMockState(mockState.value);
    const dataUrl = await captureScreen();
    showScreenshot(dataUrl);

    const analysis = await analyzeScreen(dataUrl, history);
    if (!isAnalysis(analysis)) {
      throw new Error("The model did not return the expected result.");
    }

    history.push(analysis);
    stateEl.textContent = analysis.state;
    stateEl.hidden = false;
    resultEl.textContent = JSON.stringify(analysis, null, 2);
    resultEl.hidden = false;
    speakIfNeeded(analysis);
  } catch (error) {
    hideScreenshot();
    showError(error instanceof Error ? error.message : "Could not analyze the screen.");
  } finally {
    analyzeButton.disabled = false;
  }
});

async function captureScreen() {
  const response = await chrome.runtime.sendMessage({ type: "capture-screen" });
  if (!response?.ok || typeof response.dataUrl !== "string") {
    throw new Error(response?.error || "Could not capture the screen.");
  }
  return response.dataUrl;
}

function isAnalysis(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    ["progressing", "stuck", "idle", "off_task"].includes(value.state) &&
    typeof value.should_speak === "boolean" &&
    typeof value.message === "string" &&
    typeof value.note_for_parent === "string"
  );
}

function showScreenshot(dataUrl) {
  screenshot.src = dataUrl;
  screenshot.hidden = false;
}

function hideScreenshot() {
  screenshot.hidden = true;
  screenshot.removeAttribute("src");
}

function clearStatus() {
  errorEl.hidden = true;
  errorEl.textContent = "";
  stateEl.hidden = true;
  stateEl.textContent = "";
  resultEl.hidden = true;
  resultEl.textContent = "";
}

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

function speakIfNeeded(analysis) {
  if (!analysis.should_speak || !analysis.message) {
    return;
  }
  if (!("speechSynthesis" in window) || speechSynthesis.speaking || speechSynthesis.pending) {
    return;
  }

  const utterance = new SpeechSynthesisUtterance(analysis.message);
  utterance.rate = 0.85;
  utterance.pitch = 1.3;
  speechSynthesis.speak(utterance);
}
