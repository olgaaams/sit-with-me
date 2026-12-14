const USE_MOCK = true;
const GEMINI_MODEL = "gemini-3.8-flash";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    state: {
      type: "string",
      enum: ["progressing", "stuck", "idle", "off_task"],
      description: "What the child is doing on the Reading Eggs screen.",
    },
    should_speak: {
      type: "boolean",
      description: "True only when a short spoken hint will help.",
    },
    message: {
      type: "string",
      description: "One short sentence for the child. Empty when should_speak is false.",
    },
    note_for_parent: {
      type: "string",
      description: "One short note for the parent. This is not spoken.",
    },
  },
  required: ["state", "should_speak", "message", "note_for_parent"],
};

let geminiApiKey = "";

const LEVEL_1_AFTER_SECONDS = 25;
const LEVEL_2_AFTER_SECONDS = 50;

const MOCK_STATES = ["progressing", "stuck", "idle", "off_task"];

const MOCK_RESULTS = {
  progressing: {
    state: "progressing",
    should_speak: false,
    message: "",
    note_for_parent: "The child is moving through the lesson.",
  },
  stuck: {
    state: "stuck",
    should_speak: true,
    message: "Hmm, that looks tricky! Try sounding out the first letter.",
    note_for_parent: "The child looks stuck on the current item.",
  },
  idle: {
    state: "idle",
    should_speak: true,
    message: "Are you still there? Let's try the next one together.",
    note_for_parent: "The child appears idle.",
  },
  off_task: {
    state: "off_task",
    should_speak: true,
    message: "Let's get back to our lesson!",
    note_for_parent: "The child appears to be off task.",
  },
};

const LEVEL_2_STUCK = {
  state: "stuck",
  should_speak: true,
  message: "Let's try it together. Say the first sound out loud, then add the next sound.",
  note_for_parent: "The child has been still for a long time and received a stronger hint.",
};

let mockOverride = null;

const KEY_QUOTES = [
  ['"', '"'],
  ["'", "'"],
  ["“", "”"],
  ["‘", "’"],
  ["«", "»"],
];

export function normalizeGeminiKey(value) {
  let key = typeof value === "string" ? value : "";
  key = key.replace(/^\uFEFF/, "").replace(/[\u200B\u200C\u200D\u2060]/g, "");
  key = key.trim();
  let peeled = true;
  while (peeled) {
    peeled = false;
    for (const [open, close] of KEY_QUOTES) {
      if (key.length >= open.length + close.length && key.startsWith(open) && key.endsWith(close)) {
        key = key.slice(open.length, key.length - close.length).trim();
        peeled = true;
      }
    }
  }
  key = key.replace(/\s+/g, "");
  key = key.replace(/^(?:bearer|gemini_api_key|google_api_key)/i, "");
  if (key.startsWith("=")) {
    key = key.slice(1);
  }
  return key;
}

export function describeGeminiKey(value) {
  const key = normalizeGeminiKey(value);
  if (!key) {
    return "No Gemini key is saved.";
  }
  if (key.length <= 4) {
    return `Gemini key length ${key.length}.`;
  }
  return `Gemini key length ${key.length}, starts with ${key.slice(0, 4)}.`;
}

export function setGeminiApiKey(key) {
  geminiApiKey = normalizeGeminiKey(key);
}

export function setMockState(state) {
  if (state === null || state === "" || state === "off") {
    mockOverride = null;
    return;
  }
  if (!MOCK_STATES.includes(state)) {
    throw new Error(`Unknown mock state: ${state}`);
  }
  mockOverride = state;
}

export function analyzeScreen(screenshotDataUrl, history, secondsUnchanged = 0, fields = {}) {
  const question = typeof fields.question === "string" ? fields.question.trim() : "";
  const result =
    USE_MOCK || mockOverride
      ? mockResult(secondsUnchanged, question)
      : callRealModel(screenshotDataUrl, history, secondsUnchanged, question);

  return Promise.resolve(result).then((value) => {
    console.log("secondsUnchanged", secondsUnchanged);
    console.log("state", value?.state);
    console.log("should_speak", value?.should_speak);
    return value;
  });
}

function mockResult(secondsUnchanged, question) {
  if (question) {
    return {
      state: "progressing",
      should_speak: true,
      message: "Good question! Let's look at it together.",
      note_for_parent: `The child asked: ${question}`,
    };
  }
  if (mockOverride) {
    return { ...MOCK_RESULTS[mockOverride] };
  }
  if (secondsUnchanged >= LEVEL_2_AFTER_SECONDS) {
    return { ...LEVEL_2_STUCK };
  }
  if (secondsUnchanged >= LEVEL_1_AFTER_SECONDS) {
    return { ...MOCK_RESULTS.stuck };
  }
  return { ...MOCK_RESULTS.progressing };
}

async function callRealModel(screenshotDataUrl, history, secondsUnchanged, question) {
  if (!geminiApiKey) {
    throw new Error("Save your Gemini API key in the side panel.");
  }

  const response = await fetch(GEMINI_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": geminiApiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { text: promptText(history, secondsUnchanged, question) },
            screenshotPart(screenshotDataUrl),
          ],
        },
      ],
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 2048,
        responseMimeType: "application/json",
        responseSchema: RESPONSE_SCHEMA,
      },
    }),
  });

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body?.error?.message || `Gemini request failed (${response.status}).`;
    throw new Error(`${message} ${describeGeminiKey(geminiApiKey)}`);
  }

  const text = (body?.candidates?.[0]?.content?.parts || [])
    .map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("")
    .trim();
  if (!text) {
    const reason = body?.promptFeedback?.blockReason || body?.candidates?.[0]?.finishReason;
    throw new Error(reason ? `Gemini returned no answer (${reason}).` : "Gemini returned no answer.");
  }

  let parsed;
  try {
    parsed = JSON.parse(text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  } catch {
    throw new Error("Gemini did not return JSON.");
  }

  const state = MOCK_STATES.includes(parsed?.state) ? parsed.state : "progressing";
  const message = typeof parsed?.message === "string" ? parsed.message.trim() : "";
  const note = typeof parsed?.note_for_parent === "string" ? parsed.note_for_parent.trim() : "";
  return {
    state,
    should_speak: Boolean(parsed?.should_speak) && message.length > 0,
    message,
    note_for_parent: note,
  };
}

function promptText(history, secondsUnchanged, question) {
  const recent = (Array.isArray(history) ? history : []).slice(-5).map((item) => ({
    state: item?.state,
    message: item?.message,
    note_for_parent: item?.note_for_parent,
  }));
  const lines = [
    "You sit beside a young child using Reading Eggs.",
    "Look at the screenshot and decide if the child is progressing, stuck, idle, or off task.",
    `The screen has looked the same for ${secondsUnchanged} seconds.`,
    "Speak only a short, kind hint. Do not give the full answer.",
    "Leave message empty and set should_speak to false when the child is progressing.",
    "If a recent message already said the same hint, say something new or stay quiet.",
  ];
  if (question) {
    lines.push(`The child just asked: ${question}`);
    lines.push("Answer that question about this screen in one short spoken sentence and set should_speak to true.");
  }
  if (recent.length > 0) {
    lines.push(`Recent results: ${JSON.stringify(recent)}`);
  }
  return lines.join("\n");
}

function screenshotPart(screenshotDataUrl) {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(screenshotDataUrl || "");
  if (!match) {
    throw new Error("The screenshot was not an image.");
  }
  return {
    inline_data: {
      mime_type: match[1],
      data: match[2],
    },
  };
}
