const USE_MOCK = true;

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

let mockState = "progressing";

export function setMockState(state) {
  if (!MOCK_STATES.includes(state)) {
    throw new Error(`Unknown mock state: ${state}`);
  }
  mockState = state;
}

export function analyzeScreen(screenshotDataUrl, history) {
  if (USE_MOCK) {
    return Promise.resolve({ ...MOCK_RESULTS[mockState] });
  }

  return Promise.resolve(callRealModel(screenshotDataUrl, history));
}

function callRealModel(screenshotDataUrl, history) {
  // Gemini call will go here.
}
