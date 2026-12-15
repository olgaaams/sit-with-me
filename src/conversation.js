// The assistant's state machine: WHO is allowed to speak right now.
//
//   idle ──child taps Ask me──► listening ──question heard──► waiting ──answer ready──► answering ──audio ends──► idle
//     │                            │ (nothing heard / error)     │ (error)                 │
//     │                            └──────────────► idle ◄───────┴─────────────────────────┘
//     └──hint starts speaking──► hinting ──audio ends, or screen changes──► idle
//
// Rules:
//   1. An answer to the child always beats a hint. From the moment the child taps Ask me until
//      their answer has been spoken, hints are not allowed (not spoken, not shown).
//   2. A screen change cancels a hint, but never touches a question or its answer.
//   3. The message box shows exactly what is being spoken (see child-view.js: it listens to "spoken").
//
// Events in:  listening, question, analysis, spoken, speech, speech-stopped, error, language
// Events out: phase {phase, previous, why}

const CHILD_PHASES = new Set(["listening", "waiting", "answering"]);
const CHILD_ERRORS = new Set(["mic", "mic-other", "no-speech", "unsupported", "ask"]);
const SAFETY_MS = 60000; // never stay busy forever

export function createConversation({ events, speech }) {
  let phase = "idle";
  let safetyTimer = null;

  function go(next, why) {
    if (next === phase) {
      return;
    }
    const previous = phase;
    phase = next;
    clearTimeout(safetyTimer);
    if (next !== "idle") {
      safetyTimer = setTimeout(() => go("idle", "timed out"), SAFETY_MS);
    }
    events.emit("phase", { phase, previous, why });
    events.emit("log", { kind: "state", text: `Assistant: ${previous} → ${next} (${why})` });
  }

  // The child taps Ask me.
  events.on("listening", (listening) => listening && go("listening", "the child tapped Ask me"));

  // The question was heard and is being sent.
  events.on("question", () => go("waiting", "the question was heard"));

  // The model answered a question: speak it, or go back to idle if there is nothing to say.
  events.on("analysis", ({ analysis, question }) => {
    if (question) {
      const willSpeak = analysis.should_speak && analysis.message;
      go(willSpeak ? "answering" : "idle", willSpeak ? "the answer is ready" : "no answer to speak");
    }
  });

  // A hint started speaking.
  events.on("spoken", ({ urgent }) => !urgent && phase === "idle" && go("hinting", "a hint started"));

  // Audio ended or was stopped.
  events.on("speech", ({ speaking }) => {
    if (!speaking && (phase === "answering" || phase === "hinting")) {
      go("idle", "speech ended");
    }
  });
  events.on("speech-stopped", () => {
    if (phase === "answering" || phase === "hinting") {
      go("idle", "speech was stopped");
    }
  });

  // The answer was muted (text only): there is no audio to wait for.
  events.on("spoken", ({ urgent, how }) => urgent && String(how).startsWith("text only") && go("idle", "answer shown as text"));

  events.on("error", ({ kind }) => {
    if (CHILD_ERRORS.has(kind) && CHILD_PHASES.has(phase)) {
      go("idle", `error: ${kind}`);
    }
  });
  events.on("language", () => go("idle", "the language changed"));

  return {
    phase: () => phase,
    // Hints are allowed only when the child is not in the middle of asking something.
    canHint: () => phase === "idle" || phase === "hinting",
    // True while the child's question or its answer is in progress.
    childBusy: () => CHILD_PHASES.has(phase),
  };
}
