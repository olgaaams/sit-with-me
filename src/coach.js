// The coach: watches the screen, decides (via the trigger policy) when to ask the model,
// and hands the model's answer to the speech module.
//
// Every second:  take a picture -> shrink + compare with the last one (free, local)
//                -> tell the policy whether the screen changed -> the policy may say "call the model".

import { WATCH_INTERVAL_MS, settings } from "./config.js";
import { analyzeScreen } from "./model.js";
import { captureScreen, compareFrames, toFrame } from "./screen.js";

export function createCoach({ events, speech, policy, conversation }) {
  let watching = false;
  let generation = 0; // goes up on start/stop so an old loop knows to quit
  let referenceFrame = null; // the last frame that counted as a change
  let latestDataUrl = null;
  let request = null; // the model call in flight: { controller }
  let lastAnalysis = null;
  let lastTask = "";
  let lastSaid = "";

  events.on("spoken", ({ text }) => {
    lastSaid = text;
  });

  // Hints said in the old language no longer count as "already said".
  events.on("language", () => {
    lastSaid = "";
  });

  // ----- Start / stop -----

  function start() {
    if (watching) {
      return;
    }
    watching = true;
    generation += 1;
    policy.reset();
    referenceFrame = null;
    lastAnalysis = null;
    lastTask = "";
    lastSaid = "";
    events.emit("watching", true);
    loop(generation);
  }

  function stop() {
    if (!watching) {
      return;
    }
    watching = false;
    generation += 1;
    abortRequest();
    events.emit("watching", false);
  }

  async function loop(mine) {
    while (watching && mine === generation) {
      const started = Date.now();
      try {
        await lookAtScreen(mine);
      } catch (error) {
        if (mine === generation) {
          reportError(error, "Could not watch the screen.");
        }
      }
      const wait = WATCH_INTERVAL_MS - (Date.now() - started);
      if (wait > 0) {
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
  }

  // ----- One look at the screen -----

  async function lookAtScreen(mine) {
    const dataUrl = await captureScreen();
    const frame = await toFrame(dataUrl);
    if (mine !== generation) {
      return;
    }

    const difference = referenceFrame ? compareFrames(referenceFrame, frame, settings.blockDiff) : null;
    const changed = !difference || difference.changedShare >= settings.changedShare;
    if (changed) {
      referenceFrame = frame;
    }
    latestDataUrl = dataUrl;

    if (changed && difference) {
      // A new screen: anything said or pending belongs to the old one.
      // A question being answered is never cancelled by a screen change.
      if (!request?.isQuestion) {
        abortRequest();
      }
      if (!conversation.childBusy()) {
        speech.stop("the screen changed");
      }
      events.emit("screen-change");
    }

    const now = Date.now();
    const decision = policy.step(changed, now);
    events.emit("frame", {
      dataUrl,
      changed,
      meanDiff: difference?.meanDiff ?? null,
      changedShare: difference?.changedShare ?? null,
    });

    if (decision.call) {
      analyze(decision.reason).catch((error) => reportError(error, "Could not analyze the screen."));
    }
  }

  // ----- Asking the model -----

  // Options: dataUrl (default: latest look), question, force (replace a call in flight).
  async function analyze(reason, { dataUrl = latestDataUrl, question = "", force = false } = {}) {
    if (!dataUrl) {
      throw new Error("There is no screen picture yet.");
    }
    if (request && !force) {
      events.emit("log", { kind: "skip", text: `Skipped (${reason}): a call is already running` });
      return;
    }
    abortRequest();

    const screenId = policy.screenId();
    const controller = new AbortController();
    const mine = { controller, isQuestion: Boolean(question) };
    request = mine;

    const now = Date.now();
    const context = {
      ...policy.context(now),
      reason,
      question,
      previousState: lastAnalysis?.state ?? "",
      previousTask: lastTask,
      lastSaid,
    };

    events.emit("log", { kind: "call", text: `Asking Gemini: ${reason}` });
    events.emit("request", { pending: true, reason });
    const started = performance.now();

    try {
      const analysis = await analyzeScreen(dataUrl, context, { signal: controller.signal });
      if (controller.signal.aborted) {
        return;
      }
      if (!question && screenId !== policy.screenId()) {
        events.emit("log", { kind: "skip", text: "Dropped a reply: the screen changed while waiting" });
        return;
      }
      lastAnalysis = analysis;
      if (analysis.task) {
        lastTask = analysis.task;
      }
      events.emit("analysis", { analysis, reason, ms: Math.round(performance.now() - started), question });
      if (analysis.should_speak && analysis.message) {
        if (question || conversation.canHint()) {
          speech.say(analysis.message, { screenId, urgent: Boolean(question) });
        } else {
          events.emit("log", { kind: "speech", text: "Skipped a hint: the child is asking or being answered" });
        }
      }
    } catch (error) {
      if (error?.name === "AbortError" || controller.signal.aborted) {
        return;
      }
      throw error;
    } finally {
      if (request === mine) {
        request = null;
        events.emit("request", { pending: false, reason });
      }
    }
  }

  function abortRequest() {
    if (request) {
      const current = request;
      request = null;
      current.controller.abort();
      events.emit("request", { pending: false, reason: "aborted" });
    }
  }

  // ----- Things the outside world tells us -----

  // The child tapped or pressed a key in the lesson tab.
  function noteTap() {
    policy.noteTap(Date.now());
  }

  // The child asked a question out loud.
  async function ask(question) {
    try {
      const dataUrl = await captureScreen();
      latestDataUrl = dataUrl;
      policy.recordForcedCall("question", Date.now());
      await analyze("the child asked a question", { dataUrl, question, force: true });
    } catch (error) {
      reportError(error, "Could not answer the question.", "ask");
    }
  }

  // The Test tab "Analyze now" button.
  async function analyzeNow() {
    try {
      const dataUrl = await captureScreen();
      latestDataUrl = dataUrl;
      policy.recordForcedCall("manual", Date.now());
      await analyze("manual", { dataUrl, force: true });
    } catch (error) {
      reportError(error, "Could not analyze the screen.");
    }
  }

  // The Test tab "Capture" button: look once, do not call the model.
  async function captureNow() {
    try {
      const dataUrl = await captureScreen();
      latestDataUrl = dataUrl;
      events.emit("frame", { dataUrl, changed: false, meanDiff: null, changedShare: null });
    } catch (error) {
      reportError(error, "Could not capture the screen.");
    }
  }

  function reportError(error, fallback, kind = "general") {
    events.emit("error", { message: error instanceof Error ? error.message : fallback, kind });
  }

  return {
    start,
    stop,
    noteTap,
    ask,
    analyzeNow,
    captureNow,
    isWatching: () => watching,
    snapshot: (now) => ({ ...policy.snapshot(now), task: lastTask, state: lastAnalysis?.state ?? "" }),
  };
}
