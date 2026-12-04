import type { MessageKey } from './en';

/** 4 Dec 2026 के शब्द हिंदी में (आधार असली, नाम अलग लिखा)। Machine-written: a native speaker checks them. */
export const dec4Hi: Partial<Record<MessageKey, string>> = {
  "idPartly.title": "आपका आधार असली है।",
  "idPartly.body": "हमारी टीम आपका नाम जांच रही है, क्योंकि यह आपके दिए गए नाम से अलग लिखा है। जांच पूरी होने पर हम आपको बताएंगे। आपके 30 दिन तभी शुरू होंगे।",
  "idPartly.anotherId": "हमारी टीम आपसे दूसरा ID मांग रही है: नीचे अपने PAN कार्ड, ड्राइविंग लाइसेंस या वोटर ID की फ़ोटो लें।",
  "idPartly.anotherIdHome": "हमारी टीम आपसे दूसरा ID मांग रही है: अपना ID स्टेप खोलें और अपने PAN कार्ड, ड्राइविंग लाइसेंस या वोटर ID की फ़ोटो लें।",
};
