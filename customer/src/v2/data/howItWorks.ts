/**
 * The words of the short film "How Laboura works" on the welcome screen (owner, 25 Dec 2026: it explains how
 * Laboura works, in English, Hindi and Kannada first). To add a language, add its code to `FilmLang`, its name to
 * `filmLang`, and one line per scene below: nothing else changes.
 *
 * The film says only what the app does today: joining and "Interested" are free, the fee comes when an interview waits, the
 * interview the business fixes, one fee for up to 3 interviews with its refund, and the government ID check.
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
      en: 'Joining is free. Looking at jobs or people near you is free too.',
      hi: 'जुड़ना मुफ़्त है। आस-पास की नौकरियाँ या लोग देखना भी मुफ़्त है।',
      kn: 'ಸೇರುವುದು ಉಚಿತ. ನಿಮ್ಮ ಹತ್ತಿರದ ಕೆಲಸಗಳು ಅಥವಾ ಜನರನ್ನು ನೋಡುವುದೂ ಉಚಿತ.',
    },
  },
  {
    art: 'interested',
    title: { en: 'Tap “Interested”', hi: '“Interested” दबाएँ', kn: '“Interested” ಒತ್ತಿ' },
    line: {
      en: 'Tap “Interested”: it is free. When both sides say yes, the business picks the interview times.',
      hi: '“Interested” दबाएँ: यह मुफ़्त है। जब दोनों तरफ़ से हाँ हो, तो बिज़नेस इंटरव्यू के समय चुनता है।',
      kn: '“Interested” ಒತ್ತಿ: ಇದು ಉಚಿತ. ಎರಡೂ ಕಡೆಯವರು ಹೌದು ಎಂದಾಗ, ಬಿಸಿನೆಸ್ ಇಂಟರ್ವ್ಯೂ ಸಮಯ ಆರಿಸುತ್ತದೆ.',
    },
  },
  {
    art: 'check',
    title: { en: 'Checked before an interview', hi: 'इंटरव्यू से पहले जाँच', kn: 'ಸಂದರ್ಶನಕ್ಕೆ ಮೊದಲು ಪರಿಶೀಲನೆ' },
    line: {
      en: 'A worker’s government ID is checked before an interview is fixed. The shop is checked before it pays.',
      hi: 'इंटरव्यू तय होने से पहले कामगार की सरकारी ID जाँची जाती है। पैसे देने से पहले दुकान की जाँच होती है।',
      kn: 'ಇಂಟರ್ವ್ಯೂ ನಿಗದಿಯಾಗುವ ಮೊದಲು ಕೆಲಸಗಾರರ ಸರ್ಕಾರಿ ID ಪರಿಶೀಲಿಸುತ್ತೇವೆ. ಪಾವತಿಸುವ ಮೊದಲು ಅಂಗಡಿಯನ್ನು ಪರಿಶೀಲಿಸುತ್ತೇವೆ.',
    },
  },
  {
    art: 'pay',
    title: { en: 'Pay only for an interview', hi: 'पैसे सिर्फ़ इंटरव्यू के', kn: 'ಇಂಟರ್ವ್ಯೂಗೆ ಮಾತ್ರ ಪಾವತಿ' },
    line: {
      en: 'The business pays first: ₹499 + GST for one interview, or 15% of one month’s salary + GST with replacement. Then the job seeker pays ₹499, GST included.',
      hi: 'पहले बिज़नेस देता है: एक इंटरव्यू के लिए ₹499 + GST, या रिप्लेसमेंट के साथ एक महीने के वेतन का 15% + GST। फिर नौकरी चाहने वाला ₹499 देता है, GST सहित।',
      kn: 'ಮೊದಲು ಬಿಸಿನೆಸ್ ಪಾವತಿಸುತ್ತದೆ: ಒಂದು ಇಂಟರ್ವ್ಯೂಗೆ ₹499 + GST, ಅಥವಾ ಬದಲಿ ಜೊತೆಗೆ ಒಂದು ತಿಂಗಳ ಸಂಬಳದ 15% + GST. ನಂತರ ಕೆಲಸ ಹುಡುಕುವವರು GST ಸೇರಿ ₹499 ಪಾವತಿಸುತ್ತಾರೆ.',
    },
  },
  {
    art: 'promise',
    title: { en: 'Our promise', hi: 'हमारा वादा', kn: 'ನಮ್ಮ ಭರವಸೆ' },
    line: {
      en: 'A job seeker’s ₹499 covers up to 3 interviews. If you go to them and nobody selects you in a month, it comes back.',
      hi: 'नौकरी चाहने वाले के ₹499 में 3 इंटरव्यू तक शामिल हैं। अगर आप उनमें जाते हैं और एक महीने में कोई नहीं चुनता, तो पैसे वापस मिलते हैं।',
      kn: 'ಕೆಲಸ ಹುಡುಕುವವರ ₹499 ರಲ್ಲಿ 3 ಇಂಟರ್ವ್ಯೂಗಳವರೆಗೆ ಸೇರಿವೆ. ನೀವು ಅವುಗಳಿಗೆ ಹೋಗಿ ಒಂದು ತಿಂಗಳಲ್ಲಿ ಯಾರೂ ಆಯ್ಕೆ ಮಾಡದಿದ್ದರೆ, ಹಣ ವಾಪಸ್ ಬರುತ್ತದೆ.',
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
    never: 'Not sure about a payment? Call Laboura first.',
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
    never: 'पेमेंट पर शक है? पहले Laboura को कॉल करें।',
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
    never: 'ಪಾವತಿ ಬಗ್ಗೆ ಅನುಮಾನವೇ? ಮೊದಲು Laboura ಗೆ ಕಾಲ್ ಮಾಡಿ.',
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
