// What we tell the model, and the shape of what we expect back.
// Change the coach's personality or rules here, nowhere else.

import { getLanguage } from "./language.js";

export const STATES = ["progressing", "thinking", "stuck", "idle", "off_task"];

// The fixed instruction sent with every call. The language part follows the language switch.
export function systemInstruction() {
  const language = getLanguage();
  return [
    "You are a friendly study companion sitting beside a young child (ages 5-8) during an online reading lesson. You can see the child's screen. You are not the teacher; the lesson program is.",
    "Your jobs: (1) read the instruction the lesson is giving right now, (2) judge how the child is doing, (3) say something short only when it helps.",
    "Never give the answer directly. Give a small hint first and a bigger hint only if the child is still stuck.",
    `Talk to the child in ${language.childStyle}. Only talk about the lesson on screen. If the child asked a question, answer it simply and kindly.`,
    `Judge from the current screenshot plus the signals you are given. Write the note for the parent in ${language.parentStyle}.`,
  ].join(" ");
}

// The shape of the reply we ask for.
export function responseSchema() {
  const language = getLanguage();
  return {
    type: "object",
    properties: {
      task: {
        type: "string",
        description: "The instruction the lesson is giving the child right now, in under 12 words. Empty if no task is visible.",
      },
      state: {
        type: "string",
        enum: STATES,
        description:
          "progressing = working on the task and moving forward. thinking = paused briefly, probably working it out. stuck = not moving forward or tapping without progress. idle = not engaging at all. off_task = not on the lesson.",
      },
      should_speak: {
        type: "boolean",
        description: "True only when a spoken message will help right now.",
      },
      message: {
        type: "string",
        description: `One short sentence for the child, in ${language.parentStyle}, under 15 words. Empty when should_speak is false.`,
      },
      note_for_parent: {
        type: "string",
        description: `One short note for the parent, in ${language.parentStyle}. This is not spoken.`,
      },
    },
    required: ["task", "state", "should_speak", "message", "note_for_parent"],
  };
}

// The per-request part of the prompt: what just happened and what the child has been doing.
export function buildPrompt(context) {
  const lines = [
    "Reply with JSON only, matching the schema.",
    `Write the message for the child and the note for the parent in ${getLanguage().parentStyle}.`,
    `Why you are being asked now: ${context.reason || "routine check"}.`,
    `The screen has looked the same for ${context.stillSeconds || 0} seconds.`,
  ];

  if (context.secondsSinceTap === null || context.secondsSinceTap === undefined) {
    lines.push("No taps or key presses were seen from the child yet.");
  } else {
    lines.push(
      `The child last tapped or pressed a key ${context.secondsSinceTap}s ago, and did so ${context.recentTaps || 0} times in the last 20s.`,
    );
  }

  if (context.previousTask) {
    lines.push(`Last task you saw: "${context.previousTask}". Last state you judged: ${context.previousState || "unknown"}.`);
  } else {
    lines.push("This is the first screen you are seeing.");
  }

  lines.push(
    "Speaking rules:",
    "- A new task just appeared (different from the last task): set should_speak to true and give one short hint so the child can start.",
    "- Same task and the child is progressing or thinking: stay quiet.",
    "- Same task and the child is stuck, idle or off task: give a hint, a little bigger than your last one.",
    "- A success checkmark, celebration or reward is showing: stay quiet.",
  );

  if (context.lastSaid) {
    lines.push(`What you already said, do not repeat it: ${context.lastSaid}`);
  }
  if (context.question) {
    lines.push(`The child asked you: ${context.question}`, "Answer the question and set should_speak to true.");
  }
  return lines.join("\n");
}
