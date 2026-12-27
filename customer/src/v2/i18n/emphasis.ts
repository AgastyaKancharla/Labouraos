/**
 * The few words of a sentence that matter most, drawn bold (owner, 26 Dec 2026: "add weight to the important things").
 * The sentence is written plain everywhere; <Txt> looks here. One row: the English sentence, then its strong words in
 * English, Hindi and Kannada, each exactly as they stand in that language's line.
 */
type Row = readonly [sentence: string, en: string, hi: string, kn: string];

export const EMPHASIS: readonly Row[] = [
  // Sign-up: why each question is asked
  ['Our jobs are for people 18 and above. Businesses never see your date of birth.', 'never see your date of birth', 'आपकी जन्म तारीख कभी नहीं देखते', 'ಹುಟ್ಟಿದ ದಿನಾಂಕವನ್ನು ಎಂದೂ ನೋಡುವುದಿಲ್ಲ'],
  ['Pick what you do best, up to 3. We look for jobs in that work.', 'up to 3', '3 तक', '3 ರವರೆಗೆ'],
  ['So we can find work near you. We never ask for your house address.', 'never ask for your house address', 'घर का पता कभी नहीं मांगते', 'ಮನೆ ವಿಳಾಸವನ್ನು ಎಂದೂ ಕೇಳುವುದಿಲ್ಲ'],
  ['Ask for what you need. We look for jobs that pay it.', 'jobs that pay it', 'उतना देने वाली नौकरियां', 'ಅಷ್ಟು ಕೊಡುವ ಕೆಲಸ'],
  ['Businesses see only your first name until an interview is fixed. They never see your number.', 'never see your number', 'आपका नंबर उन्हें कभी नहीं दिखता', 'ನಿಮ್ಮ ನಂಬರ್ ಅವರಿಗೆ ಎಂದಿಗೂ ಕಾಣುವುದಿಲ್ಲ'],
  ['We use your details only with your yes. You can ask us to delete them any time.', 'only with your yes', 'सिर्फ आपकी हां से', 'ನಿಮ್ಮ ಒಪ್ಪಿಗೆಯಿಂದ ಮಾತ್ರ'],
  ['So our team knows who to talk to. Workers never see your number.', 'never see your number', 'आपका नंबर कभी नहीं देखते', 'ನಿಮ್ಮ ನಂಬರ್ ಎಂದೂ ನೋಡುವುದಿಲ್ಲ'],
  ['Workers see only the area until an interview is fixed.', 'only the area', 'सिर्फ इलाका', 'ಏರಿಯಾ ಮಾತ್ರ'],
  ['Tell us once. We look for people who fit.', 'We look for people who fit', 'हम सही लोग ढूंढते हैं', 'ಹೊಂದುವ ಜನರನ್ನು ಹುಡುಕುತ್ತೇವೆ'],
  ['You decide what we may use.', 'You decide', 'आप तय करते हैं', 'ನೀವೇ ನಿರ್ಧರಿಸುತ್ತೀರಿ'],
  ['You help someone find work. We thank you with money.', 'We thank you with money', 'पैसे देकर धन्यवाद', 'ಹಣ ಕೊಟ್ಟು ಧನ್ಯವಾದ'],
  ['It keeps your account safe. Do not tell it to anyone, not even us.', 'Do not tell it to anyone', 'किसी को न बताएं', 'ಯಾರಿಗೂ ಹೇಳಬೇಡಿ'],
  ['We send a 6-digit code on WhatsApp, only this first time. After that, your PIN is enough.', 'only this first time', 'सिर्फ इस पहली बार', 'ಈ ಮೊದಲ ಬಾರಿ ಮಾತ್ರ'],
  ['Two quick steps. Businesses trust a checked profile.', 'Businesses trust a checked profile', 'जांची हुई प्रोफाइल पर भरोसा', 'ಪರಿಶೀಲಿಸಿದ ಪ್ರೊಫೈಲ್'],
  ['Three quick steps, with your permission first. Businesses trust a checked profile.', 'Businesses trust a checked profile', 'जांची हुई प्रोफाइल पर भरोसा', 'ಪರಿಶೀಲಿಸಿದ ಪ್ರೊಫೈಲ್'],
  ['Use the same date of birth as on your government ID.', 'same date of birth as on your government ID', 'वही जन्म तारीख', 'ಹುಟ್ಟಿದ ದಿನಾಂಕವನ್ನೇ'],
  // Photo and ID
  ['Your details stay yours. We use them only after you say yes.', 'only after you say yes', 'आपके हां कहने के बाद ही', 'ಹೌದು ಎಂದ ಮೇಲೆ ಮಾತ್ರ'],
  ['It shows you are a real person, 18 or older. Businesses trust a checked profile.', 'Businesses trust a checked profile', 'जांची हुई प्रोफाइल पर भरोसा', 'ಪರಿಶೀಲಿಸಿದ ಪ್ರೊಫೈಲ್'],
  ['We keep only the last 4 digits of your Aadhaar number, never a picture of the card.', 'only the last 4 digits', 'सिर्फ आखिरी 4 अंक', 'ಕೊನೆಯ 4 ಅಂಕಿಗಳನ್ನು ಮಾತ್ರ'],
  ['Finish it now and be ready for your first interview', 'ready for your first interview', 'पहले इंटरव्यू के लिए तैयार', 'ಮೊದಲ ಇಂಟರ್ವ್ಯೂಗೆ ಸಿದ್ಧರಾಗಿರಿ'],
  ['Your Aadhaar is genuine. Its name is written differently from the name you gave, so our team is checking it.', 'Your Aadhaar is genuine', 'आपका आधार असली है', 'ನಿಮ್ಮ ಆಧಾರ್ ಅಸಲಿ'],
  ['Our team is checking the ID you sent. We tell you here when it is done.', 'We tell you here', 'यहां बताएंगे', 'ಇಲ್ಲಿ ತಿಳಿಸುತ್ತೇವೆ'],
  // Jobs, people and interviews
  ['When a business wants to meet you, we tell you.', 'we tell you', 'हम आपको बताएंगे', 'ನಾವು ತಿಳಿಸುತ್ತೇವೆ'],
  ['When a business wants to meet you, it shows under Interviews.', 'under Interviews', 'इंटरव्यू में', 'ಇಂಟರ್ವ್ಯೂ ಪುಟದಲ್ಲಿ'],
  ['When a business wants to meet you, we show it here first.', 'here first', 'सबसे पहले यहां', 'ಮೊದಲು ಇಲ್ಲಿ'],
  ['Like a job? Tap Interested. When the business says yes too, you fix the interview here.', 'Tap Interested', 'Interested दबाएं', 'Interested ಒತ್ತಿ'],
  ['Tap Interested if you like this job. It is free.', 'It is free', 'यह मुफ्त है', 'ಇದು ಉಚಿತ'],
  ['Tap Interested if you want to meet this person. It is free.', 'It is free', 'यह मुफ्त है', 'ಇದು ಉಚಿತ'],
  ['The person\'s government ID is checked before your interview is fixed.', 'government ID is checked', 'सरकारी ID जांची जाती है', 'ಸರ್ಕಾರಿ ID ಪರಿಶೀಲಿಸಲಾಗುತ್ತದೆ'],
  ['Reply before the time ends. No reply in time can count as a warning.', 'Reply before the time ends', 'समय खत्म होने से पहले जवाब दें', 'ಸಮಯ ಮುಗಿಯುವ ಮೊದಲು ಉತ್ತರಿಸಿ'],
  ['If you cannot go, tell Laboura before the interview starts. Missing it without telling us counts as a warning.', 'tell Laboura before the interview starts', 'इंटरव्यू शुरू होने से पहले Laboura को बताएं', 'ಇಂಟರ್ವ್ಯೂ ಶುರುವಾಗುವ ಮೊದಲು Laboura ಗೆ ತಿಳಿಸಿ'],
  ['One photo at your shop. It takes a minute, and you need it before you fix your first interview.', 'One photo at your shop', 'आपकी दुकान पर एक फोटो', 'ನಿಮ್ಮ ಅಂಗಡಿಯಲ್ಲಿ ಒಂದು ಫೋಟೋ'],
  ['No one can see it. Make it live to find people.', 'No one can see it', 'कोई नहीं देख सकता', 'ಯಾರೂ ನೋಡಲು ಆಗುವುದಿಲ್ಲ'],
  ['Not live yet. No one can see it. Type your PIN to make it live.', 'No one can see it', 'कोई नहीं देख सकता', 'ಯಾರೂ ನೋಡಲು ಆಗುವುದಿಲ್ಲ'],
  ['No one can see it. Type your PIN to make it live.', 'No one can see it', 'कोई नहीं देख सकता', 'ಯಾರೂ ನೋಡಲು ಆಗುವುದಿಲ್ಲ'],
  ['Your vacancy is not live yet. No one can see it. Make it live with your PIN to find people.', 'No one can see it', 'कोई नहीं देख सकता', 'ಯಾರೂ ನೋಡಲು ಆಗುವುದಿಲ್ಲ'],
  // Money
  ['Looking at jobs and tapping Interested is free. You pay only when an interview is waiting for you.', 'You pay only when an interview is waiting for you', 'पैसे तभी देने हैं जब कोई इंटरव्यू', 'ಇಂಟರ್ವ್ಯೂ ನಿಮಗಾಗಿ ಕಾಯುತ್ತಿರುವಾಗ ಮಾತ್ರ'],
  ['Looking at people and tapping Interested is free. You pay only after you and a person both say yes.', 'only after you and a person both say yes', 'जब आप और वह व्यक्ति दोनों हां कहें', 'ಇಬ್ಬರೂ ಹೌದು ಎಂದ ಮೇಲೆ ಮಾತ್ರ'],
  ['Never pay the other side for an interview or a job. Pay only Laboura.', 'Pay only Laboura', 'सिर्फ Laboura को पेमेंट करें', 'Laboura ಗೆ ಮಾತ್ರ ಪಾವತಿಸಿ'],
  ['Not sure about a payment? Call us before you pay.', 'Call us before you pay', 'पैसे देने से पहले हमें कॉल करें', 'ಹಣ ಕೊಡುವ ಮೊದಲು ನಮಗೆ ಕಾಲ್ ಮಾಡಿ'],
  ['Do not pay until you check with us. Call Laboura, and we will tell you if it is really from us.', 'Do not pay until you check with us', 'हमसे पूछे बिना पैसे न दें', 'ನಮ್ಮನ್ನು ಕೇಳದೆ ಹಣ ಕೊಡಬೇಡಿ'],
  ["Do not pay again. It shows as paid here once our team finds it in Laboura's bank.", 'Do not pay again', 'दोबारा पेमेंट न करें', 'ಮತ್ತೆ ಪಾವತಿಸಬೇಡಿ'],
  ['The reward is only for a person who joins a job. A business lead has no reward today.', 'only for a person who joins a job', 'जो नौकरी शुरू करता है', 'ಕೆಲಸಕ್ಕೆ ಸೇರುವ ವ್ಯಕ್ತಿಗೆ ಮಾತ್ರ'],
  ['We have your request. Someone from our team will call you.', 'will call you', 'आपको कॉल करेगा', 'ನಿಮಗೆ ಕಾಲ್ ಮಾಡುತ್ತಾರೆ'],
  ['18 and above only. Businesses never see your date of birth.', 'never see your date of birth', 'कभी नहीं देखते', 'ಎಂದೂ ನೋಡುವುದಿಲ್ಲ'],
  ['Pick up to 3 that you do best.', 'up to 3', '3 तक', '3 ರವರೆಗೆ'],
  ['To show you jobs near home. We never ask your house address.', 'never ask your house address', 'कभी नहीं मांगते', 'ಎಂದೂ ಕೇಳುವುದಿಲ್ಲ'],
  ['Only your first name shows till an interview. Never your number.', 'Never your number', 'आपका नंबर कभी नहीं', 'ನಿಮ್ಮ ನಂಬರ್ ಎಂದಿಗೂ ಇಲ್ಲ'],
  ['For our team. Workers never see your number.', 'never see your number', 'कभी नहीं देखते', 'ಎಂದೂ ನೋಡುವುದಿಲ್ಲ'],
];

/** Strong words in the languages that have a file of their own (`more/`), by the English sentence. */
export const MORE_STRONG: Readonly<Record<string, readonly string[]>> = {
  "No one can see it. Make it live to find people.": ["ఎవరూ చూడలేరు", "யாரும் பார்க்க முடியாது", "ആർക്കും കാണാനാവില്ല"],
  "Not live yet. No one can see it. Type your PIN to make it live.": ["ఎవరూ చూడలేరు", "யாரும் பார்க்க முடியாது", "ആർക്കും കാണാനാവില്ല"],
  "No one can see it. Type your PIN to make it live.": ["ఎవరూ చూడలేరు", "யாரும் பார்க்க முடியாது", "ആർക്കും കാണാനാവില്ല"],
  "Your vacancy is not live yet. No one can see it. Make it live with your PIN to find people.": ["ఎవరూ చూడలేరు", "யாரும் பார்க்க முடியாது", "ആർക്കും കാണാനാവില്ല"],
  "If you cannot go, tell Laboura before the interview starts. Missing it without telling us counts as a warning.": ["ఇంటర్వ్యూ మొదలయ్యే ముందే Laboura కి చెప్పండి", "இன்டர்வியூ தொடங்கும் முன் Laboura-விடம் சொல்லுங்கள்", "ഇന്റർവ്യൂ തുടങ്ങുന്നതിന് മുമ്പ് Laboura-യെ അറിയിക്കൂ"],
  "The reward is only for a person who joins a job. A business lead has no reward today.": ["ఉద్యోగంలో చేరే వ్యక్తికి మాత్రమే", "வேலையில் சேரும் நபருக்கு மட்டுமே", "ജോലിയിൽ ചേരുന്ന ആൾക്ക് വേണ്ടി മാത്രം"],
  "Do not pay again. It shows as paid here once our team finds it in Laboura's bank.": ["మళ్ళీ డబ్బు కట్టకండి", "மீண்டும் பணம் செலுத்தாதீர்கள்", "വീണ്ടും പണം അടയ്ക്കരുത്"],
  "Not sure about a payment? Call us before you pay.": ["డబ్బు కట్టే ముందు మాకు కాల్ చేయండి", "பணம் செலுத்தும் முன் எங்களுக்கு கால் செய்யுங்கள்", "പണം അടയ്ക്കുന്നതിന് മുമ്പ് ഞങ്ങളെ വിളിക്കൂ"],
  "Never pay the other side for an interview or a job. Pay only Laboura.": ["Laboura కి మాత్రమే కట్టండి", "Laboura-வுக்கு மட்டுமே செலுத்துங்கள்", "Laboura-യ്ക്ക് മാത്രം പണം അടയ്ക്കൂ"],
  "It keeps your account safe. Do not tell it to anyone, not even us.": ["ఎవరికీ చెప్పకండి", "யாரிடமும் சொல்லாதீர்கள்", "ഇത് ആരോടും പറയരുത്"],
  "We send a 6-digit code on WhatsApp, only this first time. After that, your PIN is enough.": ["ఈ మొదటిసారి మాత్రమే", "இந்த முதல் முறை மட்டும்", "ഈ ആദ്യ തവണ മാത്രം"],
  "We have your request. Someone from our team will call you.": ["మీకు కాల్ చేస్తారు", "உங்களை அழைப்பார்", "നിങ്ങളെ വിളിക്കും"],
  "Your Aadhaar is genuine. Its name is written differently from the name you gave, so our team is checking it.": ["మీ ఆధార్ అసలైనదే", "உங்கள் ஆதார் உண்மையானது", "നിങ്ങളുടെ Aadhaar യഥാർത്ഥമാണ്"],
  "Our team is checking the ID you sent. We tell you here when it is done.": ["ఇక్కడే చెబుతాం", "இங்கே சொல்வோம்", "ഞങ്ങൾ ഇവിടെ അറിയിക്കും"],
  "Our jobs are for people 18 and above. Businesses never see your date of birth.": ["మీ పుట్టిన తేదీ ఎప్పుడూ కనిపించదు", "உங்கள் பிறந்த தேதியைப் பார்க்கவே முடியாது", "നിങ്ങളുടെ ജനനത്തീയതി ഒരിക്കലും കാണില്ല"],
  "Pick what you do best, up to 3. We look for jobs in that work.": ["3 వరకు", "3 வரை", "3 എണ്ണം വരെ"],
  "So we can find work near you. We never ask for your house address.": ["మీ ఇంటి అడ్రస్ ఎప్పుడూ అడగం", "உங்கள் வீட்டு முகவரியை ஒருபோதும் கேட்க மாட்டோம்", "നിങ്ങളുടെ വീട്ടുവിലാസം ഒരിക്കലും ചോദിക്കില്ല"],
  "Ask for what you need. We look for jobs that pay it.": ["అంత జీతం ఇచ్చే ఉద్యోగాలు", "அந்தச் சம்பளம் தரும் வேலைகளை", "അത്രയും ശമ്പളം തരുന്ന ജോലികൾ"],
  "We use your details only with your yes. You can ask us to delete them any time.": ["మీరు సరే అంటేనే", "உங்கள் சம்மதத்துடன் மட்டுமே", "നിങ്ങൾ സമ്മതിച്ചാൽ മാത്രം"],
  "Use the same date of birth as on your government ID.": ["పుట్టిన తేదీనే", "அதே பிறந்த தேதியை", "അതേ ജനനത്തീയതി"],
  "Two quick steps. Businesses trust a checked profile.": ["చెక్ చేసిన ప్రొఫైల్‌ను బిజినెస్‌లు నమ్ముతాయి", "சரிபார்த்த புரொஃபைலை பிசினஸ்கள் நம்புகின்றன", "പരിശോധിച്ച പ്രൊഫൈൽ ബിസിനസുകൾ വിശ്വസിക്കുന്നു"],
  "Three quick steps, with your permission first. Businesses trust a checked profile.": ["చెక్ చేసిన ప్రొఫైల్‌ను బిజినెస్‌లు నమ్ముతాయి", "சரிபார்த்த புரொஃபைலை பிசினஸ்கள் நம்புகின்றன", "പരിശോധിച്ച പ്രൊഫൈൽ ബിസിനസുകൾ വിശ്വസിക്കുന്നു"],
  "So our team knows who to talk to. Workers never see your number.": ["మీ నంబర్ ఎప్పుడూ కనిపించదు", "உங்கள் நம்பரைப் பார்க்கவே முடியாது", "നിങ്ങളുടെ നമ്പർ ഒരിക്കലും കാണില്ല"],
  "Workers see only the area until an interview is fixed.": ["ఏరియా మాత్రమే", "ஏரியா மட்டுமே", "ഏരിയ മാത്രമേ"],
  "Tell us once. We look for people who fit.": ["సరిపోయే వాళ్ళను మేము వెతుకుతాం", "பொருத்தமான ஆட்களை நாங்கள் தேடுவோம்", "ചേരുന്ന ആളുകളെ ഞങ്ങൾ നോക്കും"],
  "You decide what we may use.": ["మీరే నిర్ణయిస్తారు", "நீங்களே முடிவு செய்யுங்கள்", "നിങ്ങൾ തീരുമാനിക്കും"],
  "You help someone find work. We thank you with money.": ["మేము డబ్బుతో ధన్యవాదాలు చెబుతాం", "நாங்கள் பணம் கொடுத்து நன்றி சொல்கிறோம்", "ഞങ്ങൾ പണം തന്ന് നന്ദി പറയും"],
  "When a business wants to meet you, we tell you.": ["మీకు చెబుతాం", "நாங்கள் சொல்வோம்", "ഞങ്ങൾ അറിയിക്കും"],
  "Finish it now and be ready for your first interview": ["మీ మొదటి ఇంటర్వ్యూకు సిద్ధంగా", "உங்கள் முதல் இன்டர்வியூவுக்குத் தயாராகுங்கள்", "ആദ്യ ഇന്റർവ്യൂവിന് തയ്യാറാകൂ"],
  "When a business wants to meet you, it shows under Interviews.": ["ఇంటర్వ్యూలు కింద", "'இன்டர்வியூக்கள்' பகுதியில்", "'ഇന്റർവ്യൂകൾ' എന്നതിൽ"],
  "Like a job? Tap Interested. When the business says yes too, you fix the interview here.": ["ఆసక్తి ఉంది నొక్కండి", "'விருப்பம்' தட்டுங்கள்", "താൽപ്പര്യമുണ്ട് ടാപ്പ് ചെയ്യുക"],
  "Tap Interested if you like this job. It is free.": ["ఇది ఫ్రీ", "இது இலவசம்", "ഇത് സൗജന്യമാണ്"],
  "Tap Interested if you want to meet this person. It is free.": ["ఇది ఫ్రీ", "இது இலவசம்", "ഇത് സൗജന്യമാണ്"],
  "One photo at your shop. It takes a minute, and you need it before you fix your first interview.": ["మీ షాప్ దగ్గర ఒక ఫోటో", "உங்கள் கடையில் ஒரு போட்டோ", "നിങ്ങളുടെ കടയിൽ നിന്ന് ഒരു ഫോട്ടോ"],
  "Reply before the time ends. No reply in time can count as a warning.": ["టైమ్ ముగిసేలోపు జవాబు ఇవ్వండి", "நேரம் முடிவதற்குள் பதில் சொல்லுங்கள்", "സമയം തീരുന്നതിന് മുമ്പ് മറുപടി തരൂ"],
  "When a business wants to meet you, we show it here first.": ["ముందు ఇక్కడే", "முதலில் இங்கே", "ആദ്യം ഇവിടെ"],
  "The person's government ID is checked before your interview is fixed.": ["ప్రభుత్వ ID తనిఖీ అవుతుంది", "அரசு ID சரிபார்க்கப்படும்", "സർക്കാർ ID പരിശോധിക്കും"],
  "Do not pay until you check with us. Call Laboura, and we will tell you if it is really from us.": ["మమ్మల్ని అడిగి నిర్ధారించుకునే వరకు డబ్బు కట్టవద్దు", "எங்களிடம் கேட்டுச் சரிபார்க்கும் வரை பணம் கட்டாதீர்கள்", "ഞങ്ങളോട് ചോദിച്ച് ഉറപ്പാക്കുന്നത് വരെ പണം കൊടുക്കരുത്"],
  "Businesses see only your first name until an interview is fixed. They never see your number.": ["మీ నంబర్ ఎప్పుడూ కనిపించదు", "உங்கள் நம்பரைப் பார்க்கவே முடியாது", "നിങ്ങളുടെ നമ്പർ ഒരിക്കലും കാണില്ല"],
  "Your details stay yours. We use them only after you say yes.": ["మీరు సరే అన్న తర్వాతే", "நீங்கள் ஆம் சொன்ன பிறகே", "നിങ്ങൾ സമ്മതിച്ച ശേഷം മാത്രമേ"],
  "It shows you are a real person, 18 or older. Businesses trust a checked profile.": ["చెక్ చేసిన ప్రొఫైల్‌ను బిజినెస్‌లు నమ్ముతాయి", "சரிபார்த்த புரொஃபைலை பிசினஸ்கள் நம்புகின்றன", "പരിശോധിച്ച പ്രൊഫൈൽ ബിസിനസുകൾ വിശ്വസിക്കുന്നു"],
  "We keep only the last 4 digits of your Aadhaar number, never a picture of the card.": ["చివరి 4 అంకెలు మాత్రమే", "கடைசி 4 இலக்கங்களை மட்டும்", "അവസാന 4 അക്കങ്ങൾ മാത്രമേ"],
  "Looking at jobs and tapping Interested is free. You pay only when an interview is waiting for you.": ["ఇంటర్వ్యూ మీ కోసం ఆగి ఉన్నప్పుడే మీరు కడతారు", "ஒரு இன்டர்வியூ உங்களுக்காகக் காத்திருக்கும்போது மட்டுமே பணம் கட்டுவீர்கள்", "ഒരു ഇന്റർവ്യൂ നിങ്ങളെ കാത്തിരിക്കുമ്പോൾ മാത്രം പണം അടച്ചാൽ മതി"],
  "Looking at people and tapping Interested is free. You pay only after you and a person both say yes.": ["మీరు, ఒక వ్యక్తి ఇద్దరూ సరే అన్న తర్వాతే", "நீங்களும் ஒருவரும் ஆம் சொன்ன பிறகே", "നിങ്ങളും ഒരാളും സമ്മതിച്ച ശേഷം മാത്രം"],
  "18 and above only. Businesses never see your date of birth.": ["ఎప్పుడూ కనిపించదు", "பார்க்கவே முடியாது", "ഒരിക്കലും കാണില്ല"],
  "Pick up to 3 that you do best.": ["3 వరకు", "3 வரை", "3 എണ്ണം വരെ"],
  "To show you jobs near home. We never ask your house address.": ["ఎప్పుడూ అడగం", "ஒருபோதும் கேட்க மாட்டோம்", "ഒരിക്കലും ചോദിക്കില്ല"],
  "Only your first name shows till an interview. Never your number.": ["మీ నంబర్ ఎప్పుడూ కనిపించదు", "உங்கள் நம்பர் ஒருபோதும் தெரியாது", "നിങ്ങളുടെ നമ്പർ ഒരിക്കലുമില്ല"],
  "For our team. Workers never see your number.": ["ఎప్పుడూ కనిపించదు", "பார்க்கவே முடியாது", "ഒരിക്കലും കാണില്ല"],
};

const BY_SENTENCE = new Map(EMPHASIS.map((row) => [row[0], [...row.slice(1), ...(MORE_STRONG[row[0]] ?? [])]]));

/** The sentence as shown, cut at its strong words: [before, strong, after]. Null: nothing to make bold. */
export function strongParts(sentence: string, shown: string): [string, string, string] | null {
  const strong = BY_SENTENCE.get(sentence)?.find((words) => shown.includes(words));
  if (!strong) return null;
  const at = shown.indexOf(strong);
  return [shown.slice(0, at), strong, shown.slice(at + strong.length)];
}
