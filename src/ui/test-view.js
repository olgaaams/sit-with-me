// The Test tab: live readouts, a colour-coded timeline, tuning knobs and debugging buttons.

import { resetSettings, saveSettings, settings } from "../config.js";
import { describeGeminiKey, getGeminiKey, saveGeminiKey } from "../gemini-key.js";
import { LANGUAGE_CODES, getLanguage, languageLabel, setLanguage, t } from "../language.js";
import { setMockState, testGemini } from "../model.js";
import { formatDuration } from "../session-log.js";
import { play, synthesize } from "../tts.js";

const MAX_LOG_LINES = 100;
const DIFF_BAR_MAX = 0.5; // the meter shows 0-50% of the screen changing

export function initTestView({ events, coach, speech, log, conversation }) {
  const $ = (id) => document.getElementById(id);

  // ===== Live readouts =====

  const readout = {
    watching: $("r-watching"),
    state: $("r-state"),
    guess: $("r-guess"),
    audio: $("r-audio"),
    task: $("r-task"),
    still: $("r-still"),
    tap: $("r-tap"),
    next: $("r-next"),
    calls: $("r-calls"),
    reason: $("r-reason"),
    latency: $("r-latency"),
    pending: $("r-pending"),
    phase: $("r-phase"),
    diff: $("r-diff"),
  };

  function refreshReadouts() {
    const now = Date.now();
    const snap = coach.snapshot(now);
    readout.watching.textContent = coach.isWatching() ? "yes" : "no";
    readout.phase.textContent = conversation.phase();
    readout.state.textContent = snap.state || "—";
    readout.guess.textContent = coach.isWatching() ? snap.guess : "—";
    readout.audio.textContent = speech.isLessonAudible() ? "Lesson has sound" : "Quiet";
    readout.task.textContent = snap.task || "—";
    readout.still.textContent = coach.isWatching() ? `${snap.stillSeconds}s` : "—";
    readout.tap.textContent = snap.secondsSinceTap === null ? "none yet" : `${snap.secondsSinceTap}s ago`;
    readout.next.textContent = !coach.isWatching() ? "—" : snap.settling ? "settling…" : `${snap.nextCheckIn}s`;
    readout.calls.textContent = `${snap.callsLastMinute} / ${settings.maxCallsPerMinute}`;
    readout.reason.textContent = snap.lastReason || "—";
    $("toggle-watch").textContent = coach.isWatching() ? "Pause watching" : "Start watching";
    $("diff-line").style.left = `${(settings.changedShare / DIFF_BAR_MAX) * 100}%`;
  }
  setInterval(refreshReadouts, 500);

  // Screen-change meter and thumbnail.
  let frameCount = 0;
  events.on("frame", ({ dataUrl, changed, changedShare }) => {
    if (changedShare !== null) {
      $("diff-bar").style.width = `${Math.min(changedShare / DIFF_BAR_MAX, 1) * 100}%`;
      $("diff-bar").classList.toggle("is-over", changed);
      readout.diff.textContent = `${Math.round(changedShare * 100)}% of the screen${changed ? " (changed)" : ""}`;
    }
    frameCount += 1;
    if (changed || frameCount % 5 === 1) {
      const screenshot = $("screenshot");
      screenshot.src = dataUrl;
      screenshot.hidden = false;
    }
    if (changed && changedShare !== null) {
      addLog("change", `Screen changed (${Math.round(changedShare * 100)}%)`);
    }
  });

  // ===== Timeline =====

  const eventLog = $("event-log");

  function addLog(kind, text) {
    const line = document.createElement("p");
    line.className = `log-${kind}`;
    const stamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    line.textContent = `${stamp}  ${text}`;
    eventLog.append(line);
    while (eventLog.childElementCount > MAX_LOG_LINES) {
      eventLog.firstElementChild.remove();
    }
    eventLog.scrollTop = eventLog.scrollHeight;
  }

  $("clear-log").addEventListener("click", () => eventLog.replaceChildren());
  events.on("log", ({ kind, text }) => addLog(kind, text));
  events.on("watching", (watching) => addLog("state", watching ? "Started watching" : "Stopped watching"));
  events.on("lesson-audio", (audible) => addLog("speech", audible ? "Lesson started talking" : "Lesson went quiet"));
  // Where the time goes for each hint: model call, then voice, then the child hears it.
  let lastAnswer = null; // { startedAt, ms }
  events.on("spoken", ({ text, how, voiceMs }) => {
    addLog("speech", `Said (${how}): ${text}`);
    if (lastAnswer) {
      const total = Date.now() - lastAnswer.startedAt;
      addLog("answer", `Delay: heard ${total} ms after the call started (model ${lastAnswer.ms} ms, voice ${voiceMs} ms)`);
      lastAnswer = null;
    }
  });
  events.on("transcript", (text) => {
    $("transcript").textContent = `Heard: ${text}`;
    $("transcript").hidden = false;
  });
  events.on("request", ({ pending }) => {
    readout.pending.textContent = pending ? "running…" : "idle";
  });

  // ===== Last answer =====

  events.on("analysis", ({ analysis, reason, ms, question }) => {
    $("result-card").hidden = false;
    $("res-state").textContent = analysis.state;
    $("res-state").dataset.state = analysis.state;
    $("res-spoken").textContent = analysis.should_speak ? "speaks" : "quiet";
    $("res-task").textContent = analysis.task || "—";
    $("res-message").textContent = analysis.message || "—";
    $("res-note").textContent = analysis.note_for_parent || "—";
    $("result").textContent = JSON.stringify(analysis, null, 2);
    readout.latency.textContent = `${ms} ms`;
    lastAnswer = { startedAt: Date.now() - ms, ms };
    const asked = question ? ` · asked: "${question}"` : "";
    addLog("answer", `${analysis.state}${analysis.task ? ` · ${analysis.task}` : ""} · ${ms} ms (${reason})${asked}`);
  });

  // ===== Errors =====

  const errorEl = $("error");
  events.on("error", ({ message }) => {
    errorEl.textContent = message;
    errorEl.hidden = false;
    addLog("error", message);
  });
  events.on("analysis", () => (errorEl.hidden = true));

  // ===== Actions =====

  $("analyze").addEventListener("click", () => coach.analyzeNow());
  $("capture").addEventListener("click", () => coach.captureNow());
  $("toggle-watch").addEventListener("click", () => (coach.isWatching() ? coach.stop() : coach.start()));
  $("test-voice").addEventListener("click", () => speech.sayDirect(t("testVoice")));

  // Try Gemini's own voice: ask for audio, play it, report the timing.
  $("test-gemini-voice").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      addLog("call", "Asking Gemini for a voice...");
      const audio = await synthesize(t("testVoice"));
      const seconds = (audio.samples.length / audio.sampleRate).toFixed(1);
      addLog("answer", `Gemini voice ready in ${audio.ms} ms (${seconds}s of audio)`);
      await play(audio);
    } catch (error) {
      events.emit("error", { message: error.message, kind: "general" });
    } finally {
      button.disabled = false;
    }
  });

  // Language switch: everything else follows from the "language" event.
  const languageSelect = $("language");
  for (const code of LANGUAGE_CODES) {
    languageSelect.append(new Option(languageLabel(code), code));
  }
  languageSelect.value = getLanguage().code;
  languageSelect.addEventListener("change", () => setLanguage(languageSelect.value));
  events.on("language", ({ label }) => addLog("state", `Language: ${label}`));
  $("allow-mic").addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("mic-permission.html") });
  });

  $("test-gemini").addEventListener("click", async (event) => {
    event.currentTarget.disabled = true;
    try {
      addLog("answer", `Gemini says: ${await testGemini()}`);
    } catch (error) {
      events.emit("error", { message: error.message, kind: "general" });
    } finally {
      event.currentTarget.disabled = false;
    }
  });

  // ===== Tuning =====

  $("mock-state").addEventListener("change", (event) => setMockState(event.target.value));

  // [input id, setting name, scale between what is shown and what is stored]
  const knobs = [
    ["set-share", "changedShare", 100],
    ["set-settle", "settleMs", 0.001],
    ["set-first", "firstNudgeS", 1],
    ["set-second", "secondNudgeS", 1],
    ["set-taps", "burstTaps", 1],
  ];

  function showSettings() {
    $("set-gemini-voice").checked = Boolean(settings.geminiVoice);
    for (const [id, name, scale] of knobs) {
      $(id).value = String(Math.round(settings[name] * scale * 100) / 100);
    }
  }

  for (const [id, name, scale] of knobs) {
    $(id).addEventListener("change", (event) => {
      const value = Number(event.target.value);
      if (Number.isFinite(value) && value > 0) {
        settings[name] = value / scale;
        saveSettings();
        refreshReadouts();
      }
    });
  }

  const voiceToggle = $("set-gemini-voice");
  voiceToggle.addEventListener("change", () => {
    settings.geminiVoice = voiceToggle.checked ? 1 : 0;
    saveSettings();
  });

  $("reset-settings").addEventListener("click", () => {
    resetSettings();
    showSettings();
    refreshReadouts();
  });
  showSettings();

  // ===== Gemini key =====

  const keyStatus = $("key-status");
  const keyInput = $("gemini-key");
  keyInput.value = getGeminiKey();
  if (getGeminiKey()) {
    keyStatus.textContent = describeGeminiKey(getGeminiKey());
    keyStatus.hidden = false;
  }

  $("save-key").addEventListener("click", async () => {
    try {
      const key = await saveGeminiKey(keyInput.value);
      keyInput.value = key;
      keyStatus.textContent = key ? describeGeminiKey(key) : "Gemini key cleared.";
      keyStatus.hidden = false;
    } catch (error) {
      events.emit("error", { message: error.message, kind: "general" });
    }
  });

  // ===== Session summary =====

  const summaryBody = $("session-summary-body");

  function paragraph(text) {
    const element = document.createElement("p");
    element.textContent = text;
    return element;
  }

  function list(items) {
    const element = document.createElement("ul");
    for (const item of items) {
      const line = document.createElement("li");
      line.textContent = item;
      element.append(line);
    }
    return element;
  }

  $("end-session").addEventListener("click", () => {
    const { totalMs, stateMs, hints, questions, notes } = log.summary(Date.now());
    const times = Object.entries(stateMs).map(([state, ms]) => `${state}: ${formatDuration(ms)}`);
    summaryBody.replaceChildren(
      paragraph(`You sat together for ${formatDuration(totalMs)}.`),
      paragraph(times.join(". ") + "."),
      paragraph(`Hints given: ${hints}.`),
      paragraph(questions.length ? "The child asked:" : "The child didn't ask a question."),
      ...(questions.length ? [list(questions)] : []),
      paragraph(notes.length ? "Notes for you:" : "No notes for you this time."),
      ...(notes.length ? [list(notes)] : []),
    );
  });

  $("clear-session").addEventListener("click", () => {
    log.clear(Date.now(), coach.isWatching());
    summaryBody.replaceChildren();
  });

  refreshReadouts();
}
