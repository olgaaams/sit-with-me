// Speaking to the child.
//
// A message is spoken the moment it is ready, even if the lesson is playing music or sound.
// The voice is Gemini's (see tts.js), with the browser's built-in voice as a fallback when
// Gemini's fails or the Test tab switch turns it off.
//
// Who may speak (hint or answer) is decided by conversation.js. A hint is also dropped if the
// screen changed while its audio was being made (it would be about the wrong task).

import { settings } from "./config.js";
import { getLanguage } from "./language.js";
import { play, stop as stopAudio, synthesize } from "./tts.js";

export function createSpeech(events) {
  let muted = false;
  let speaking = false;
  let lastSpoken = "";
  let lessonAudible = false; // information only: shown in the Test tab, never delays speech
  let watchedTabId = null;
  let speakToken = 0; // goes up whenever speech is stopped or replaced
  let currentJob = null;
  let isStale = () => false; // set by main: is this screen id out of date?

  // ----- Public: speaking -----

  // Speak a message now. Listen for the "spoken" event to know when it is heard.
  // urgent = an answer to the child's own question: never dropped for a screen change.
  function say(message, { screenId = 0, urgent = false } = {}) {
    if (!message) {
      return;
    }
    if (!urgent && message === lastSpoken) {
      return;
    }
    if (muted) {
      // No voice, but the message box still shows it.
      lastSpoken = message;
      events.emit("spoken", { text: message, how: "text only (muted)", voiceMs: 0, urgent });
      return;
    }
    speakNow(message, startSynthesis(message), { screenId, urgent });
  }

  // Speaks text with no rules (the child's "say what is on this button"). Not recorded as a hint.
  function sayNow(text) {
    speakNow(text, startSynthesis(text), { urgent: true, quiet: true });
  }

  // Speaks text with the browser voice only, with no rules (Test tab).
  function sayDirect(text) {
    speakWithBrowser(text, {});
  }

  function stop(reason) {
    speakToken += 1;
    currentJob?.controller.abort();
    currentJob = null;
    stopAudio();
    if ("speechSynthesis" in window) {
      speechSynthesis.cancel();
    }
    events.emit("speech-stopped", { reason });
    if (speaking) {
      setSpeaking(false);
      if (reason) {
        events.emit("log", { kind: "speech", text: `Stopped speaking: ${reason}` });
      }
    }
  }

  function setMuted(value) {
    muted = Boolean(value);
    if (muted) {
      stop();
    }
  }

  // ----- Public: lesson audio (information only) -----

  function watchLessonAudio() {
    if (!globalThis.chrome?.tabs?.onUpdated) {
      return;
    }
    chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
      if (typeof changeInfo.audible === "boolean" && tabId === watchedTabId) {
        setLessonAudible(changeInfo.audible);
      }
    });
    chrome.tabs.onActivated?.addListener(async ({ tabId }) => {
      try {
        const tab = await chrome.tabs.get(tabId);
        watchedTabId = tab.id;
        setLessonAudible(Boolean(tab.audible));
      } catch {
        // The tab closed before we could read it.
      }
    });
    refreshLessonAudio();
  }

  async function refreshLessonAudio() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (tab) {
        watchedTabId = tab.id;
        setLessonAudible(Boolean(tab.audible));
      }
    } catch {
      // Not readable before the extension is opened on a page.
    }
  }

  function setLessonAudible(audible) {
    if (audible !== lessonAudible) {
      lessonAudible = audible;
      events.emit("lesson-audio", audible);
    }
  }

  // ----- Inside: the voice -----

  function setSpeaking(value) {
    if (speaking !== value) {
      speaking = value;
      events.emit("speech", { speaking: value });
    }
  }

  // Starts asking Gemini for the audio (null when the Gemini voice is switched off).
  function startSynthesis(message) {
    if (!settings.geminiVoice) {
      return null;
    }
    const controller = new AbortController();
    const promise = synthesize(message, { signal: controller.signal });
    promise.catch(() => {}); // the failure is handled where the result is awaited
    return { controller, promise };
  }

  async function speakNow(message, job, { screenId = 0, urgent = false, quiet = false } = {}) {
    speakToken += 1;
    const mine = speakToken;
    currentJob = job;
    const done = () => {
      if (mine === speakToken) {
        setSpeaking(false);
      }
    };

    if (job) {
      try {
        const audio = await job.promise;
        if (mine !== speakToken) {
          return; // stopped or replaced while the audio was being made
        }
        if (!urgent && isStale(screenId)) {
          events.emit("log", { kind: "speech", text: "Dropped a message: the screen changed while the voice was loading" });
          return;
        }
        began(message, quiet, `Gemini voice, ${audio.ms} ms`, audio.ms, urgent);
        await play(audio); // resolves when the audio ends or is stopped
        done();
        return;
      } catch (error) {
        if (mine !== speakToken || error?.name === "AbortError") {
          return;
        }
        events.emit("log", { kind: "error", text: `Gemini voice failed (${error.message}); using the browser voice` });
      }
    }

    if (mine !== speakToken) {
      return;
    }
    began(message, quiet, job ? "browser voice (fallback)" : "browser voice", 0, urgent);
    speakWithBrowser(message, { onend: done, onerror: done });
  }

  function began(message, quiet, how, voiceMs = 0, urgent = false) {
    setSpeaking(true);
    if (!quiet) {
      lastSpoken = message;
      events.emit("spoken", { text: message, how, voiceMs, urgent });
    }
  }

  function speakWithBrowser(text, handlers) {
    if (!("speechSynthesis" in window)) {
      handlers.onend?.();
      return;
    }
    const start = () => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = getLanguage().speech;
      utterance.rate = 1;
      utterance.pitch = 1;
      const voice = pickVoice();
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang || getLanguage().speech;
      }
      utterance.onend = handlers.onend ?? null;
      utterance.onerror = handlers.onerror ?? null;
      speechSynthesis.speak(utterance);
    };
    if (speechSynthesis.getVoices().length > 0) {
      start();
      return;
    }
    // Voices load late in Chrome: wait for them once.
    speechSynthesis.addEventListener("voiceschanged", start, { once: true });
    speechSynthesis.getVoices();
  }

  let warnedNoVoice = false;

  function pickVoice() {
    const language = getLanguage().speech.split("-")[0].toLowerCase();
    const matching = speechSynthesis
      .getVoices()
      .filter((voice) => voice.lang.toLowerCase().replace(/_/g, "-").startsWith(language));
    const voice = matching.find((item) => item.local) || matching[0] || null;
    if (!voice && !warnedNoVoice) {
      warnedNoVoice = true;
      events.emit("log", { kind: "error", text: `No ${getLanguage().speech} voice installed; using the browser default.` });
    }
    return voice;
  }

  return {
    say,
    sayNow,
    sayDirect,
    stop,
    setMuted,
    watchLessonAudio,
    setIsStale: (fn) => (isStale = fn),
    isMuted: () => muted,
    isSpeaking: () => speaking,
    isLessonAudible: () => lessonAudible,
  };
}
