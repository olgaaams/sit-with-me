// Storing and cleaning the Gemini API key. (Development-only: the key sits in chrome.storage.)

const STORAGE_KEY = "geminiApiKey";
const QUOTE_PAIRS = [
  ['"', '"'],
  ["'", "'"],
  ["“", "”"],
  ["‘", "’"],
  ["«", "»"],
];

let currentKey = "";

export function getGeminiKey() {
  return currentKey;
}

export async function loadGeminiKey() {
  if (!globalThis.chrome?.storage?.local) {
    return "";
  }
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  currentKey = normalizeGeminiKey(stored?.[STORAGE_KEY]);
  return currentKey;
}

export async function saveGeminiKey(value) {
  if (!globalThis.chrome?.storage?.local) {
    throw new Error("Chrome storage is not available.");
  }
  const key = normalizeGeminiKey(value);
  await chrome.storage.local.set({ [STORAGE_KEY]: key });
  currentKey = key;
  return key;
}

// Pasted keys often carry quotes, spaces, "Bearer " or "KEY=" in front. Strip all of that.
export function normalizeGeminiKey(value) {
  let key = typeof value === "string" ? value : "";
  key = key.replace(/^﻿/, "").replace(/[​‌‍⁠]/g, "").trim();
  let peeled = true;
  while (peeled) {
    peeled = false;
    for (const [open, close] of QUOTE_PAIRS) {
      if (key.length >= 2 && key.startsWith(open) && key.endsWith(close)) {
        key = key.slice(open.length, key.length - close.length).trim();
        peeled = true;
      }
    }
  }
  key = key.replace(/\s+/g, "").replace(/^(?:bearer|gemini_api_key|google_api_key)/i, "");
  return key.startsWith("=") ? key.slice(1) : key;
}

// A safe description for the screen: never shows the whole key.
export function describeGeminiKey(value) {
  const key = normalizeGeminiKey(value);
  if (!key) {
    return "No Gemini key is saved.";
  }
  return key.length <= 4
    ? `Gemini key length ${key.length}.`
    : `Gemini key length ${key.length}, starts with ${key.slice(0, 4)}.`;
}

export function geminiHeaders(key) {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${normalizeGeminiKey(key)}`,
  };
}
