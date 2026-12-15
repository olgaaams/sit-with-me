# sit-with-me
Hackathon project: a Chrome side-panel companion that sits with a child during a Reading Eggs lesson.
It reads the instruction on screen, judges how the child is doing (progressing, thinking, stuck, idle,
off task) and says a short hint only when it helps.

## How it fits together

Start with `src/main.js`; it wires everything. Every file does one job.

| File | Job |
| --- | --- |
| `src/language.js` | English / Hebrew: voice, microphone, what Gemini writes, and all child-facing text. Switch it in the Test tab. |
| `src/config.js` | Every constant and tunable setting (saved from the Test tab). |
| `src/triggers.js` | **When** to call the model. Pure logic: screen settled after a change, screen still for a while, repeated taps, plus a call budget. |
| `src/screen.js` | Take the screenshot, compare two frames, shrink for the model. |
| `src/coach.js` | Looks at the screen every second, asks `triggers.js`, calls the model, hands answers to speech. |
| `src/prompt.js` | The system prompt, reply schema, and per-request prompt. |
| `src/model.js` | The Gemini call, reply parsing, and mock mode. |
| `src/speech.js` | Speaks to the child the moment a hint is ready (Gemini voice, browser voice as fallback); drops messages for a screen that has changed. |
| `src/lesson-mute.js` | Mutes the lesson tab while the child asks a question, restores it after the answer. |
| `src/conversation.js` | The assistant state machine: who may speak now (answers beat hints). |
| `src/tts.js` | Gemini text-to-speech: request audio, decode, play. |
| `src/talk.js` | Tap-to-talk questions from the child. |
| `src/session-log.js` | Data for the parent summary. |
| `src/events.js` | Tiny event bus connecting the parts. |
| `src/ui/*` | Screens only: tabs, child view, Test tab. |
| `content.js` | In the lesson page: reports that the child tapped or pressed a key (never what). |
| `background.js` | One line: the toolbar button opens the side panel. |

## When the model is called

1. The screen changed a lot, then stopped moving (a new task).
2. The screen has not changed for 20s, then 45s, then every 60s (thinking turning into stuck).
3. Four taps in 8s with no screen change (struggling).
4. The child asked a question, or you pressed Analyze now.

At most 8 calls per minute and 3s apart. All numbers are in `src/config.js` and the Test tab's Tuning section.
