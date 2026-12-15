// Starts everything and connects the parts. Read this file first to see how the app fits together:
//
//   screen.js ──> coach.js ──> model.js (Gemini)
//                   │  ▲
//   triggers.js ────┘  └── content.js reports taps
//                   │
//                   └──> speech.js ──> the child hears it
//   talk.js (child asks a question) ──> coach.js
//   conversation.js: who may speak now (answers beat hints); lesson-mute.js silences the lesson while the child asks
//   ui/*  only show things; they listen to the events bus

import { loadSettings, settings } from "./config.js";
import { createCoach } from "./coach.js";
import { events } from "./events.js";
import { loadGeminiKey } from "./gemini-key.js";
import { loadLanguage } from "./language.js";
import { createConversation } from "./conversation.js";
import { createLessonMute } from "./lesson-mute.js";
import { createSessionLog } from "./session-log.js";
import { createSpeech } from "./speech.js";
import { createTalk } from "./talk.js";
import { createTriggerPolicy } from "./triggers.js";
import { initChildView } from "./ui/child-view.js";
import { initLanguage } from "./ui/i18n.js";
import { initTabs } from "./ui/tabs.js";
import { initTestView } from "./ui/test-view.js";

await Promise.all([loadSettings(), loadGeminiKey(), loadLanguage()]);

const policy = createTriggerPolicy(() => settings);
const speech = createSpeech(events);
const log = createSessionLog();
const conversation = createConversation({ events, speech });
const coach = createCoach({ events, speech, policy, conversation });
const lessonMute = createLessonMute({ events });
const talk = createTalk(events, {
  onQuestion: (question) => coach.ask(question),
  onStart: () => speech.stop("the child wants to talk"),
});

// Speech asks this before it talks: is the screen the message was written for still the screen?
speech.setIsStale((screenId) => screenId !== policy.screenId());

// The session record, for the parent summary.
events.on("watching", (watching) => (watching ? log.startSegment(Date.now()) : log.endSegment(Date.now())));
events.on("spoken", ({ text }) => coach.isWatching() && log.noteHint(text));
events.on("analysis", ({ analysis, question }) => {
  if (!coach.isWatching()) {
    return;
  }
  log.noteState(Date.now(), analysis.state);
  log.noteForParent(analysis.note_for_parent);
  if (question) {
    log.noteQuestion(question);
  }
});

// content.js reports taps and key presses in the lesson tab.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === "interaction" && sender.tab?.active !== false) {
    coach.noteTap();
  }
});

initTabs();
initLanguage();
initChildView({ events, coach, speech, talk, conversation });
initTestView({ events, coach, speech, log, conversation });
speech.watchLessonAudio();

// Switching language: stop talking and listening in the old language.
events.on("language", () => {
  talk.stop();
  speech.stop();
});

window.addEventListener("pagehide", () => {
  lessonMute.release();
  talk.stop();
  speech.stop();
  coach.stop();
});

coach.start();
