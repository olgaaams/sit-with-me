const USE_MOCK = true;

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
  const result = USE_MOCK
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

function callRealModel(screenshotDataUrl, history, secondsUnchanged, question) {
  // Gemini call will go here.
}
