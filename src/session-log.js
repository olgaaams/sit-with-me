// A record of one sit-down, for the parent summary. No screens, no browser APIs.

import { STATES } from "./prompt.js";

export function createSessionLog() {
  let segments = []; // [{start, end}] each stretch of time we were watching
  let openStart = 0; // start of the current stretch, 0 if not watching
  let stateChanges = []; // [{at, state}]
  let hints = [];
  let questions = [];
  let notes = [];

  function startSegment(now) {
    openStart ||= now;
  }

  function endSegment(now) {
    if (openStart) {
      segments.push({ start: openStart, end: now });
      openStart = 0;
    }
  }

  function noteState(at, state) {
    stateChanges.push({ at, state });
  }

  function noteHint(text) {
    hints.push(text);
  }

  function noteQuestion(question) {
    questions.push(question);
  }

  function noteForParent(note) {
    if (note && !notes.includes(note)) {
      notes.push(note);
    }
  }

  function clear(now, watching) {
    segments = [];
    stateChanges = [];
    hints = [];
    questions = [];
    notes = [];
    openStart = watching ? now : 0;
  }

  function stateBefore(time) {
    let state = "";
    for (const change of stateChanges) {
      if (change.at >= time) {
        break;
      }
      state = change.state;
    }
    return state;
  }

  // Adds up how long the child spent in each state.
  function summary(now) {
    const all = openStart ? [...segments, { start: openStart, end: now }] : segments;
    const stateMs = Object.fromEntries(STATES.map((state) => [state, 0]));
    let totalMs = 0;

    for (const segment of all) {
      totalMs += segment.end - segment.start;
      let state = stateBefore(segment.start);
      let cursor = segment.start;
      for (const change of stateChanges.filter((item) => item.at >= segment.start && item.at <= segment.end)) {
        if (state in stateMs) {
          stateMs[state] += Math.max(0, change.at - cursor);
        }
        cursor = change.at;
        state = change.state;
      }
      if (state in stateMs) {
        stateMs[state] += Math.max(0, segment.end - cursor);
      }
    }

    return { totalMs, stateMs, hints: hints.length, questions: [...questions], notes: [...notes] };
  }

  return { startSegment, endSegment, noteState, noteHint, noteQuestion, noteForParent, clear, summary };
}

export function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) {
    return `${totalSeconds} sec`;
  }
  if (seconds === 0) {
    return `${minutes} min`;
  }
  return `${minutes} min ${seconds} sec`;
}
