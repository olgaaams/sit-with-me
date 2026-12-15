// While the child asks a question, mute the lesson tab so the microphone does not hear the
// lesson and the answer is not drowned out. The sound comes back when the assistant is no
// longer busy with the child (see conversation.js). A tab the user had already muted stays muted.
//
//   listening / waiting / answering  ->  MUTED        idle / hinting  ->  sound back

const SAFETY_MS = 70000; // always give the sound back eventually
const MUTED_PHASES = new Set(["listening", "waiting", "answering"]);

export function createLessonMute({ events }) {
  let held = null; // { tabId, wasMuted }
  let wanted = false; // false as soon as release() is called, even if hold() is still starting
  let safetyTimer = null;

  async function hold() {
    wanted = true;
    clearTimeout(safetyTimer);
    safetyTimer = setTimeout(release, SAFETY_MS);
    if (held || !globalThis.chrome?.tabs?.query) {
      return;
    }
    try {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (!wanted || !tab?.id) {
        return;
      }
      held = { tabId: tab.id, wasMuted: tab.mutedInfo?.muted === true };
      if (!held.wasMuted) {
        await chrome.tabs.update(tab.id, { muted: true });
        events.emit("log", { kind: "speech", text: "Lesson sound muted while the child asks" });
      }
    } catch {
      held = null; // the tab went away or cannot be muted: carry on without it
    }
  }

  async function release() {
    wanted = false;
    clearTimeout(safetyTimer);
    const current = held;
    held = null;
    if (current && !current.wasMuted) {
      try {
        await chrome.tabs.update(current.tabId, { muted: false });
        events.emit("log", { kind: "speech", text: "Lesson sound back on" });
      } catch {
        // The tab closed; nothing to restore.
      }
    }
  }

  events.on("phase", ({ phase }) => (MUTED_PHASES.has(phase) ? hold() : release()));

  return { release };
}
