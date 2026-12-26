/**
 * The words of the short film "How Laboura works" on the welcome screen (owner, 25 Dec 2026: it explains how
 * Laboura works; six languages since 26 Dec 2026). To add a language, add its code to `FilmLang`, its name to
 * `filmLang`, and one line per scene below: nothing else changes.
 *
 * The film says only what the app does today: joining and "Interested" are free, the fee comes when an interview waits, the
 * interview the business fixes, one fee for up to 3 interviews with its refund, and the government ID check.
 *
 * The other languages were written with the English, not by a native speaker: someone who reads each should check it
 * before real customers see it.
 */
export type FilmLang = 'en' | 'hi' | 'kn' | 'te' | 'ta' | 'ml';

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
    title: { en: 'What Laboura does', hi: 'Laboura क्या करता है', kn: 'Laboura ಏನು ಮಾಡುತ್ತದೆ', te: "Laboura ఏమి చేస్తుంది", ta: "Laboura என்ன செய்கிறது", ml: "Laboura എന്ത് ചെയ്യുന്നു" },
    line: {
      en: 'Laboura connects people who want work with businesses that need staff.',
      hi: 'Laboura काम चाहने वाले लोगों को उन दुकानों और कंपनियों से जोड़ता है जिन्हें स्टाफ़ चाहिए।',
      kn: 'ಕೆಲಸ ಬೇಕಾದವರನ್ನು ಮತ್ತು ಸಿಬ್ಬಂದಿ ಬೇಕಾದ ಅಂಗಡಿ, ಕಂಪನಿಗಳನ್ನು Laboura ಜೋಡಿಸುತ್ತದೆ.',
      te: "పని కావాల్సిన వారిని, స్టాఫ్ కావాల్సిన బిజినెస్‌లతో Laboura కలుపుతుంది.",
      ta: "வேலை வேண்டியவர்களை ஆள் தேவைப்படும் பிசினஸ்களுடன் Laboura இணைக்கிறது.",
      ml: "ജോലി വേണ്ടവരെയും സ്റ്റാഫ് വേണ്ട ബിസിനസുകളെയും Laboura ബന്ധിപ്പിക്കുന്നു.",
    },
  },
  {
    art: 'look',
    title: { en: 'Free to join', hi: 'जुड़ना मुफ़्त है', kn: 'ಸೇರುವುದು ಉಚಿತ', te: "చేరడం ఫ్రీ", ta: "சேர்வது இலவசம்", ml: "ചേരുന്നത് സൗജന്യം" },
    line: {
      en: 'Joining is free. Looking at jobs or people near you is free too.',
      hi: 'जुड़ना मुफ़्त है। आस-पास की नौकरियाँ या लोग देखना भी मुफ़्त है।',
      kn: 'ಸೇರುವುದು ಉಚಿತ. ನಿಮ್ಮ ಹತ್ತಿರದ ಕೆಲಸಗಳು ಅಥವಾ ಜನರನ್ನು ನೋಡುವುದೂ ಉಚಿತ.',
      te: "చేరడం ఫ్రీ. మీ దగ్గర్లోని ఉద్యోగాలు లేదా వ్యక్తులను చూడటం కూడా ఫ్రీ.",
      ta: "சேர்வது இலவசம். உங்கள் பக்கத்தில் உள்ள வேலைகளையோ ஆட்களையோ பார்ப்பதும் இலவசம்.",
      ml: "ചേരുന്നത് സൗജന്യമാണ്. അടുത്തുള്ള ജോലികളോ ആളുകളെയോ നോക്കുന്നതും സൗജന്യമാണ്.",
    },
  },
  {
    art: 'interested',
    title: { en: 'Tap “Interested”', hi: '“Interested” दबाएँ', kn: '“Interested” ಒತ್ತಿ', te: "“ఆసక్తి ఉంది” నొక్కండి", ta: "“விருப்பம்” தட்டுங்கள்", ml: "“താൽപ്പര്യമുണ്ട്” ടാപ്പ് ചെയ്യുക" },
    line: {
      en: 'Tap “Interested”: it is free. When both sides say yes, the business picks the interview times.',
      hi: '“Interested” दबाएँ: यह मुफ़्त है। जब दोनों तरफ़ से हाँ हो, तो बिज़नेस इंटरव्यू के समय चुनता है।',
      kn: '“Interested” ಒತ್ತಿ: ಇದು ಉಚಿತ. ಎರಡೂ ಕಡೆಯವರು ಹೌದು ಎಂದಾಗ, ಬಿಸಿನೆಸ್ ಇಂಟರ್ವ್ಯೂ ಸಮಯ ಆರಿಸುತ್ತದೆ.',
      te: "“ఆసక్తి ఉంది” నొక్కండి: ఇది ఫ్రీ. రెండు వైపులా సరే అంటే, బిజినెస్ ఇంటర్వ్యూ టైమ్‌లు ఎంచుకుంటుంది.",
      ta: "“விருப்பம்” தட்டுங்கள்: இது இலவசம். இரு தரப்பும் ஆம் சொன்னால், பிசினஸ் இன்டர்வியூ நேரங்களைத் தேர்வு செய்யும்.",
      ml: "“താൽപ്പര്യമുണ്ട്” ടാപ്പ് ചെയ്യുക: ഇത് സൗജന്യമാണ്. ഇരുവരും സമ്മതിക്കുമ്പോൾ ബിസിനസ് ഇന്റർവ്യൂ സമയങ്ങൾ തിരഞ്ഞെടുക്കുന്നു.",
    },
  },
  {
    art: 'check',
    title: { en: 'Checked before an interview', hi: 'इंटरव्यू से पहले जाँच', kn: 'ಸಂದರ್ಶನಕ್ಕೆ ಮೊದಲು ಪರಿಶೀಲನೆ', te: "ఇంటర్వ్యూకు ముందు తనిఖీ", ta: "இன்டர்வியூவுக்கு முன் சரிபார்ப்பு", ml: "ഇന്റർവ്യൂവിന് മുമ്പ് പരിശോധന" },
    line: {
      en: 'A worker’s government ID is checked before an interview is fixed. The shop is checked before it pays.',
      hi: 'इंटरव्यू तय होने से पहले कामगार की सरकारी ID जाँची जाती है। पैसे देने से पहले दुकान की जाँच होती है।',
      kn: 'ಇಂಟರ್ವ್ಯೂ ನಿಗದಿಯಾಗುವ ಮೊದಲು ಕೆಲಸಗಾರರ ಸರ್ಕಾರಿ ID ಪರಿಶೀಲಿಸುತ್ತೇವೆ. ಪಾವತಿಸುವ ಮೊದಲು ಅಂಗಡಿಯನ್ನು ಪರಿಶೀಲಿಸುತ್ತೇವೆ.',
      te: "ఇంటర్వ్యూ ఫిక్స్ అయ్యే ముందు పనివారి ప్రభుత్వ ID తనిఖీ అవుతుంది. షాప్ డబ్బు కట్టే ముందు తనిఖీ అవుతుంది.",
      ta: "இன்டர்வியூ முடிவாகும் முன் வேலை தேடுபவரின் அரசு ID சரிபார்க்கப்படும். கடை, அது பணம் கட்டுவதற்கு முன் சரிபார்க்கப்படும்.",
      ml: "ഇന്റർവ്യൂ ഉറപ്പിക്കുന്നതിന് മുമ്പ് ജോലിക്കാരന്റെ സർക്കാർ ID പരിശോധിക്കുന്നു. ബിസിനസ് പണം അടയ്ക്കുന്നതിന് മുമ്പ് കടയും പരിശോധിക്കുന്നു.",
    },
  },
  {
    art: 'pay',
    title: { en: 'Pay only for an interview', hi: 'पैसे सिर्फ़ इंटरव्यू के', kn: 'ಇಂಟರ್ವ್ಯೂಗೆ ಮಾತ್ರ ಪಾವತಿ', te: "ఇంటర్వ్యూకు మాత్రమే కట్టండి", ta: "இன்டர்வியூவுக்கு மட்டும் பணம்", ml: "ഇന്റർവ്യൂവിന് മാത്രം പണം" },
    line: {
      en: 'The business pays first: ₹499 + GST for one interview, or 15% of one month’s salary + GST with replacement. Then the job seeker pays ₹499, GST included.',
      hi: 'पहले बिज़नेस देता है: एक इंटरव्यू के लिए ₹499 + GST, या रिप्लेसमेंट के साथ एक महीने के वेतन का 15% + GST। फिर नौकरी चाहने वाला ₹499 देता है, GST सहित।',
      kn: 'ಮೊದಲು ಬಿಸಿನೆಸ್ ಪಾವತಿಸುತ್ತದೆ: ಒಂದು ಇಂಟರ್ವ್ಯೂಗೆ ₹499 + GST, ಅಥವಾ ಬದಲಿ ಜೊತೆಗೆ ಒಂದು ತಿಂಗಳ ಸಂಬಳದ 15% + GST. ನಂತರ ಕೆಲಸ ಹುಡುಕುವವರು GST ಸೇರಿ ₹499 ಪಾವತಿಸುತ್ತಾರೆ.',
      te: "ముందు బిజినెస్ కడుతుంది: ఒక ఇంటర్వ్యూకు ₹499 + GST, లేదా రీప్లేస్‌మెంట్‌తో ఒక నెల జీతంలో 15% + GST. తర్వాత ఉద్యోగార్థి GST కలిపి ₹499 కడతారు.",
      ta: "பிசினஸ் முதலில் பணம் கட்டும்: ஒரு இன்டர்வியூவுக்கு ₹499 + GST, அல்லது மாற்று ஆள் வசதியுடன் ஒரு மாதச் சம்பளத்தில் 15% + GST. பிறகு வேலை தேடுபவர் ₹499 கட்டுவார், GST உட்பட.",
      ml: "ആദ്യം ബിസിനസ് പണം അടയ്ക്കും: ഒരു ഇന്റർവ്യൂവിന് ₹499 + GST, അല്ലെങ്കിൽ പകരക്കാരനോടെ ഒരു മാസത്തെ ശമ്പളത്തിന്റെ 15% + GST. പിന്നെ ജോലി അന്വേഷകൻ ₹499 അടയ്ക്കും, GST ഉൾപ്പെടെ.",
    },
  },
  {
    art: 'promise',
    title: { en: 'Our promise', hi: 'हमारा वादा', kn: 'ನಮ್ಮ ಭರವಸೆ', te: "మా మాట", ta: "எங்கள் வாக்கு", ml: "ഞങ്ങളുടെ വാക്ക്" },
    line: {
      en: 'A job seeker’s ₹499 covers up to 3 interviews. If you go to them and nobody selects you in a month, it comes back.',
      hi: 'नौकरी चाहने वाले के ₹499 में 3 इंटरव्यू तक शामिल हैं। अगर आप उनमें जाते हैं और एक महीने में कोई नहीं चुनता, तो पैसे वापस मिलते हैं।',
      kn: 'ಕೆಲಸ ಹುಡುಕುವವರ ₹499 ರಲ್ಲಿ 3 ಇಂಟರ್ವ್ಯೂಗಳವರೆಗೆ ಸೇರಿವೆ. ನೀವು ಅವುಗಳಿಗೆ ಹೋಗಿ ಒಂದು ತಿಂಗಳಲ್ಲಿ ಯಾರೂ ಆಯ್ಕೆ ಮಾಡದಿದ್ದರೆ, ಹಣ ವಾಪಸ್ ಬರುತ್ತದೆ.',
      te: "ఉద్యోగార్థి కట్టే ₹499 3 ఇంటర్వ్యూల వరకు వర్తిస్తుంది. మీరు వాటికి వెళ్ళినా ఒక నెలలో ఎవరూ సెలెక్ట్ చేయకపోతే, అది తిరిగి వస్తుంది.",
      ta: "வேலை தேடுபவரின் ₹499-ல் 3 இன்டர்வியூ வரை அடங்கும். நீங்கள் அவற்றுக்குப் போய், ஒரு மாதத்தில் யாரும் உங்களைத் தேர்வு செய்யவில்லை என்றால், அது திரும்ப வரும்.",
      ml: "ജോലി അന്വേഷകന്റെ ₹499-ൽ 3 ഇന്റർവ്യൂ വരെ ഉൾപ്പെടുന്നു. അവയ്ക്ക് പോയിട്ടും ഒരു മാസത്തിനുള്ളിൽ ആരും നിങ്ങളെ തിരഞ്ഞെടുത്തില്ലെങ്കിൽ, അത് തിരികെ കിട്ടും.",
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
  te: {
    name: "తెలుగు",
    heading: "Laboura ఎలా పని చేస్తుంది",
    never: "పేమెంట్ గురించి అనుమానమా? ముందు Laboura కు కాల్ చేయండి.",
    close: "మూసేయండి",
    again: "మళ్ళీ ప్లే చేయండి",
    back: "వెనక్కి",
    next: "తర్వాత",
    pause: "ఆపండి",
    play: "ప్లే చేయండి",
  },
  ta: {
    name: "தமிழ்",
    heading: "Laboura எப்படி வேலை செய்கிறது",
    never: "பேமெண்ட் பற்றிச் சந்தேகமா? முதலில் Laboura-வுக்கு கால் செய்யுங்கள்.",
    close: "மூடு",
    again: "மறுபடி ஓட்டு",
    back: "பின்னால்",
    next: "அடுத்து",
    pause: "நிறுத்து",
    play: "ஓட்டு",
  },
  ml: {
    name: "മലയാളം",
    heading: "Laboura എങ്ങനെ പ്രവർത്തിക്കുന്നു",
    never: "ഒരു പേയ്‌മെന്റിനെ കുറിച്ച് സംശയമുണ്ടോ? ആദ്യം Laboura-യെ വിളിക്കൂ.",
    close: "അടയ്ക്കുക",
    again: "വീണ്ടും പ്ലേ ചെയ്യുക",
    back: "തിരികെ",
    next: "അടുത്തത്",
    pause: "നിർത്തുക",
    play: "പ്ലേ",
  },
};

/** The film's language for the language picked on the first screen (its own name there); English for the others. */
export function filmLang(picked: string): FilmLang {
  if (picked === 'हिन्दी') return 'hi';
  if (picked === 'ಕನ್ನಡ') return 'kn';
  if (picked === 'తెలుగు') return 'te';
  if (picked === 'தமிழ்') return 'ta';
  if (picked === 'മലയാളം') return 'ml';
  return 'en';
}
