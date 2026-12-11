import type { MessageKey } from './en';

/** 3 Dec 2026 words (refund and payout details, my signed documents). Machine-written (5 Dec): a native speaker checks them. */
export const dec3Hi: Partial<Record<MessageKey, string>> = {
  "payout.title": "हम आपका पैसा कहाँ भेजें?",
  "payout.menu": "रिफंड और पेमेंट की जानकारी",
  "payout.menuBody": "वह UPI ID या बैंक खाता जोड़ें या बदलें जहाँ Laboura आपके रिफंड और इनाम भेजता है।",
  "payout.open": "जानकारी जोड़ें या बदलें",
  "payout.intro": "Laboura आपके रिफंड और इनाम यहाँ भेजता है। यह आपके अपने नाम पर होना चाहिए: कोई भी पैसा भेजने से पहले इसे आपके नाम से मिलाया जाता है।",
  "payout.loading": "खुल रहा है…",
  "payout.failed": "हम इसे खोल नहीं पाए। अपना इंटरनेट देखें और फिर से कोशिश करें।",
  "payout.retry": "फिर से कोशिश करें",
  "payout.partner": "पार्टनर अपनी पेमेंट जानकारी अपने स्टेप्स में जोड़ते हैं।",
  "payout.ownerOnly": "रिफंड की जानकारी सिर्फ़ बिज़नेस के मालिक जोड़ सकते हैं।",
  "payout.pickFirst": "पहले अपना UPI ID या बैंक खाता डालें।",
  "payout.confirmTitle": "कोड से पक्का करें",
  "payout.codeIntro": "हम {phone} पर एक कोड भेजते हैं। उसे डालने से आपकी जानकारी सेव हो जाती है।",
  "payout.codeSent": "कोड {phone} पर भेजा गया।",
  "payout.send": "सेव करने के लिए कोड भेजें",
  "payout.submit": "जानकारी सेव करें",
  "payout.savedTitle": "जानकारी सेव हो गई",
  "payout.savedBody": "हम पैसा {value} पर भेजेंगे। आपकी सुरक्षा के लिए, नई या बदली हुई जानकारी थोड़े इंतज़ार के बाद काम करना शुरू करती है।",
  "payout.mismatch": "इस खाते का नाम हमारे पास के नाम से मेल नहीं खाता। Laboura की फ़ाइनेंस टीम इसे जांचेगी, और आपका एजेंट आपको कॉल करेगा।",
  "payout.home": "होम पर वापस",
  "privacy.signedTitle": "मेरे साइन किए हुए दस्तावेज़",
  "privacy.signedBody": "वही टेक्स्ट जिसे आपने अपने फ़ोन पर भेजे गए कोड से माना था। पढ़ने, प्रिंट करने या PDF के रूप में सेव करने के लिए इसे खोलें।",
  "privacy.signedOpenOn": "{title} · साइन किया {date}",
};
