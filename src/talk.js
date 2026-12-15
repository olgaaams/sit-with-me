// Tap-to-talk: the child taps Ask me, speaks, and the question is sent when they pause
// (or when they tap the button again). No holding needed.

import { getLanguage, t } from "./language.js";

const MAX_LISTEN_MS = 15000; // never listen forever

export function createTalk(events, { onQuestion, onStart }) {
  let listening = false;
  let recognition = null;
  let session = 0; // goes up to cancel anything still starting
  let heard = "";
  let micAllowed = false; // after one success we skip the permission check
  let limitTimer = null;

  function setListening(value) {
    listening = value;
    clearTimeout(limitTimer);
    limitTimer = value ? setTimeout(stop, MAX_LISTEN_MS) : null;
    events.emit("listening", value);
  }

  function fail(message, kind) {
    events.emit("error", { message, kind });
  }

  // Tap: start listening, or stop and send if already listening.
  function toggle() {
    if (listening) {
      stop();
    } else {
      start();
    }
  }

  async function start() {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition || !navigator.mediaDevices?.getUserMedia) {
      fail(t("unsupported"), "unsupported");
      return;
    }

    onStart?.();
    events.emit("log", { kind: "call", text: "Child tapped Ask me: listening" });
    session += 1;
    const mine = session;
    heard = "";
    setListening(true);

    if (!micAllowed) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
        micAllowed = true;
      } catch (error) {
        if (mine === session) {
          setListening(false);
          const denied = error?.name === "NotAllowedError" || error?.name === "PermissionDeniedError";
          fail(denied ? t("micDenied") : t("micOther"), denied ? "mic" : "mic-other");
        }
        return;
      }
      if (mine !== session) {
        return; // tapped again while the permission was being checked
      }
    }

    recognition = new Recognition();
    recognition.lang = getLanguage().recognition;
    recognition.interimResults = true;
    recognition.continuous = false; // ends by itself after the child pauses

    recognition.onresult = (event) => {
      heard = Array.from(event.results, (result) => result[0].transcript).join("").trim();
      events.emit("transcript", heard);
    };

    recognition.onerror = (event) => {
      if (mine !== session || event.error === "aborted" || event.error === "no-speech") {
        return; // no-speech is handled in onend
      }
      session += 1;
      recognition = null;
      setListening(false);
      const denied = event.error === "not-allowed" || event.error === "service-not-allowed";
      fail(denied ? t("micDenied") : `Speech recognition failed: ${event.error}.`, denied ? "mic" : "mic-other");
    };

    recognition.onend = () => {
      if (mine !== session) {
        return;
      }
      recognition = null;
      setListening(false);
      const question = heard.trim();
      events.emit("log", { kind: "call", text: question ? `Heard the child: "${question}"` : "Heard nothing" });
      if (question) {
        events.emit("question", question);
        onQuestion(question);
      } else {
        fail(t("noSpeech"), "no-speech");
      }
    };

    try {
      recognition.start();
    } catch {
      setListening(false);
      fail(t("recognitionStart"), "mic-other");
    }
  }

  // Stop listening; the recognizer then delivers what it heard through onend.
  function stop() {
    if (recognition) {
      recognition.stop();
    } else if (listening) {
      session += 1; // still starting: cancel
      setListening(false);
    }
  }

  return { toggle, stop, isListening: () => listening };
}
