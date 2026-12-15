// The child's tab: the creature, what it says, and the big buttons.
// All text comes from language.js, so it follows the language switch.
//
// The message box shows exactly what the voice is saying: it changes only on the "spoken" event.
// An answer to the child stays on screen for a while even if the lesson screen keeps changing.

import { t } from "../language.js";

const ANSWER_STAYS_MS = 20000; // an answer is not wiped by screen changes for this long
const FRIENDLY_ERRORS = new Set(["mic", "no-speech", "unsupported", "mic-other"]);

export function initChildView({ events, coach, speech, talk, conversation }) {
  const companion = document.getElementById("companion");
  const status = document.getElementById("child-status");
  const bubble = document.getElementById("child-bubble");
  const note = document.getElementById("child-note");
  const micHelp = document.getElementById("mic-help");
  const watchButton = document.getElementById("watch");
  const sayButton = document.getElementById("say-first");
  const talkButton = document.getElementById("talk");
  const muteButton = document.getElementById("mute");
  const allowMicButton = document.getElementById("allow-mic-child");

  let answerLockedUntil = 0; // while this time is in the future, only a new message replaces the box
  let companionState = "";

  // ----- Buttons -----

  watchButton.addEventListener("click", () => (coach.isWatching() ? coach.stop() : coach.start()));
  sayButton.addEventListener("click", () => speech.sayNow(watchButton.textContent.trim()));

  muteButton.addEventListener("click", () => {
    speech.setMuted(!speech.isMuted());
    refreshLabels();
  });

  allowMicButton.addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("mic-permission.html") });
  });

  // Tap to start talking; it stops by itself when the child pauses, or on a second tap.
  talkButton.addEventListener("click", () => talk.toggle());

  // ----- What the screen shows -----

  function refreshLabels() {
    const watching = coach.isWatching();
    watchButton.setAttribute("aria-pressed", String(watching));
    watchButton.querySelector(".button-label").textContent = watching ? t("pause") : t("sit");
    muteButton.setAttribute("aria-pressed", String(speech.isMuted()));
    muteButton.querySelector(".button-label").textContent = speech.isMuted() ? t("unmute") : t("mute");
    talkButton.setAttribute("aria-pressed", String(talk.isListening()));
    talkButton.textContent = talk.isListening() ? t("asking") : t("ask");
  }

  function refreshCompanion() {
    let state = "resting";
    if (talk.isListening()) {
      state = "listening";
    } else if (speech.isSpeaking()) {
      state = "speaking";
    } else if (coach.isWatching()) {
      state = "watching";
    }
    if (state !== companionState) {
      companionState = state;
      companion.setAttribute("class", `companion is-${state}`);
    }
    status.textContent = t(`status${state[0].toUpperCase()}${state.slice(1)}`);
    refreshLabels();
  }

  function showBubble(message) {
    const shown = message || t("bubble");
    bubble.textContent = shown;
    bubble.lang = /[\u0590-\u05FF]/.test(shown) ? "he" : "en";
  }

  // Back to the greeting, unless an answer to the child is still being read.
  function clearBubble() {
    if (Date.now() >= answerLockedUntil && !conversation.childBusy()) {
      showBubble("");
    }
  }

  events.on("watching", refreshCompanion);
  for (const name of ["listening", "speech", "lesson-audio"]) {
    events.on(name, refreshCompanion);
  }
  events.on("listening", (listening) => {
    if (listening) {
      note.hidden = true;
      micHelp.hidden = true;
    }
  });
  // The voice starts (or the message is shown as text when muted): the box shows the same words.
  events.on("spoken", ({ text, urgent }) => {
    answerLockedUntil = urgent ? Date.now() + ANSWER_STAYS_MS : 0;
    showBubble(text);
  });
  // The model has nothing to say for this screen (for example a success screen): clear the box.
  events.on("analysis", ({ analysis, question }) => {
    if (!question && !analysis.should_speak) {
      clearBubble();
    }
  });
  events.on("screen-change", clearBubble);

  // Only microphone-style problems are shown to the child, in friendly words.
  events.on("error", ({ message, kind }) => {
    if (!FRIENDLY_ERRORS.has(kind)) {
      return;
    }
    note.hidden = false;
    micHelp.hidden = kind !== "mic";
    note.textContent = kind === "mic" ? t("noMicChild") : message;
  });

  // A new language: the old message is in the wrong language, so go back to the greeting.
  events.on("language", () => {
    note.hidden = true;
    answerLockedUntil = 0;
    showBubble("");
    refreshCompanion();
  });

  showBubble("");
  refreshCompanion();
}
