/**
 * 3 Dec 2026 (pending list item 14): the welcome bot's words. Short and plain; button titles
 * stay within WhatsApp's 20 characters. The first message is in every language at once.
 */
export const BOT_LANGUAGES = [
  { code: 'kn', title: 'ಕನ್ನಡ (Kannada)' },
  { code: 'hi', title: 'हिंदी (Hindi)' },
  { code: 'ta', title: 'தமிழ் (Tamil)' },
  { code: 'te', title: 'తెలుగు (Telugu)' },
  { code: 'ml', title: 'മലയാളം (Malayalam)' },
  { code: 'en', title: 'English' },
] as const;
export type BotLanguage = (typeof BOT_LANGUAGES)[number]['code'];
export type BotIntent = 'job' | 'staff' | 'refer';

export const BOT_LANGUAGE_PROMPT =
  'Welcome to Laboura! Please choose your language.\nಭಾಷೆ ಆಯ್ಕೆಮಾಡಿ · भाषा चुनें · மொழியைத் தேர்ந்தெடுக்கவும் · భాష ఎంచుకోండి · ഭാഷ തിരഞ്ഞെടുക്കുക';
export const BOT_LANGUAGE_BUTTON = 'Language / ಭಾಷೆ';

interface BotWords {
  intro: string;
  job: string;
  staff: string;
  refer: string;
  questions: Record<BotIntent, string[]>;
  done: string;
  app: string;
  pickOne: string;
}

export const BOT_WORDS: Record<BotLanguage, BotWords> = {
  en: {
    intro: 'Thank you for writing to Laboura. How can we help you?',
    job: 'I need a job', staff: 'I need staff', refer: 'I want to refer',
    questions: {
      job: ['What is your name?', 'What work do you do? For example: cook, helper, driver, cleaner.', 'Which area of Bengaluru do you live in?', 'How many years of experience do you have?'],
      staff: ['What is the name of your shop or business?', 'What staff do you need, and how many?', 'Which area of Bengaluru is your business in?', 'What is your name?'],
      refer: ['What is your name?', 'Which area of Bengaluru are you in?', 'What do you do? For example: shop owner, auto driver, security guard.'],
    },
    done: 'Thank you! A Laboura agent will call you soon (9 AM to 9 PM). You can also reply here.',
    app: 'You can also download the Laboura app: {link}',
    pickOne: 'Please tap one of the choices above.',
  },
  kn: {
    intro: 'Labouraಗೆ ಬರೆದಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ನಿಮಗೆ ಏನು ಸಹಾಯ ಬೇಕು?',
    job: 'ನನಗೆ ಕೆಲಸ ಬೇಕು', staff: 'ನನಗೆ ಕೆಲಸಗಾರರು ಬೇಕು', refer: 'ನಾನು ರೆಫರ್ ಮಾಡುವೆ',
    questions: {
      job: ['ನಿಮ್ಮ ಹೆಸರೇನು?', 'ನೀವು ಯಾವ ಕೆಲಸ ಮಾಡುತ್ತೀರಿ? ಉದಾ: ಅಡುಗೆ, ಸಹಾಯಕ, ಡ್ರೈವರ್, ಕ್ಲೀನಿಂಗ್.', 'ನೀವು ಬೆಂಗಳೂರಿನ ಯಾವ ಏರಿಯಾದಲ್ಲಿ ಇದ್ದೀರಿ?', 'ನಿಮಗೆ ಎಷ್ಟು ವರ್ಷಗಳ ಅನುಭವ ಇದೆ?'],
      staff: ['ನಿಮ್ಮ ಅಂಗಡಿ ಅಥವಾ ಬಿಸಿನೆಸ್ ಹೆಸರೇನು?', 'ನಿಮಗೆ ಯಾವ ಕೆಲಸಗಾರರು, ಎಷ್ಟು ಜನ ಬೇಕು?', 'ನಿಮ್ಮ ಬಿಸಿನೆಸ್ ಬೆಂಗಳೂರಿನ ಯಾವ ಏರಿಯಾದಲ್ಲಿದೆ?', 'ನಿಮ್ಮ ಹೆಸರೇನು?'],
      refer: ['ನಿಮ್ಮ ಹೆಸರೇನು?', 'ನೀವು ಬೆಂಗಳೂರಿನ ಯಾವ ಏರಿಯಾದಲ್ಲಿ ಇದ್ದೀರಿ?', 'ನೀವು ಏನು ಕೆಲಸ ಮಾಡುತ್ತೀರಿ? ಉದಾ: ಅಂಗಡಿ ಮಾಲೀಕ, ಆಟೋ ಡ್ರೈವರ್, ಸೆಕ್ಯೂರಿಟಿ.'],
    },
    done: 'ಧನ್ಯವಾದಗಳು! Laboura ಏಜೆಂಟ್ ಶೀಘ್ರದಲ್ಲೇ ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತಾರೆ (ಬೆಳಗ್ಗೆ 9 ರಿಂದ ರಾತ್ರಿ 9). ಇಲ್ಲಿಯೂ ಉತ್ತರಿಸಬಹುದು.',
    app: 'Laboura ಆ್ಯಪ್ ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ: {link}',
    pickOne: 'ದಯವಿಟ್ಟು ಮೇಲಿನ ಆಯ್ಕೆಗಳಲ್ಲಿ ಒಂದನ್ನು ಒತ್ತಿ.',
  },
  hi: {
    intro: 'Laboura को लिखने के लिए धन्यवाद। हम आपकी क्या मदद करें?',
    job: 'मुझे नौकरी चाहिए', staff: 'मुझे स्टाफ चाहिए', refer: 'मैं रेफर करूँगा',
    questions: {
      job: ['आपका नाम क्या है?', 'आप कौन सा काम करते हैं? जैसे: कुक, हेल्पर, ड्राइवर, सफाई।', 'आप बेंगलुरु के किस इलाके में रहते हैं?', 'आपको कितने साल का अनुभव है?'],
      staff: ['आपकी दुकान या बिज़नेस का नाम क्या है?', 'आपको कौन सा स्टाफ और कितने लोग चाहिए?', 'आपका बिज़नेस बेंगलुरु के किस इलाके में है?', 'आपका नाम क्या है?'],
      refer: ['आपका नाम क्या है?', 'आप बेंगलुरु के किस इलाके में हैं?', 'आप क्या काम करते हैं? जैसे: दुकानदार, ऑटो ड्राइवर, सिक्योरिटी गार्ड।'],
    },
    done: 'धन्यवाद! Laboura का एजेंट जल्द ही आपको कॉल करेगा (सुबह 9 से रात 9)। आप यहाँ भी जवाब दे सकते हैं।',
    app: 'Laboura ऐप डाउनलोड करें: {link}',
    pickOne: 'कृपया ऊपर दिए गए विकल्पों में से एक दबाएँ।',
  },
  ta: {
    intro: 'Labouraக்கு எழுதியதற்கு நன்றி. உங்களுக்கு என்ன உதவி வேண்டும்?',
    job: 'எனக்கு வேலை வேண்டும்', staff: 'பணியாளர் வேண்டும்', refer: 'பரிந்துரைக்கிறேன்',
    questions: {
      job: ['உங்கள் பெயர் என்ன?', 'நீங்கள் என்ன வேலை செய்கிறீர்கள்? உதா: சமையல், உதவியாளர், ஓட்டுநர், சுத்தம்.', 'பெங்களூரில் எந்தப் பகுதியில் இருக்கிறீர்கள்?', 'உங்களுக்கு எத்தனை ஆண்டு அனுபவம் உள்ளது?'],
      staff: ['உங்கள் கடை அல்லது தொழிலின் பெயர் என்ன?', 'என்ன பணியாளர்கள், எத்தனை பேர் வேண்டும்?', 'உங்கள் தொழில் பெங்களூரில் எந்தப் பகுதியில் உள்ளது?', 'உங்கள் பெயர் என்ன?'],
      refer: ['உங்கள் பெயர் என்ன?', 'பெங்களூரில் எந்தப் பகுதியில் இருக்கிறீர்கள்?', 'நீங்கள் என்ன செய்கிறீர்கள்? உதா: கடை உரிமையாளர், ஆட்டோ ஓட்டுநர், காவலர்.'],
    },
    done: 'நன்றி! Laboura முகவர் விரைவில் உங்களை அழைப்பார் (காலை 9 முதல் இரவு 9 வரை). இங்கேயும் பதில் சொல்லலாம்.',
    app: 'Laboura செயலியைப் பதிவிறக்கவும்: {link}',
    pickOne: 'மேலே உள்ள தேர்வுகளில் ஒன்றை அழுத்தவும்.',
  },
  te: {
    intro: 'Labouraకు రాసినందుకు ధన్యవాదాలు. మీకు ఏ సహాయం కావాలి?',
    job: 'నాకు ఉద్యోగం కావాలి', staff: 'నాకు సిబ్బంది కావాలి', refer: 'నేను రెఫర్ చేస్తాను',
    questions: {
      job: ['మీ పేరు ఏమిటి?', 'మీరు ఏ పని చేస్తారు? ఉదా: వంట, హెల్పర్, డ్రైవర్, క్లీనింగ్.', 'మీరు బెంగళూరులో ఏ ప్రాంతంలో ఉంటారు?', 'మీకు ఎన్ని సంవత్సరాల అనుభవం ఉంది?'],
      staff: ['మీ షాప్ లేదా బిజినెస్ పేరు ఏమిటి?', 'మీకు ఏ సిబ్బంది, ఎంత మంది కావాలి?', 'మీ బిజినెస్ బెంగళూరులో ఏ ప్రాంతంలో ఉంది?', 'మీ పేరు ఏమిటి?'],
      refer: ['మీ పేరు ఏమిటి?', 'మీరు బెంగళూరులో ఏ ప్రాంతంలో ఉన్నారు?', 'మీరు ఏ పని చేస్తారు? ఉదా: షాప్ యజమాని, ఆటో డ్రైవర్, సెక్యూరిటీ గార్డ్.'],
    },
    done: 'ధన్యవాదాలు! Laboura ఏజెంట్ త్వరలో మీకు కాల్ చేస్తారు (ఉదయం 9 నుండి రాత్రి 9). ఇక్కడ కూడా జవాబు ఇవ్వవచ్చు.',
    app: 'Laboura యాప్ డౌన్‌లోడ్ చేసుకోండి: {link}',
    pickOne: 'దయచేసి పై ఎంపికల్లో ఒకదాన్ని నొక్కండి.',
  },
  ml: {
    intro: 'Labouraയിലേക്ക് എഴുതിയതിന് നന്ദി. എന്ത് സഹായമാണ് വേണ്ടത്?',
    job: 'എനിക്ക് ജോലി വേണം', staff: 'ജീവനക്കാരെ വേണം', refer: 'ഞാൻ റെഫർ ചെയ്യാം',
    questions: {
      job: ['നിങ്ങളുടെ പേര് എന്താണ്?', 'നിങ്ങൾ എന്ത് ജോലി ചെയ്യുന്നു? ഉദാ: പാചകം, സഹായി, ഡ്രൈവർ, ക്ലീനിംഗ്.', 'ബെംഗളൂരുവിൽ ഏത് ഭാഗത്താണ് താമസിക്കുന്നത്?', 'നിങ്ങൾക്ക് എത്ര വർഷത്തെ പരിചയമുണ്ട്?'],
      staff: ['നിങ്ങളുടെ കടയുടെയോ ബിസിനസിന്റെയോ പേര് എന്താണ്?', 'ഏത് ജീവനക്കാരെ, എത്ര പേരെ വേണം?', 'നിങ്ങളുടെ ബിസിനസ് ബെംഗളൂരുവിൽ ഏത് ഭാഗത്താണ്?', 'നിങ്ങളുടെ പേര് എന്താണ്?'],
      refer: ['നിങ്ങളുടെ പേര് എന്താണ്?', 'ബെംഗളൂരുവിൽ ഏത് ഭാഗത്താണ് നിങ്ങൾ?', 'നിങ്ങൾ എന്ത് ചെയ്യുന്നു? ഉദാ: കടയുടമ, ഓട്ടോ ഡ്രൈവർ, സെക്യൂരിറ്റി.'],
    },
    done: 'നന്ദി! Laboura ഏജന്റ് ഉടൻ നിങ്ങളെ വിളിക്കും (രാവിലെ 9 മുതൽ രാത്രി 9 വരെ). ഇവിടെയും മറുപടി നൽകാം.',
    app: 'Laboura ആപ്പ് ഡൗൺലോഡ് ചെയ്യുക: {link}',
    pickOne: 'മുകളിലെ ഓപ്ഷനുകളിൽ ഒന്ന് അമർത്തുക.',
  },
};

/** For the agent: what each answer is, in English. */
export const BOT_ANSWER_LABELS: Record<BotIntent, string[]> = {
  job: ['Name', 'Work', 'Area', 'Experience'],
  staff: ['Business', 'Staff needed', 'Area', 'Contact name'],
  refer: ['Name', 'Area', 'What they do'],
};
