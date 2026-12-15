// The one place that knows about languages. Pick a language and everything follows:
// the voice, the microphone, what Gemini is asked to write, and the child's screen text.
// To add a language, add one more entry to LANGUAGES.
//
// Other modules read the current language when they need it (getLanguage / t), and
// listen for the "language" event to refresh what is already on screen.

import { events } from "./events.js";

const STORAGE_KEY = "sitWithMeLanguage";

const LANGUAGES = {
  en: {
    label: "English",
    lang: "en",
    dir: "ltr",
    speech: "en-US", // voice that speaks to the child
    recognition: "en-US", // language the child speaks
    // What we tell Gemini to write.
    childStyle: "very short, warm sentences in simple English a 5-8 year old understands",
    parentStyle: "English",
    strings: {
      tabChild: "Me and my helper",
      bubble: "I'll say something if you get stuck.",
      statusResting: "I'm here with you",
      statusWatching: "I'm watching with you",
      statusListening: "I'm listening",
      statusSpeaking: "I'm telling you something",
      sit: "Sit with me",
      pause: "Take a break",
      ask: "Ask me",
      asking: "I'm listening... tap when done",
      mute: "Mute",
      unmute: "Unmute",
      sayLabel: "Say what is written on this button",
      allowMic: "Allow microphone",
      noMicChild: "I can't hear you yet. Allow the microphone, then tap Ask me.",
      micDenied: "Microphone access was denied. Allow the microphone, then tap Ask me again.",
      micOther: "Could not access the microphone.",
      noSpeech: "I didn't hear anything. Tap Ask me and try again.",
      unsupported: "Speech recognition is not supported in this browser.",
      recognitionStart: "Speech recognition could not start.",
      testVoice: "Hello, I am here to help",
    },
    mock: {
      stuck: { message: "This looks a little tricky. Try the first sound.", note: "The child looks stuck on the current item." },
      idle: { message: "Are you still there? Let's keep going together.", note: "The child appears idle." },
      off_task: { message: "Let's get back to the lesson.", note: "The child appears to be off task." },
      progressing: { note: "The child is moving through the lesson." },
      thinking: { note: "The child is thinking it over." },
      question: { message: "Good question! Let's look at this together.", note: "The child asked: " },
    },
  },

  he: {
    label: "עברית",
    lang: "he",
    dir: "rtl",
    speech: "he-IL",
    recognition: "he-IL",
    // Hebrew verbs depend on gender and we do not know the child's, so use neutral wording.
    childStyle:
      "very short, warm sentences in simple Hebrew a 5-8 year old understands. Do not assume the child's gender: use plural or neutral wording. If you mention an English letter or word from the lesson, keep it in English letters",
    parentStyle: "Hebrew",
    strings: {
      tabChild: "אני והעוזר שלי",
      bubble: "אעזור כשצריך.",
      statusResting: "אני כאן איתך",
      statusWatching: "אני מסתכל איתך",
      statusListening: "אני מקשיב",
      statusSpeaking: "יש לי משהו להגיד",
      sit: "בואו נשב ביחד",
      pause: "הפסקה",
      ask: "אפשר לשאול אותי",
      asking: "אני מקשיב... לחצו כשמסיימים",
      mute: "השתקה",
      unmute: "ביטול השתקה",
      sayLabel: "להגיד מה כתוב על הכפתור",
      allowMic: "לאפשר מיקרופון",
      noMicChild: "אני עדיין לא שומע אתכם. אפשרו את המיקרופון ולחצו שוב.",
      micDenied: "אין גישה למיקרופון. אפשרו אותו ולחצו שוב.",
      micOther: "אי אפשר להשתמש במיקרופון.",
      noSpeech: "לא שמעתי כלום. לחצו ונסו שוב.",
      unsupported: "הדפדפן הזה לא תומך בזיהוי דיבור.",
      recognitionStart: "אי אפשר להתחיל זיהוי דיבור.",
      testVoice: "שלום, אני כאן כדי לעזור",
    },
    mock: {
      stuck: { message: "זה קצת מסובך. נסו את הצליל הראשון.", note: "נראה שהילד תקוע על המשימה הנוכחית." },
      idle: { message: "עדיין כאן? בואו נמשיך ביחד.", note: "נראה שהילד לא פעיל." },
      off_task: { message: "בואו נחזור לשיעור.", note: "נראה שהילד לא עוסק בשיעור." },
      progressing: { note: "הילד מתקדם בשיעור." },
      thinking: { note: "הילד חושב על זה." },
      question: { message: "שאלה טובה! בואו נסתכל על זה ביחד.", note: "הילד שאל: " },
    },
  },
};

export const LANGUAGE_CODES = Object.keys(LANGUAGES);

let current = "en";

export function getLanguage() {
  return { code: current, ...LANGUAGES[current] };
}

// A child-facing text in the current language.
export function t(key) {
  return LANGUAGES[current].strings[key] ?? LANGUAGES.en.strings[key] ?? key;
}

export function languageLabel(code) {
  return LANGUAGES[code]?.label ?? code;
}

export async function loadLanguage() {
  if (!globalThis.chrome?.storage?.local) {
    return;
  }
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  if (stored?.[STORAGE_KEY] in LANGUAGES) {
    current = stored[STORAGE_KEY];
  }
}

export function setLanguage(code) {
  if (!(code in LANGUAGES) || code === current) {
    return;
  }
  current = code;
  if (globalThis.chrome?.storage?.local) {
    chrome.storage.local.set({ [STORAGE_KEY]: code });
  }
  events.emit("language", getLanguage());
}
