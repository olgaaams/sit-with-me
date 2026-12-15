// Talking to Gemini (or a canned mock). Input: a screenshot and context. Output: one analysis:
//   { task, state, should_speak, message, note_for_parent }

import {
  GEMINI_TIMEOUT_MS,
  GEMINI_URL,
  MAX_OUTPUT_TOKENS,
  USE_MOCK,
} from "./config.js";
import { describeGeminiKey, geminiHeaders, getGeminiKey } from "./gemini-key.js";
import { getLanguage } from "./language.js";
import { STATES, buildPrompt, responseSchema, systemInstruction } from "./prompt.js";
import { shrinkForModel } from "./screen.js";

// ---------- Mock mode (Test tab "Mock override") ----------

let mockOverride = null;

export function setMockState(state) {
  if (!state || state === "off") {
    mockOverride = null;
  } else if (STATES.includes(state)) {
    mockOverride = state;
  } else {
    throw new Error(`Unknown mock state: ${state}`);
  }
}

function mockAnalysis(context) {
  const { mock } = getLanguage();
  if (context.question) {
    return {
      task: "Mock task",
      state: "progressing",
      should_speak: true,
      message: mock.question.message,
      note_for_parent: `${mock.question.note}${context.question}`,
    };
  }
  const state = mockOverride ?? (context.stillSeconds >= 20 ? "stuck" : "progressing");
  const reply = mock[state];
  const speaks = Boolean(reply.message);
  return {
    task: "Mock task",
    state,
    should_speak: speaks,
    message: reply.message ?? "",
    note_for_parent: reply.note,
  };
}

// ---------- The real call ----------

export async function analyzeScreen(screenshotDataUrl, context, { signal } = {}) {
  if (USE_MOCK || mockOverride) {
    return mockAnalysis(context);
  }

  const key = getGeminiKey();
  if (!key) {
    throw new Error("Save your Gemini API key in the Test tab.");
  }

  const image = await shrinkForModel(screenshotDataUrl);
  if (signal?.aborted) {
    throw abortError();
  }

  const body = await postToGemini(
    {
      system_instruction: { parts: [{ text: systemInstruction() }] },
      contents: [
        {
          role: "user",
          parts: [imagePart(image), { text: buildPrompt(context) }],
        },
      ],
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        responseMimeType: "application/json",
        responseSchema: responseSchema(),
        thinkingConfig: { thinkingBudget: 0 },
      },
    },
    key,
    signal,
  );
  return parseReply(replyText(body));
}

// Used by the Test tab to check the key and connection.
export async function testGemini() {
  const key = getGeminiKey();
  if (!key) {
    throw new Error("Save your Gemini API key first.");
  }
  const body = await postToGemini(
    { contents: [{ role: "user", parts: [{ text: "Reply with exactly this sentence: Sit-With-Me can hear Gemini." }] }] },
    key,
  );
  return replyText(body) || "Gemini returned no text.";
}

async function postToGemini(payload, key, signal) {
  const timeout = AbortSignal.timeout(GEMINI_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(GEMINI_URL, {
      method: "POST",
      headers: geminiHeaders(key),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      body: JSON.stringify(payload),
    });
  } catch (error) {
    if (signal?.aborted) {
      throw abortError();
    }
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw new Error("Gemini took too long to answer. Try again.");
    }
    throw new Error("Could not reach Gemini. Check your connection and try again.");
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(errorMessage(body, response.status, key));
  }
  return body;
}

function replyText(body) {
  const text = (body?.candidates?.[0]?.content?.parts || [])
    .map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("")
    .trim();
  if (!text && body) {
    const reason = body?.promptFeedback?.blockReason || body?.candidates?.[0]?.finishReason;
    if (reason) {
      throw new Error(`Gemini returned no answer (${reason}).`);
    }
  }
  return text;
}

function parseReply(text) {
  if (!text) {
    throw new Error("Gemini returned no answer.");
  }
  const stripped = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try {
    const parsed = JSON.parse(stripped);
    const message = limitWords(typeof parsed?.message === "string" ? parsed.message.trim() : "", 15);
    return {
      task: typeof parsed?.task === "string" ? parsed.task.trim() : "",
      state: STATES.includes(parsed?.state) ? parsed.state : "progressing",
      should_speak: Boolean(parsed?.should_speak) && message.length > 0,
      message,
      note_for_parent: typeof parsed?.note_for_parent === "string" ? parsed.note_for_parent.trim() : "",
    };
  } catch {
    return { task: "", state: "progressing", should_speak: false, message: "", note_for_parent: "The model reply could not be read." };
  }
}

function errorMessage(body, status, key) {
  const message =
    body?.error?.message || (Array.isArray(body) && body[0]?.error?.message) || `Gemini request failed (${status}).`;
  return `${message.split(key).join("the saved key")} ${describeGeminiKey(key)}`;
}

function imagePart(dataUrl) {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || "");
  if (!match) {
    throw new Error("The screenshot was not an image.");
  }
  return { inline_data: { mime_type: match[1], data: match[2] } };
}

function limitWords(text, maxWords) {
  const words = text.split(/\s+/).filter(Boolean);
  return words.length <= maxWords ? text : words.slice(0, maxWords).join(" ");
}

function abortError() {
  const error = new Error("Aborted");
  error.name = "AbortError";
  return error;
}
