/**
 * The words of the app's permissions (switch app_staged_permissions), taken line by line from the approved design in six
 * languages. Each permission says what it is, what is used or seen, and why. What a person agreed to is kept word for word
 * (AppPermissionRecord), so a change here needs a new APP_NOTICE_VERSION. A permission that is not translated yet is shown,
 * and recorded, in English.
 */
export const APP_PERMISSION_LANGUAGES = ['en', 'kn', 'hi', 'te', 'ta', 'ml'] as const;
export type AppPermissionLanguage = (typeof APP_PERMISSION_LANGUAGES)[number];

export interface PermissionWords {
  title: string;
  /** What is used, or what the other side sees. */
  uses: string;
  why: string;
}
type Words = { en: PermissionWords } & Partial<Record<AppPermissionLanguage, PermissionWords>>;

export const JOB_SEEKER_PERMISSION_WORDS = {
  account: {
    en: {
      title: 'Use my details to run my account',
      uses: 'Name, birth date, gender, mobile number, work, experience, languages, area, pay and work time. Your photo, if you add one.',
      why: 'To match jobs, fix interviews and send you updates by call, SMS and WhatsApp.',
    },
    kn: {
      title: 'ನನ್ನ ಖಾತೆ ನಡೆಸಲು ನನ್ನ ವಿವರ ಬಳಸಿ',
      uses: 'ಹೆಸರು, ಹುಟ್ಟಿದ ದಿನಾಂಕ, ಲಿಂಗ, ಮೊಬೈಲ್ ನಂಬರ್, ಕೆಲಸ, ಅನುಭವ, ಭಾಷೆಗಳು, ಏರಿಯಾ, ಸಂಬಳ ಮತ್ತು ಕೆಲಸದ ಸಮಯ. ನೀವು ಹಾಕಿದರೆ ನಿಮ್ಮ ಫೋಟೋ.',
      why: 'ಕೆಲಸ ಹೊಂದಿಸಲು, ಸಂದರ್ಶನ ನಿಗದಿ ಮಾಡಲು, ಮತ್ತು ಕರೆ, SMS, WhatsApp ಮೂಲಕ ಮಾಹಿತಿ ಕಳುಹಿಸಲು.',
    },
    hi: {
      title: 'मेरा खाता चलाने के लिए मेरी जानकारी इस्तेमाल करें',
      uses: 'नाम, जन्म तारीख, लिंग, मोबाइल नंबर, काम, अनुभव, भाषाएँ, इलाका, वेतन और काम का समय। आपकी फ़ोटो, अगर आप डालें।',
      why: 'काम मिलाने, इंटरव्यू तय करने, और कॉल, SMS व WhatsApp से जानकारी भेजने के लिए।',
    },
    te: {
      title: 'నా ఖాతా నడపడానికి నా వివరాలు వాడండి',
      uses: 'పేరు, పుట్టిన తేదీ, లింగం, మొబైల్ నంబర్, పని, అనుభవం, భాషలు, ఏరియా, జీతం, పని సమయం. మీరు పెడితే మీ ఫోటో.',
      why: 'పనులు కుదర్చడానికి, ఇంటర్వ్యూలు ఖరారు చేయడానికి, కాల్, SMS, WhatsApp ద్వారా సమాచారం పంపడానికి.',
    },
    ta: {
      title: 'என் கணக்குக்கு என் விவரம் பயன்படுத்தலாம்',
      uses: 'பெயர், பிறந்த தேதி, பாலினம், மொபைல் எண், வேலை, அனுபவம், மொழிகள், பகுதி, சம்பளம், வேலை நேரம். நீங்கள் சேர்த்தால் உங்கள் படம்.',
      why: 'வேலையைப் பொருத்த, நேர்காணலை உறுதி செய்ய, அழைப்பு, SMS, WhatsApp மூலம் தகவல் அனுப்ப.',
    },
    ml: {
      title: 'എന്റെ അക്കൗണ്ടിനായി എന്റെ വിവരങ്ങൾ ഉപയോഗിക്കാം',
      uses: 'പേര്, ജനന തീയതി, ലിംഗം, മൊബൈൽ നമ്പർ, ജോലി, പരിചയം, ഭാഷകൾ, സ്ഥലം, ശമ്പളം, ജോലി സമയം. നിങ്ങൾ ചേർത്താൽ ഫോട്ടോയും.',
      why: 'ജോലി കണ്ടെത്താനും അഭിമുഖം ഉറപ്പിക്കാനും കോൾ, SMS, WhatsApp വഴി വിവരം അറിയിക്കാനും.',
    },
  },
  profile: {
    en: {
      title: 'Show my profile to businesses',
      uses: 'First name, age, work, experience, languages and distance, and your photo blurred. After they pay: full name and clear photo.',
      why: 'So they can call me for interview. Never my number.',
    },
    kn: {
      title: 'ನನ್ನ ಪ್ರೊಫೈಲ್ ಬಿಸಿನೆಸ್‌ಗಳಿಗೆ ತೋರಿಸಿ',
      uses: 'ಮೊದಲ ಹೆಸರು, ವಯಸ್ಸು, ಕೆಲಸ, ಅನುಭವ, ಭಾಷೆಗಳು ದೂರ ಮತ್ತು ಮಸುಕಾದ ಫೋಟೋ. ಅವರು ಹಣ ಕಟ್ಟಿದ ಮೇಲೆ: ಪೂರ್ಣ ಹೆಸರು ಮತ್ತು ಸ್ಪಷ್ಟ ಫೋಟೋ.',
      why: 'ಅವರು ಇಂಟರ್ವ್ಯೂಗೆ ಕರೆಯಲು. ನನ್ನ ನಂಬರ್ ತೋರಿಸುವುದಿಲ್ಲ.',
    },
    hi: {
      title: 'मेरी प्रोफ़ाइल बिज़नेस को दिखाएं',
      uses: 'पहला नाम, उम्र, काम, अनुभव, भाषाएँ दूरी और धुंधली फ़ोटो। उनके पैसे देने के बाद: पूरा नाम और साफ़ फ़ोटो।',
      why: 'ताकि वे इंटरव्यू के लिए बुला सकें. मेरा नंबर कभी नहीं.',
    },
    te: {
      title: 'నా ప్రొఫైల్ బిజినెస్‌లకు చూపండి',
      uses: 'మొదటి పేరు, వయసు, పని, అనుభవం, భాషలు, దూరం, మసకగా ఫోటో. వారు చెల్లించాక: పూర్తి పేరు, స్పష్టమైన ఫోటో.',
      why: 'వారు ఇంటర్వ్యూకి పిలవడానికి. నా నంబర్ ఎప్పుడూ కాదు.',
    },
    ta: {
      title: 'என் சுயவிவரத்தை நிறுவனங்களுக்குக் காட்டுங்கள்',
      uses: 'முதல் பெயர், வயது, வேலை, அனுபவம், மொழிகள், தூரம், மங்கலான படம். அவர்கள் பணம் செலுத்திய பின்: முழுப் பெயர், தெளிவான படம்.',
      why: 'அவர்கள் நேர்காணலுக்கு அழைக்க. என் எண் காட்டப்படாது.',
    },
    ml: {
      title: 'എന്റെ പ്രൊഫൈൽ ബിസിനസുകളെ കാണിക്കൂ',
      uses: 'ആദ്യ പേര്, വയസ്സ്, ജോലി, പരിചയം, ഭാഷകൾ, ദൂരം, മങ്ങിയ ഫോട്ടോ. അവർ പണം അടച്ച ശേഷം: മുഴുവൻ പേരും വ്യക്തമായ ഫോട്ടോയും.',
      why: 'അവർക്ക് ഇന്റർവ്യൂവിന് വിളിക്കാൻ. എന്റെ നമ്പർ കാണിക്കില്ല.',
    },
  },
  id_check: {
    en: {
      title: 'Check my selfie and ID',
      uses: 'Your selfie, and the name, birth date and last 4 digits from your ID.',
      why: 'So businesses know I am real. Only the last 4 digits are kept.',
    },
    kn: {
      title: 'ನನ್ನ ಸೆಲ್ಫಿ ಮತ್ತು ID ಪರಿಶೀಲಿಸಿ',
      uses: 'ನಿಮ್ಮ ಸೆಲ್ಫಿ, ಮತ್ತು ID ಯಲ್ಲಿರುವ ಹೆಸರು, ಹುಟ್ಟಿದ ದಿನಾಂಕ, ಕೊನೆಯ 4 ಅಂಕಿ.',
      why: 'ನಾನು ನಿಜವಾದ ವ್ಯಕ್ತಿ ಎಂದು ತಿಳಿಯಲು. ಕೊನೆಯ 4 ಅಂಕಿ ಮಾತ್ರ ಇಡುತ್ತೇವೆ.',
    },
    hi: {
      title: 'मेरी सेल्फ़ी और ID जाँचें',
      uses: 'आपकी सेल्फ़ी, और ID से नाम, जन्म तारीख और आखिरी 4 अंक।',
      why: 'ताकि बिज़नेस जानें कि मैं असली हूँ. सिर्फ़ आखिरी 4 अंक रखे जाते हैं.',
    },
    te: {
      title: 'నా సెల్ఫీ, ID చెక్ చేయండి',
      uses: 'మీ సెల్ఫీ, మీ ID లోని పేరు, పుట్టిన తేదీ, చివరి 4 అంకెలు.',
      why: 'నేను నిజమైన వ్యక్తినని తెలియడానికి. చివరి 4 అంకెలు మాత్రమే ఉంచుతాం.',
    },
    ta: {
      title: 'என் செல்ஃபி, ID-ஐ சரிபார்க்கலாம்',
      uses: 'உங்கள் செல்ஃபி, ID-ல் உள்ள பெயர், பிறந்த தேதி, கடைசி 4 இலக்கங்கள்.',
      why: 'கடைசி 4 இலக்கம் மட்டும் வைக்கப்படும்.',
    },
    ml: {
      title: 'എന്റെ സെൽഫിയും ID-യും പരിശോധിക്കാം',
      uses: 'നിങ്ങളുടെ സെൽഫി, ID-യിലെ പേര്, ജനന തീയതി, അവസാന 4 അക്കം.',
      why: 'ഞാൻ യഥാർത്ഥ വ്യക്തിയെന്ന് അറിയാൻ. അവസാന 4 അക്കം മാത്രം സൂക്ഷിക്കും.',
    },
  },
  calls: {
    en: {
      title: 'Record calls',
      uses: 'Recordings of your calls with Laboura and businesses.',
      why: 'To solve a problem or a complaint.',
    },
    kn: {
      title: 'ಕರೆ ರೆಕಾರ್ಡ್ ಮಾಡಿ',
      uses: 'Laboura ಮತ್ತು ಬಿಸಿನೆಸ್‌ಗಳ ಜೊತೆಗಿನ ನಿಮ್ಮ ಕರೆಗಳ ರೆಕಾರ್ಡಿಂಗ್.',
      why: 'ಸಮಸ್ಯೆ ಅಥವಾ ದೂರು ಪರಿಹರಿಸಲು.',
    },
    hi: {
      title: 'कॉल रिकॉर्ड करें',
      uses: 'Laboura और बिज़नेस के साथ आपकी कॉल की रिकॉर्डिंग।',
      why: 'समस्या या शिकायत सुलझाने के लिए।',
    },
    te: {
      title: 'కాల్స్ రికార్డ్ చేయండి',
      uses: 'Laboura, బిజినెస్‌లతో మీ కాల్స్ రికార్డింగ్.',
      why: 'సమస్య లేదా ఫిర్యాదు పరిష్కరించడానికి.',
    },
    ta: {
      title: 'அழைப்புகளைப் பதிவு செய்',
      uses: 'Laboura மற்றும் நிறுவனங்களுடனான உங்கள் அழைப்புகளின் பதிவு.',
      why: 'பிரச்சினை அல்லது புகாரைத் தீர்க்க.',
    },
    ml: {
      title: 'കോളുകൾ റെക്കോർഡ് ചെയ്യൂ',
      uses: 'Laboura-യുമായും ബിസിനസുകളുമായും ഉള്ള കോളുകളുടെ റെക്കോർഡിംഗ്.',
      why: 'പ്രശ്നമോ പരാതിയോ പരിഹരിക്കാൻ.',
    },
  },
  offers: {
    en: {
      title: 'Offers and news',
      uses: 'Your mobile number.',
      why: 'To tell you about new things.',
    },
    kn: {
      title: 'ಆಫರ್ ಮತ್ತು ಸುದ್ದಿ',
      uses: 'ನಿಮ್ಮ ಮೊಬೈಲ್ ನಂಬರ್.',
      why: 'ಹೊಸ ವಿಷಯ ತಿಳಿಸಲು.',
    },
    hi: {
      title: 'ऑफ़र और खबरें',
      uses: 'आपका मोबाइल नंबर।',
      why: 'नई बातें बताने के लिए।',
    },
    te: {
      title: 'ఆఫర్లు మరియు వార్తలు',
      uses: 'మీ మొబైల్ నంబర్.',
      why: 'కొత్త విషయాలు చెప్పడానికి.',
    },
    ta: {
      title: 'சலுகைகள் மற்றும் செய்திகள்',
      uses: 'உங்கள் மொபைல் எண்.',
      why: 'புதியவற்றைச் சொல்ல.',
    },
    ml: {
      title: 'ഓഫറുകളും വാർത്തകളും',
      uses: 'നിങ്ങളുടെ മൊബൈൽ നമ്പർ.',
      why: 'പുതിയ കാര്യങ്ങൾ അറിയിക്കാൻ.',
    },
  },
} satisfies Record<string, Words>;

export const BUSINESS_PERMISSION_WORDS = {
  account: {
    en: {
      title: 'Use my details to run my account',
      uses: 'Your name, role and mobile number. Business name, kind, address, map pin and photo.',
      why: 'To post vacancies, fix interviews, make bills and send updates by call, SMS and WhatsApp.',
    },
    kn: {
      title: 'ನನ್ನ ಖಾತೆ ನಡೆಸಲು ನನ್ನ ವಿವರ ಬಳಸಿ',
      uses: 'ನಿಮ್ಮ ಹೆಸರು, ಪಾತ್ರ ಮತ್ತು ಮೊಬೈಲ್ ನಂಬರ್. ವ್ಯಾಪಾರದ ಹೆಸರು, ವಿಧ, ವಿಳಾಸ, ಮ್ಯಾಪ್ ಪಿನ್ ಮತ್ತು ಫೋಟೋ.',
      why: 'ಕೆಲಸ ಹಾಕಲು, ಇಂಟರ್ವ್ಯೂ ನಿಗದಿ ಮಾಡಲು, ಬಿಲ್ ಮಾಡಲು ಮತ್ತು ಕರೆ, SMS, WhatsApp ಮೂಲಕ ಮಾಹಿತಿ ಕಳಿಸಲು.',
    },
    hi: {
      title: 'मेरा खाता चलाने के लिए मेरी जानकारी इस्तेमाल करें',
      uses: 'आपका नाम, भूमिका और मोबाइल नंबर. बिज़नेस का नाम, प्रकार, पता, मैप पिन और फ़ोटो.',
      why: 'वैकेंसी डालने, इंटरव्यू तय करने, बिल बनाने और कॉल, SMS, WhatsApp से जानकारी भेजने के लिए.',
    },
    te: {
      title: 'నా ఖాతా నడపడానికి నా వివరాలు వాడండి',
      uses: 'మీ పేరు, పాత్ర, మొబైల్ నంబర్. వ్యాపారం పేరు, రకం, చిరునామా, మ్యాప్ పిన్, ఫోటో.',
      why: 'ఖాళీలు పెట్టడానికి, ఇంటర్వ్యూ ఖరారు చేయడానికి, బిల్లులకు, కాల్, SMS, WhatsApp ద్వారా సమాచారం పంపడానికి.',
    },
    ta: {
      title: 'என் கணக்குக்கு என் விவரம் பயன்படுத்தலாம்',
      uses: 'உங்கள் பெயர், பொறுப்பு, மொபைல் எண். வணிகத்தின் பெயர், வகை, முகவரி, மேப் பின், புகைப்படம்.',
      why: 'காலியிடம் போட, நேர்காணல் முடிவு செய்ய, பில் போட, அழைப்பு, SMS, WhatsApp மூலம் தகவல் அனுப்ப.',
    },
    ml: {
      title: 'എന്റെ അക്കൗണ്ടിനായി എന്റെ വിവരങ്ങൾ ഉപയോഗിക്കാം',
      uses: 'നിങ്ങളുടെ പേര്, ചുമതല, മൊബൈൽ നമ്പർ. ബിസിനസിന്റെ പേര്, തരം, വിലാസം, മാപ്പ് പിൻ, ഫോട്ടോ.',
      why: 'ഒഴിവുകൾ ഇടാൻ, ഇന്റർവ്യൂ നിശ്ചയിക്കാൻ, ബില്ലിന്, കോൾ, SMS, WhatsApp വഴി വിവരം അയയ്ക്കാൻ.',
    },
  },
  profile: {
    en: {
      title: 'Show my business to job seekers',
      uses: 'Kind of business, area, pay and work. After the interview is booked: name, photo, address and who to ask for.',
      why: 'So job seekers know who is looking for staff. Never my number.',
    },
  },
  calls: {
    en: {
      title: 'Record calls',
      uses: 'Recordings of your calls with Laboura and job seekers.',
      why: 'To solve a problem or a complaint.',
    },
    kn: {
      title: 'ಕರೆ ರೆಕಾರ್ಡ್ ಮಾಡಿ',
      uses: 'Laboura ಮತ್ತು ಕೆಲಸ ಹುಡುಕುವವರ ಜೊತೆಗಿನ ನಿಮ್ಮ ಕರೆಗಳ ರೆಕಾರ್ಡಿಂಗ್.',
      why: 'ಸಮಸ್ಯೆ ಅಥವಾ ದೂರು ಪರಿಹರಿಸಲು.',
    },
    hi: {
      title: 'कॉल रिकॉर्ड करें',
      uses: 'Laboura और नौकरी ढूँढने वालों के साथ आपकी कॉल की रिकॉर्डिंग.',
      why: 'समस्या या शिकायत सुलझाने के लिए।',
    },
    te: {
      title: 'కాల్స్ రికార్డ్ చేయండి',
      uses: 'Laboura, ఉద్యోగం వెతికేవారితో మీ కాల్స్ రికార్డింగ్‌లు.',
      why: 'సమస్య లేదా ఫిర్యాదు పరిష్కరించడానికి.',
    },
    ta: {
      title: 'அழைப்புகளைப் பதிவு செய்',
      uses: 'Laboura மற்றும் வேலை தேடுபவர்களுடன் உங்கள் அழைப்புகளின் பதிவுகள்.',
      why: 'பிரச்சினை அல்லது புகாரைத் தீர்க்க.',
    },
    ml: {
      title: 'കോളുകൾ റെക്കോർഡ് ചെയ്യൂ',
      uses: 'Laboura-യും ജോലി തേടുന്നവരുമായുള്ള നിങ്ങളുടെ കോളുകളുടെ റെക്കോർഡിംഗ്.',
      why: 'പ്രശ്നമോ പരാതിയോ പരിഹരിക്കാൻ.',
    },
  },
  offers: {
    en: {
      title: 'Offers and news',
      uses: 'Your mobile number.',
      why: 'To tell you about new things.',
    },
    kn: {
      title: 'ಆಫರ್ ಮತ್ತು ಸುದ್ದಿ',
      uses: 'ನಿಮ್ಮ ಮೊಬೈಲ್ ನಂಬರ್.',
      why: 'ಹೊಸ ವಿಷಯ ತಿಳಿಸಲು.',
    },
    hi: {
      title: 'ऑफ़र और खबरें',
      uses: 'आपका मोबाइल नंबर।',
      why: 'नई बातें बताने के लिए।',
    },
    te: {
      title: 'ఆఫర్లు మరియు వార్తలు',
      uses: 'మీ మొబైల్ నంబర్.',
      why: 'కొత్త విషయాలు చెప్పడానికి.',
    },
    ta: {
      title: 'சலுகைகள் மற்றும் செய்திகள்',
      uses: 'உங்கள் மொபைல் எண்.',
      why: 'புதியவற்றைச் சொல்ல.',
    },
    ml: {
      title: 'ഓഫറുകളും വാർത്തകളും',
      uses: 'നിങ്ങളുടെ മൊബൈൽ നമ്പർ.',
      why: 'പുതിയ കാര്യങ്ങൾ അറിയിക്കാൻ.',
    },
  },
} satisfies Record<string, Words>;
