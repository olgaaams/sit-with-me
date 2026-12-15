// Every number and switch the extension uses lives here, so there is one place to tune.

// ---- Model ----
export const USE_MOCK = false; // true = canned replies, no API calls
export const GEMINI_MODEL = "gemini-2.5-flash";
export const GEMINI_URL = `https://www.wixapis.com/google/v1beta/models/${GEMINI_MODEL}:generateContent`;
export const GEMINI_TIMEOUT_MS = 25000;
export const GEMINI_TTS_MODEL = "gemini-2.5-flash-preview-tts"; // preview names change: check the docs
export const GEMINI_TTS_URL = `https://www.wixapis.com/google/v1beta/models/${GEMINI_TTS_MODEL}:generateContent`;
export const GEMINI_TTS_VOICE = "Kore"; // one of Gemini's prebuilt voices
export const MAX_OUTPUT_TOKENS = 220;
export const MAX_SCREENSHOT_WIDTH = 768; // the model sees the screen at this width
export const JPEG_QUALITY = 0.7;

// ---- Screen watching ----
export const WATCH_INTERVAL_MS = 1000; // how often we look at the screen (cheap, local only)
export const FRAME_SIZE = 64; // screens are shrunk to 64x64 grayscale for comparing
export const BLOCK_SIZE = 8; // ...and compared in 8x8 pixel blocks (64 blocks in total)

// ---- Speech ----
// (The voice and microphone language come from src/language.js.)

// ---- Tunable at runtime from the Test tab (saved in chrome.storage) ----
export const DEFAULT_SETTINGS = {
  blockDiff: 12, // a block counts as changed when its pixels moved this much (0-255)
  changedShare: 0.05, // the screen counts as changed when this share of blocks changed (4 of 64)
  settleMs: 1500, // after a change, wait this long for the screen to stop moving
  settleMaxMs: 5000, // ...but never wait longer than this (animations, videos)
  firstNudgeS: 20, // screen unchanged this long -> ask the model (is the child stuck?)
  secondNudgeS: 45, // ...and again here, with a bigger hint
  repeatS: 60, // after that, ask again every this many seconds
  burstTaps: 4, // this many taps...
  burstWindowMs: 8000, // ...within this window, with no screen progress, means struggling
  burstCooldownMs: 20000, // do not report a tap burst more often than this
  idleAfterS: 45, // no taps and no change for this long looks idle
  minGapMs: 3000, // never call the model twice within this time
  maxCallsPerMinute: 8, // hard budget
  geminiVoice: 1, // 1 = speak with Gemini's voice, 0 = the browser's built-in voice
};

export const settings = { ...DEFAULT_SETTINGS };

const STORAGE_KEY = "sitWithMeSettings";

export async function loadSettings() {
  if (!globalThis.chrome?.storage?.local) {
    return;
  }
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const saved = stored?.[STORAGE_KEY];
  if (saved && typeof saved === "object") {
    for (const name of Object.keys(DEFAULT_SETTINGS)) {
      if (typeof saved[name] === "number" && Number.isFinite(saved[name])) {
        settings[name] = saved[name];
      }
    }
  }
}

export function saveSettings() {
  if (globalThis.chrome?.storage?.local) {
    chrome.storage.local.set({ [STORAGE_KEY]: { ...settings } });
  }
}

export function resetSettings() {
  Object.assign(settings, DEFAULT_SETTINGS);
  saveSettings();
}
