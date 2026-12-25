/**
 * The words of the short film "How Laboura works" on the welcome screen (owner, 25 Dec 2026: it explains how
 * Laboura works, in English, Hindi and Kannada first). To add a language, add its code to `FilmLang`, its name to
 * `filmLang`, and one line per scene below: nothing else changes.
 *
 * The film says only what the app does today: joining is free, pay once before meeting anyone, "Interested" and the
 * team fixing the interview, 3 jobs or 3 people, money back or 3 more one time, and the government ID check.
 *
 * Hindi and Kannada were written with the English, not by a native speaker: someone who reads each should check it
 * before real customers see it.
 */
export type FilmLang = 'en' | 'hi' | 'kn';

/** The picture drawn for a scene. */
export type FilmArt = 'bridge' | 'look' | 'check' | 'pay' | 'interested' | 'promise';

export interface FilmScene {
  art: FilmArt;
  title: Record<FilmLang, string>;
  line: Record<FilmLang, string>;
}

/** How long one scene stays, in milliseconds: six scenes make 30 seconds. */
export const SCENE_MS = 5000;

export const FILM_SCENES: readonly FilmScene[] = [
  {
    art: 'bridge',
    title: { en: 'What Laboura does', hi: 'Laboura क्या करता है', kn: 'Laboura ಏನು ಮಾಡುತ್ತದೆ' },
    line: {
      en: 'Laboura connects people who want work with businesses that need staff.',
      hi: 'Laboura काम चाहने वाले लोगों को उन दुकानों और कंपनियों से जोड़ता है जिन्हें स्टाफ़ चाहिए।',
      kn: 'ಕೆಲಸ ಬೇಕಾದವರನ್ನು ಮತ್ತು ಸಿಬ್ಬಂದಿ ಬೇಕಾದ ಅಂಗಡಿ, ಕಂಪನಿಗಳನ್ನು Laboura ಜೋಡಿಸುತ್ತದೆ.',
    },
  },
  {
    art: 'look',
    title: { en: 'Free to join', hi: 'जुड़ना मुफ़्त है', kn: 'ಸೇರುವುದು ಉಚಿತ' },
    line: {
      en: 'Joining is free. Look at jobs or workers near you before you pay anything.',
      hi: 'जुड़ना मुफ़्त है। पैसे देने से पहले अपने आस-पास की नौकरियाँ या कामगार देखें।',
      kn: 'ಸೇರುವುದು ಉಚಿತ. ಹಣ ಕೊಡುವ ಮೊದಲು ನಿಮ್ಮ ಹತ್ತಿರದ ಕೆಲಸಗಳು ಅಥವಾ ಕೆಲಸಗಾರರನ್ನು ನೋಡಿ.',
    },
  },
  {
    art: 'check',
    title: { en: 'Everyone is checked', hi: 'सबकी जाँच होती है', kn: 'ಎಲ್ಲರ ಪರಿಶೀಲನೆ' },
    line: {
      en: 'Every worker’s government ID is checked with a live selfie. Businesses are checked too.',
      hi: 'हर कामगार की सरकारी ID लाइव सेल्फ़ी के साथ जाँची जाती है। दुकानों की भी जाँच होती है।',
      kn: 'ಪ್ರತಿ ಕೆಲಸಗಾರರ ಸರ್ಕಾರಿ ID ಯನ್ನು ಲೈವ್ ಸೆಲ್ಫಿ ಜೊತೆ ಪರಿಶೀಲಿಸುತ್ತೇವೆ. ಅಂಗಡಿಗಳನ್ನೂ ಪರಿಶೀಲಿಸುತ್ತೇವೆ.',
    },
  },
  {
    art: 'pay',
    title: { en: 'Pay once', hi: 'एक ही बार भुगतान', kn: 'ಒಂದೇ ಬಾರಿ ಪಾವತಿ' },
    line: {
      en: 'Pay once, when you are ready. Job seekers: ₹499, GST included. Businesses: ₹499 + GST, or 15% of one month’s salary + GST.',
      hi: 'जब आप तैयार हों, तब एक बार भुगतान करें। नौकरी चाहने वालों के लिए ₹499, GST सहित। बिज़नेस के लिए ₹499 + GST, या एक महीने के वेतन का 15% + GST।',
      kn: 'ನೀವು ಸಿದ್ಧರಾದಾಗ ಒಂದೇ ಬಾರಿ ಪಾವತಿಸಿ. ಕೆಲಸ ಹುಡುಕುವವರಿಗೆ ₹499, GST ಸೇರಿ. ವ್ಯಾಪಾರಗಳಿಗೆ ₹499 + GST, ಅಥವಾ ಒಂದು ತಿಂಗಳ ಸಂಬಳದ 15% + GST.',
    },
  },
  {
    art: 'interested',
    title: { en: 'Tap “Interested”', hi: '“Interested” दबाएँ', kn: '“Interested” ಒತ್ತಿ' },
    line: {
      en: 'Tap “Interested”. When both sides say yes, Laboura’s team calls you both and fixes the interview.',
      hi: '“Interested” दबाएँ। जब दोनों तरफ़ से हाँ हो, तो Laboura की टीम दोनों को कॉल करके इंटरव्यू तय करती है।',
      kn: '“Interested” ಒತ್ತಿ. ಎರಡೂ ಕಡೆಯವರು ಹೌದು ಎಂದಾಗ, Laboura ತಂಡ ಇಬ್ಬರಿಗೂ ಕರೆ ಮಾಡಿ ಸಂದರ್ಶನ ನಿಗದಿ ಮಾಡುತ್ತದೆ.',
    },
  },
  {
    art: 'promise',
    title: { en: 'Our promise', hi: 'हमारा वादा', kn: 'ನಮ್ಮ ಭರವಸೆ' },
    line: {
      en: 'You get 3 jobs or 3 people. If they don’t work out and it isn’t your fault, choose your money back or 3 more, one time.',
      hi: 'आपको 3 नौकरियाँ या 3 लोग मिलते हैं। अगर बात न बने और गलती आपकी न हो, तो पैसे वापस लें या 3 और चुनें, एक बार।',
      kn: 'ನಿಮಗೆ 3 ಕೆಲಸಗಳು ಅಥವಾ 3 ಜನ ಸಿಗುತ್ತಾರೆ. ಸರಿ ಹೋಗದಿದ್ದರೆ ಮತ್ತು ತಪ್ಪು ನಿಮ್ಮದಲ್ಲದಿದ್ದರೆ, ಹಣ ವಾಪಸ್ ಅಥವಾ ಇನ್ನೂ 3 ಆಯ್ಕೆ ಮಾಡಿ, ಒಂದು ಬಾರಿ.',
    },
  },
];

/** The film's own small words: its buttons and its last line. */
export const FILM_WORDS: Record<
  FilmLang,
  { name: string; heading: string; never: string; close: string; again: string; back: string; next: string; pause: string; play: string }
> = {
  en: {
    name: 'English',
    heading: 'How Laboura works',
    never: 'Never pay anyone outside the app.',
    close: 'Close',
    again: 'Play again',
    back: 'Back',
    next: 'Next',
    pause: 'Pause',
    play: 'Play',
  },
  hi: {
    name: 'हिन्दी',
    heading: 'Laboura कैसे काम करता है',
    never: 'ऐप के बाहर किसी को पैसे न दें।',
    close: 'बंद करें',
    again: 'फिर से देखें',
    back: 'पीछे',
    next: 'आगे',
    pause: 'रोकें',
    play: 'चलाएँ',
  },
  kn: {
    name: 'ಕನ್ನಡ',
    heading: 'Laboura ಹೇಗೆ ಕೆಲಸ ಮಾಡುತ್ತದೆ',
    never: 'ಆ್ಯಪ್ ಹೊರಗೆ ಯಾರಿಗೂ ಹಣ ಕೊಡಬೇಡಿ.',
    close: 'ಮುಚ್ಚಿ',
    again: 'ಮತ್ತೆ ನೋಡಿ',
    back: 'ಹಿಂದೆ',
    next: 'ಮುಂದೆ',
    pause: 'ನಿಲ್ಲಿಸಿ',
    play: 'ಪ್ಲೇ ಮಾಡಿ',
  },
};

/** The film's language for the language picked on the first screen (its own name there); English for the others. */
export function filmLang(picked: string): FilmLang {
  if (picked === 'हिन्दी') return 'hi';
  if (picked === 'ಕನ್ನಡ') return 'kn';
  return 'en';
}
