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
  ['Use the same date as on your ID card.', 'same date as on your ID card', 'वही तारीख', 'ದಿನಾಂಕವನ್ನೇ'],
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
  ['We look for people for your vacancies. Your interviews are under Hiring.', 'under Hiring', 'भर्ती में', 'ನೇಮಕಾತಿಯಲ್ಲಿವೆ'],
  ['The person\'s government ID is checked before your interview is fixed.', 'government ID is checked', 'सरकारी ID जांची जाती है', 'ಸರ್ಕಾರಿ ID ಪರಿಶೀಲಿಸಲಾಗುತ್ತದೆ'],
  ['Reply before the time ends. No reply in time can count as a warning.', 'Reply before the time ends', 'समय खत्म होने से पहले जवाब दें', 'ಸಮಯ ಮುಗಿಯುವ ಮೊದಲು ಉತ್ತರಿಸಿ'],
  ['If you cannot go, tell Laboura before the interview starts. Missing it without telling us counts as a warning.', 'tell Laboura before the interview starts', 'इंटरव्यू शुरू होने से पहले Laboura को बताएं', 'ಇಂಟರ್ವ್ಯೂ ಶುರುವಾಗುವ ಮೊದಲು Laboura ಗೆ ತಿಳಿಸಿ'],
  ['One photo at your shop. It takes a minute, and you need it before you fix your first interview.', 'One photo at your shop', 'आपकी दुकान पर एक फोटो', 'ನಿಮ್ಮ ಅಂಗಡಿಯಲ್ಲಿ ಒಂದು ಫೋಟೋ'],
  // Money
  ['Looking at jobs and tapping Interested is free. You pay only when an interview is waiting for you.', 'You pay only when an interview is waiting for you', 'पैसे तभी देने हैं जब कोई इंटरव्यू', 'ಇಂಟರ್ವ್ಯೂ ನಿಮಗಾಗಿ ಕಾಯುತ್ತಿರುವಾಗ ಮಾತ್ರ'],
  ['Looking at people and tapping Interested is free. You pay only after you and a person both say yes.', 'only after you and a person both say yes', 'जब आप और वह व्यक्ति दोनों हां कहें', 'ಇಬ್ಬರೂ ಹೌದು ಎಂದ ಮೇಲೆ ಮಾತ್ರ'],
  ['Never pay the other side for an interview or a job. Pay only Laboura.', 'Pay only Laboura', 'सिर्फ Laboura को पेमेंट करें', 'Laboura ಗೆ ಮಾತ್ರ ಪಾವತಿಸಿ'],
  ['Not sure about a payment? Call us before you pay.', 'Call us before you pay', 'पैसे देने से पहले हमें कॉल करें', 'ಹಣ ಕೊಡುವ ಮೊದಲು ನಮಗೆ ಕಾಲ್ ಮಾಡಿ'],
  ['Do not pay until you check with us. Call Laboura, and we will tell you if it is really from us.', 'Do not pay until you check with us', 'हमसे पूछे बिना पैसे न दें', 'ನಮ್ಮನ್ನು ಕೇಳದೆ ಹಣ ಕೊಡಬೇಡಿ'],
  ["Do not pay again. It shows as paid here once our team finds it in Laboura's bank.", 'Do not pay again', 'दोबारा पेमेंट न करें', 'ಮತ್ತೆ ಪಾವತಿಸಬೇಡಿ'],
  ['The reward is only for a person who joins a job. A business lead has no reward today.', 'only for a person who joins a job', 'जो नौकरी शुरू करता है', 'ಕೆಲಸಕ್ಕೆ ಸೇರುವ ವ್ಯಕ್ತಿಗೆ ಮಾತ್ರ'],
  ['We have your request. Someone from our team will call you.', 'will call you', 'आपको कॉल करेगा', 'ನಿಮಗೆ ಕಾಲ್ ಮಾಡುತ್ತಾರೆ'],
];

const BY_SENTENCE = new Map(EMPHASIS.map((row) => [row[0], row.slice(1)]));

/** The sentence as shown, cut at its strong words: [before, strong, after]. Null: nothing to make bold. */
export function strongParts(sentence: string, shown: string): [string, string, string] | null {
  const strong = BY_SENTENCE.get(sentence)?.find((words) => shown.includes(words));
  if (!strong) return null;
  const at = shown.indexOf(strong);
  return [shown.slice(0, at), strong, shown.slice(at + strong.length)];
}
