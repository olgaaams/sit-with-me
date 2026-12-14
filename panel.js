import { analyzeScreen, describeGeminiKey, normalizeGeminiKey, setGeminiApiKey, setMockState } from "./model.js";

const WATCH_INTERVAL_MS = 4000;
const ANALYZE_INTERVAL_MS = 5000;
const COMPARE_SIZE = 64;
const UNCHANGED_DIFFERENCE_THRESHOLD = 12;
const HISTORY_LIMIT = 5;

const geminiKeyInput = document.getElementById("gemini-key");
const saveKeyButton = document.getElementById("save-key");
const testGeminiButton = document.getElementById("test-gemini");
const keyStatus = document.getElementById("key-status");
const captureButton = document.getElementById("capture");
const analyzeButton = document.getElementById("analyze");
const watchButton = document.getElementById("watch");
const muteButton = document.getElementById("mute");
const testVoiceButton = document.getElementById("test-voice");
const allowMicButton = document.getElementById("allow-mic");
const talkButton = document.getElementById("talk");
const transcriptEl = document.getElementById("transcript");
const mockState = document.getElementById("mock-state");
const errorEl = document.getElementById("error");
const stateEl = document.getElementById("state");
const resultEl = document.getElementById("result");
const watchStatus = document.getElementById("watch-status");
const screenshot = document.getElementById("screenshot");

const history = [];
let watching = false;
let watchGeneration = 0;
let watchTimer = null;
let statusTimer = null;
let analyzeTimer = null;
let wakeWatch = null;
let previousFrame = null;
let lastChangeTime = 0;
let latestDataUrl = null;
let currentState = "";
let lastMessage = "";
let lastSpokenMessage = "";
let muted = false;
let recognition = null;
let listening = false;
let releasedEarly = false;
let heardText = "";
let talkSession = 0;

if (globalThis.chrome?.storage?.local) {
  chrome.storage.local.get("geminiApiKey", (stored) => {
    const key = normalizeGeminiKey(stored?.geminiApiKey);
    setGeminiApiKey(key);
    if (key) {
      geminiKeyInput.value = key;
      showKeyStatus(describeGeminiKey(key));
    }
  });
}

saveKeyButton.addEventListener("click", () => {
  const key = normalizeGeminiKey(geminiKeyInput.value);
  if (!globalThis.chrome?.storage?.local) {
    showError("Chrome storage is not available.");
    return;
  }
  chrome.storage.local.set({ geminiApiKey: key }, () => {
    if (chrome.runtime.lastError) {
      showError(chrome.runtime.lastError.message);
      return;
    }
    geminiKeyInput.value = key;
    setGeminiApiKey(key);
    showKeyStatus(key ? describeGeminiKey(key) : "Gemini key cleared.");
  });
});

testGeminiButton.addEventListener("click", async () => {
  clearStatus();
  testGeminiButton.disabled = true;
  try {
    const key = await readSavedGeminiKey();
    if (!key) {
      showError("Save your Gemini API key in the side panel.");
      return;
    }
    const reply = await requestGeminiText(key);
    resultEl.textContent = reply;
    resultEl.hidden = false;
  } catch (error) {
    showError(error instanceof Error ? error.message : "Gemini test failed.");
  } finally {
    testGeminiButton.disabled = false;
  }
});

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
    const dataUrl = await captureScreen();
    showScreenshot(dataUrl);
    const analysis = await analyzeScreen(dataUrl, history.slice(), secondsSinceChange());
    applyAnalysis(analysis);
  } catch (error) {
    hideScreenshot();
    showError(error instanceof Error ? error.message : "Could not analyze the screen.");
  } finally {
    analyzeButton.disabled = false;
  }
});

watchButton.addEventListener("click", () => {
  if (watching) {
    stopWatching();
    return;
  }
  beginWatching();
});

window.addEventListener("pagehide", () => {
  talkSession += 1;
  stopRecognition();
  stopWatching();
});

allowMicButton.addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("mic-permission.html") });
});

talkButton.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) {
    return;
  }
  event.preventDefault();
  talkButton.setPointerCapture(event.pointerId);
  if (listening && recognition) {
    stopTalking();
    return;
  }
  startTalking();
});

talkButton.addEventListener("pointerup", () => {
  if (!recognition) {
    releasedEarly = true;
    return;
  }
  stopTalking();
});
talkButton.addEventListener("pointercancel", stopTalking);

testVoiceButton.addEventListener("click", () => {
  speechSynthesis.speak(new SpeechSynthesisUtterance("Hello, I am here to help"));
});

muteButton.addEventListener("click", () => {
  muted = !muted;
  muteButton.setAttribute("aria-pressed", String(muted));
  muteButton.textContent = muted ? "Unmute" : "Mute";
  if (muted && "speechSynthesis" in window) {
    speechSynthesis.cancel();
  }
});

if ("speechSynthesis" in window) {
  speechSynthesis.addEventListener("voiceschanged", () => {
    speechSynthesis.getVoices();
  });
}

function beginWatching() {
  watchGeneration += 1;
  const generation = watchGeneration;
  watching = true;
  watchButton.setAttribute("aria-pressed", "true");
  watchLoop(generation);
}

async function watchLoop(generation) {
  previousFrame = null;
  lastChangeTime = 0;
  latestDataUrl = null;
  lastSpokenMessage = "";
  startStatusTimer();
  updateWatchStatus();

  try {
    while (watching && generation === watchGeneration) {
      const started = Date.now();
      try {
        await watchTick();
      } catch (error) {
        if (watching && generation === watchGeneration) {
          showError(error instanceof Error ? error.message : "Could not watch the screen.");
        }
      }
      if (!watching || generation !== watchGeneration) {
        break;
      }
      const remaining = WATCH_INTERVAL_MS - (Date.now() - started);
      if (remaining > 0) {
        await sleep(remaining);
      }
    }
  } finally {
    if (generation === watchGeneration) {
      watching = false;
      watchButton.setAttribute("aria-pressed", "false");
      clearWatchTimers();
    }
  }
}

function stopWatching() {
  watching = false;
  watchGeneration += 1;
  watchButton.setAttribute("aria-pressed", "false");
  clearWatchTimers();
}

async function watchTick() {
  const dataUrl = await captureScreen();
  if (!watching) {
    return;
  }

  latestDataUrl = dataUrl;
  showScreenshot(dataUrl);
  errorEl.hidden = true;
  errorEl.textContent = "";

  const frame = await grayscaleFrame(dataUrl);
  if (!watching) {
    return;
  }

  const changed = !previousFrame || differenceScore(previousFrame, frame) >= UNCHANGED_DIFFERENCE_THRESHOLD;
  previousFrame = frame;
  if (changed) {
    lastChangeTime = Date.now();
    lastSpokenMessage = "";
    restartAnalyzeTimer();
    await runAnalysis();
  }

  updateWatchStatus();
}

async function runAnalysis() {
  if (!watching || !latestDataUrl || !lastChangeTime) {
    return;
  }

  const changeTime = lastChangeTime;
  const secondsUnchanged = secondsSinceChange();
  const analysis = await analyzeScreen(latestDataUrl, history.slice(), secondsUnchanged);
  if (!watching || lastChangeTime !== changeTime) {
    return;
  }
  applyAnalysis(analysis);
}

function restartAnalyzeTimer() {
  clearAnalyzeTimer();
  analyzeTimer = setInterval(() => {
    runAnalysis().catch((error) => {
      if (watching) {
        showError(error instanceof Error ? error.message : "Could not analyze the screen.");
      }
    });
  }, ANALYZE_INTERVAL_MS);
}

function clearAnalyzeTimer() {
  if (analyzeTimer !== null) {
    clearInterval(analyzeTimer);
    analyzeTimer = null;
  }
}

function applyAnalysis(analysis) {
  if (!isAnalysis(analysis)) {
    throw new Error("The model did not return the expected result.");
  }

  history.push(analysis);
  if (history.length > HISTORY_LIMIT) {
    history.shift();
  }

  currentState = analysis.state;
  lastMessage = analysis.message;
  stateEl.textContent = analysis.state;
  stateEl.hidden = false;
  resultEl.textContent = JSON.stringify(analysis, null, 2);
  resultEl.hidden = false;
  speakIfNeeded(analysis);
  if (watching || !watchStatus.hidden) {
    updateWatchStatus();
  }
}

function secondsSinceChange() {
  if (!lastChangeTime) {
    return 0;
  }
  return Math.floor((Date.now() - lastChangeTime) / 1000);
}

function updateWatchStatus() {
  const stateText = currentState || "—";
  const messageText = lastMessage || "—";
  watchStatus.textContent = `${secondsSinceChange()}s since last change. State: ${stateText}. Last message: ${messageText}`;
  watchStatus.hidden = false;
}

function startStatusTimer() {
  clearStatusTimer();
  statusTimer = setInterval(updateWatchStatus, 1000);
}

function clearStatusTimer() {
  if (statusTimer !== null) {
    clearInterval(statusTimer);
    statusTimer = null;
  }
}

function clearWatchTimers() {
  clearStatusTimer();
  clearAnalyzeTimer();
  if (watchTimer !== null) {
    clearTimeout(watchTimer);
    watchTimer = null;
  }
  if (wakeWatch) {
    const wake = wakeWatch;
    wakeWatch = null;
    wake();
  }
}

async function grayscaleFrame(dataUrl) {
  const image = await loadImage(dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = COMPARE_SIZE;
  canvas.height = COMPARE_SIZE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0, COMPARE_SIZE, COMPARE_SIZE);
  const { data } = context.getImageData(0, 0, COMPARE_SIZE, COMPARE_SIZE);
  const gray = new Uint8Array(COMPARE_SIZE * COMPARE_SIZE);

  for (let pixel = 0, index = 0; index < data.length; index += 4, pixel += 1) {
    gray[pixel] = Math.round(data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114);
  }

  return gray;
}

function differenceScore(previous, next) {
  let total = 0;
  for (let index = 0; index < next.length; index += 1) {
    total += Math.abs(previous[index] - next[index]);
  }
  return total / next.length;
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not read the screenshot."));
    image.src = dataUrl;
  });
}

function sleep(ms) {
  return new Promise((resolve) => {
    watchTimer = setTimeout(() => {
      watchTimer = null;
      wakeWatch = null;
      resolve();
    }, ms);
    wakeWatch = () => {
      if (watchTimer !== null) {
        clearTimeout(watchTimer);
        watchTimer = null;
      }
      wakeWatch = null;
      resolve();
    };
  });
}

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

function showKeyStatus(message) {
  keyStatus.textContent = message;
  keyStatus.hidden = false;
}


function readSavedGeminiKey() {
  return new Promise((resolve, reject) => {
    if (!globalThis.chrome?.storage?.local) {
      reject(new Error("Chrome storage is not available."));
      return;
    }
    chrome.storage.local.get("geminiApiKey", (stored) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      const key = normalizeGeminiKey(stored?.geminiApiKey);
      if (typeof stored?.geminiApiKey === "string" && stored.geminiApiKey !== key) {
        chrome.storage.local.set({ geminiApiKey: key });
      }
      resolve(key);
    });
  });
}

async function requestGeminiText(key) {
  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": key,
      "Api-Revision": "2026-05-20",
    },
    body: JSON.stringify({
      model: "gemini-4-hydrogen",
      input: "Reply with exactly this sentence: Sit-With-Me can hear Gemini.",
    }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(geminiErrorMessage(body, response.status, key));
  }
  const reply = typeof body?.output_text === "string" ? body.output_text.trim() : "";
  if (!reply) {
    throw new Error("Gemini returned no text.");
  }
  return reply;
}

function geminiErrorMessage(body, status, key) {
  const message =
    (body && body.error && body.error.message) ||
    (Array.isArray(body) && body[0] && body[0].error && body[0].error.message) ||
    `Gemini request failed (${status}).`;
  const safe = key ? message.split(key).join("the saved key") : message;
  return key ? `${safe} ${describeGeminiKey(key)}` : safe;
}

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

function showTranscript(text) {
  transcriptEl.textContent = text;
  transcriptEl.hidden = text.length === 0;
}

function resetTalkButton() {
  listening = false;
  talkButton.setAttribute("aria-pressed", "false");
  talkButton.textContent = "Talk to me";
}

function stopTalking() {
  listening = false;
  resetTalkButton();
  stopRecognition();
}

function stopRecognition() {
  if (!recognition) {
    return;
  }
  const current = recognition;
  recognition = null;
  try {
    current.stop();
  } catch {
    // Recognition was already stopped.
  }
}

async function startTalking() {
  if (listening) {
    return;
  }

  const SpeechRecognitionApi = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognitionApi || !navigator.mediaDevices?.getUserMedia) {
    showError("Speech recognition is not supported in this browser.");
    return;
  }

  clearStatus();
  talkSession += 1;
  const session = talkSession;
  listening = true;
  heardText = "";
  talkButton.setAttribute("aria-pressed", "true");
  talkButton.textContent = "Listening…";

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    if (session !== talkSession) {
      return;
    }
    resetTalkButton();
    const denied = error && (error.name === "NotAllowedError" || error.name === "PermissionDeniedError");
    showError(
      denied
        ? "Microphone access was denied. Click Allow microphone, approve it in the new tab, then try Talk to me again."
        : "Could not access the microphone.",
    );
    return;
  }

  stream.getTracks().forEach((track) => track.stop());
  if (!listening || session !== talkSession) {
    return;
  }
  releasedEarly = false;

  recognition = new SpeechRecognitionApi();
  recognition.lang = "en-US";
  recognition.interimResults = true;
  recognition.continuous = true;

  recognition.onresult = (event) => {
    heardText = transcriptFrom(event);
    showTranscript(heardText);
  };

  recognition.onerror = (event) => {
    if (session !== talkSession || event.error === "aborted" || event.error === "no-speech") {
      return;
    }
    talkSession += 1;
    resetTalkButton();
    if (event.error === "not-allowed" || event.error === "service-not-allowed") {
      showError("Microphone access was denied. Click Allow microphone, approve it in the new tab, then try Talk to me again.");
      return;
    }
    showError(`Speech recognition failed: ${event.error}.`);
  };

  recognition.onend = () => {
    if (session !== talkSession) {
      return;
    }
    const question = heardText.trim();
    resetTalkButton();
    if (!question) {
      showError("I didn't hear anything. Hold Talk to me and try again.");
      return;
    }
    askQuestion(question);
  };

  try {
    recognition.start();
  } catch {
    if (session === talkSession) {
      resetTalkButton();
      showError("Speech recognition could not start.");
    }
  }
}

function transcriptFrom(event) {
  let text = "";
  for (let index = 0; index < event.results.length; index += 1) {
    text += event.results[index][0].transcript;
  }
  return text.trim();
}

async function askQuestion(question) {
  try {
    const dataUrl = await captureScreen();
    latestDataUrl = dataUrl;
    showScreenshot(dataUrl);
    showTranscript(question);
    const analysis = await analyzeScreen(dataUrl, history.slice(), secondsSinceChange(), { question });
    applyAnalysis(analysis);
  } catch (error) {
    showError(error instanceof Error ? error.message : "Could not answer the question.");
  }
}

function speakIfNeeded(analysis) {
  if (muted || !analysis.should_speak || !analysis.message) {
    return;
  }
  if (analysis.message === lastSpokenMessage) {
    return;
  }
  if (!("speechSynthesis" in window) || speechSynthesis.speaking || speechSynthesis.pending) {
    return;
  }

  const utterance = new SpeechSynthesisUtterance(analysis.message);
  utterance.rate = 0.9;
  utterance.pitch = 1.2;
  const voice = englishVoice();
  if (voice) {
    utterance.voice = voice;
  }
  lastSpokenMessage = analysis.message;
  speechSynthesis.speak(utterance);
}

function englishVoice() {
  if (!("speechSynthesis" in window)) {
    return null;
  }
  return speechSynthesis.getVoices().find((voice) => voice.lang.toLowerCase().startsWith("en")) || null;
}
