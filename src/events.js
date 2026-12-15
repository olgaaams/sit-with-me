// A tiny event bus. Modules announce things ("analysis", "error", "log"...) and
// the screens listen. This replaces reading text out of the page to find out what happened.
//
// Events used across the app:
//   frame        {dataUrl, changed, meanDiff, changedShare}   every look at the screen
//   screen-change                                             a significant change was seen
//   request      {pending, reason}                            a model call started / ended
//   analysis     {analysis, reason, ms, question}             the model answered
//   spoken       {text}                                       the child heard a message
//   speech       {speaking}                                   voice started / stopped
//   lesson-audio boolean                                      the lesson started / stopped talking
//   watching     boolean                                      watching turned on / off
//   listening    boolean                                      the mic turned on / off
//   transcript   string                                       what the child said
//   error        {message, kind}                              something went wrong
//   log          {kind, text}                                 a line for the Test tab timeline

export function createEvents() {
  const listeners = new Map();
  return {
    on(name, listener) {
      if (!listeners.has(name)) {
        listeners.set(name, new Set());
      }
      listeners.get(name).add(listener);
      return () => listeners.get(name).delete(listener);
    },
    emit(name, data) {
      for (const listener of listeners.get(name) ?? []) {
        try {
          listener(data);
        } catch (error) {
          console.error(`Listener for "${name}" failed`, error);
        }
      }
    },
  };
}

export const events = createEvents();
