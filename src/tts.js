// Gemini text-to-speech: send text, get audio bytes back, play them.
// The reply carries raw 16-bit mono PCM (base64) with no file header, so we decode it
// ourselves and play it through the Web Audio API.

import { GEMINI_TTS_MODEL, GEMINI_TTS_VOICE, GEMINI_TTS_URL } from "./config.js";
import { geminiHeaders, getGeminiKey } from "./gemini-key.js";

let audioContext = null;
let currentSource = null;

// Asks Gemini to speak `text`. Returns { samples: Float32Array, sampleRate, ms }.
export async function synthesize(text, { signal } = {}) {
  const key = getGeminiKey();
  if (!key) {
    throw new Error("Save your Gemini API key first.");
  }

  const started = performance.now();
  const response = await fetch(GEMINI_TTS_URL, {
    method: "POST",
    headers: geminiHeaders(key),
    signal,
    body: JSON.stringify({
      // The style words steer the delivery; only the text after the colon is spoken.
      contents: [{ role: "user", parts: [{ text: `Say warmly and gently, like a kind helper talking to a young child: ${text}` }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: GEMINI_TTS_VOICE } } },
      },
    }),
  });

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.error?.message || `Gemini voice request failed (${response.status}).`);
  }

  const parts = body?.candidates?.[0]?.content?.parts ?? [];
  const audio = parts.map((part) => part.inlineData ?? part.inline_data).find(Boolean);
  if (!audio?.data) {
    const reason = body?.promptFeedback?.blockReason || body?.candidates?.[0]?.finishReason;
    throw new Error(reason ? `Gemini returned no audio (${reason}).` : "Gemini returned no audio.");
  }

  const mimeType = audio.mimeType ?? audio.mime_type ?? "";
  const sampleRate = Number(/rate=(\d+)/.exec(mimeType)?.[1]) || 24000;
  return { samples: pcm16ToFloat(audio.data), sampleRate, ms: Math.round(performance.now() - started) };
}

// Plays decoded audio. Returns a promise that resolves when it ends (or is stopped).
export function play({ samples, sampleRate }) {
  stop();
  audioContext ??= new AudioContext();
  const buffer = audioContext.createBuffer(1, samples.length, sampleRate);
  buffer.copyToChannel(samples, 0);
  const source = audioContext.createBufferSource();
  source.buffer = buffer;
  source.connect(audioContext.destination);
  currentSource = source;
  return new Promise((resolve) => {
    source.onended = () => {
      if (currentSource === source) {
        currentSource = null;
      }
      resolve();
    };
    audioContext.resume().then(() => source.start());
  });
}

export function stop() {
  if (currentSource) {
    const source = currentSource;
    currentSource = null;
    try {
      source.stop();
    } catch {
      // Already stopped.
    }
  }
}

// base64 text -> little-endian 16-bit integers -> floats between -1 and 1.
function pcm16ToFloat(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  const view = new DataView(bytes.buffer);
  const samples = new Float32Array(Math.floor(bytes.length / 2));
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = view.getInt16(index * 2, true) / 32768;
  }
  return samples;
}
