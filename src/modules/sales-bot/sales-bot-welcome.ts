import type { FixedLanguage } from './sales-bot-prompt';

/**
 * The welcome after the bank confirmed the payment (owner, 30 Dec 2026: "we have received your payment, this is your ID, our team
 * starts looking for a job, and what he is looking for"). Fixed words, never the model's: it speaks of money received. Five
 * versions, one meaning. A changed promise is changed in all five and in every language.
 */
export interface WelcomeFacts {
  firstName: string;
  code: string;
  work: string;
  salaryRupees?: number;
  salaryPeriod?: string;
  area?: string;
  yearsExperience?: number;
  /** The payment just confirmed: its amount and receipt link go into the message. */
  amountRupees?: number;
  receiptLink?: string;
}

type Words = (name: string, code: string, wish: string) => string;
const card: Record<FixedLanguage, (code: string, wish: string) => string> = {
  en: (code, wish) => `Your Laboura ID: ${code}\nLooking for: ${wish}`,
  kn: (code, wish) => `ನಿಮ್ಮ Laboura ID: ${code}\nಹುಡುಕ್ತಿರೋದು: ${wish}`,
  hi: (code, wish) => `आपकी Laboura ID: ${code}\nतलाश: ${wish}`,
};

/** One line to trust us, one meaning: our office is real and can be visited, and the refund rule they agreed to stands. */
export const TRUST: Record<FixedLanguage, readonly string[]> = {
  en: [
    'Want to meet us? Our office is at FFK Tower, Jayanagar, Monday to Saturday. The refund rule you agreed to stays as it is.',
    'Our team sits in Jayanagar (FFK Tower), you can walk in Monday to Saturday. And your refund rule stays exactly as you agreed.',
    'You are always welcome at our office, FFK Tower, Jayanagar, Monday to Saturday. The refund rule in your terms stands.',
    'Our door is open Monday to Saturday at FFK Tower, Jayanagar. The refund rule you agreed to has not changed.',
    'Any doubt, come and see us at FFK Tower, Jayanagar, Monday to Saturday. The refund rule in your terms holds.',
  ],
  kn: [
    'ನಮ್ಮನ್ನ ಭೇಟಿ ಮಾಡ್ಬೇಕಾ? ಆಫೀಸ್ ಜಯನಗರದ FFK Tower ನಲ್ಲಿದೆ, ಸೋಮವಾರದಿಂದ ಶನಿವಾರ. ನೀವು ಒಪ್ಪಿದ ರಿಫಂಡ್ ನಿಯಮ ಹಾಗೇ ಇದೆ.',
    'ನಾವು ಜಯನಗರದಲ್ಲೇ (FFK Tower) ಇದ್ದೀವಿ, ಸೋಮವಾರದಿಂದ ಶನಿವಾರ ಯಾವಾಗ ಬೇಕಾದ್ರೂ ಬನ್ನಿ. ರಿಫಂಡ್ ನಿಯಮ ನೀವು ಒಪ್ಪಿದ ಹಾಗೇ ಇರುತ್ತೆ.',
    'ನಮ್ಮ ಆಫೀಸ್‌ಗೆ ಯಾವಾಗ್ಲೂ ಸ್ವಾಗತ: FFK Tower, ಜಯನಗರ, ಸೋಮವಾರದಿಂದ ಶನಿವಾರ. ನಿಮ್ಮ ರಿಫಂಡ್ ನಿಯಮ ಬದಲಾಗಲ್ಲ.',
    'ಸೋಮವಾರದಿಂದ ಶನಿವಾರ ಜಯನಗರದ FFK Tower ನಲ್ಲಿ ನಮ್ಮ ಆಫೀಸ್ ತೆರೆದಿರುತ್ತೆ. ನೀವು ಒಪ್ಪಿದ ರಿಫಂಡ್ ನಿಯಮ ಅದೇ ಇದೆ.',
    'ಏನಾದ್ರೂ ಡೌಟ್ ಇದ್ರೆ ಜಯನಗರದ FFK Tower ಗೆ ಬಂದು ನೋಡಿ, ಸೋಮವಾರದಿಂದ ಶನಿವಾರ. ನಿಮ್ಮ ರಿಫಂಡ್ ನಿಯಮ ಹಾಗೇ ಇರುತ್ತೆ.',
  ],
  hi: [
    'हमसे मिलना है? ऑफिस जयनगर के FFK Tower में है, सोमवार से शनिवार। आपने जो रिफंड नियम माना, वह वैसा ही है।',
    'हम जयनगर (FFK Tower) में ही हैं, सोमवार से शनिवार कभी भी आइए। रिफंड का नियम वैसा ही रहेगा जैसा आपने माना।',
    'हमारे ऑफिस में आपका स्वागत है: FFK Tower, जयनगर, सोमवार से शनिवार। आपकी शर्तों का रिफंड नियम कायम है।',
    'सोमवार से शनिवार जयनगर के FFK Tower में हमारा ऑफिस खुला है। आपने जो रिफंड नियम माना, वह बदला नहीं है।',
    'कोई शंका हो तो जयनगर के FFK Tower आकर मिलिए, सोमवार से शनिवार। शर्तों का रिफंड नियम वही रहेगा।',
  ],
};

const RECEIPT: Record<FixedLanguage, (link: string, rupees?: number) => string> = {
  en: (link, r) => `Your receipt${r ? ` for ₹${r}` : ''}: ${link}`,
  kn: (link, r) => `ನಿಮ್ಮ ${r ? `₹${r} ` : ''}ರಸೀದಿ: ${link}`,
  hi: (link, r) => `आपकी ${r ? `₹${r} की ` : ''}रसीद: ${link}`,
};

export const WELCOME: Record<FixedLanguage, readonly Words[]> = {
  en: [
    (n, c, w) => `${n}, your payment has reached us. Thank you for trusting us.\n\n${card.en(c, w)}\n\nOur team starts searching for you now. When something fits, we tell you right here. If anything above is wrong, just tell us.`,
    (n, c, w) => `Good news, ${n}: the bank confirmed your payment and your profile is active.\n\n${card.en(c, w)}\n\nFrom today our team is looking for you. The day we find a good match you will hear from us, so please pick up when we call. Something to correct? Write it here.`,
    (n, c, w) => `Welcome to Laboura, ${n}! We got your payment.\n\n${card.en(c, w)}\n\nThe search is with our team now. As soon as there is a job that suits you, we message or call you. Tell us here if you want to change something.`,
    (n, c, w) => `Payment received, ${n}, thank you. You are active in our list now.\n\n${card.en(c, w)}\n\nWe search for exactly this. Once we find the right place we come back to you quickly, so keep your phone near you. Is anything not correct? Just write to us.`,
    (n, c, w) => `Thank you, ${n}, your payment is in and everything is set.\n\n${card.en(c, w)}\n\nOur team starts looking now, and you can ask me anything here. You will get an update on this chat when a job fits what you want. Need to change a detail? Message us any time.`,
  ],
  kn: [
    (n, c, w) => `${n} ಅವರೇ, ನಿಮ್ಮ ಪೇಮೆಂಟ್ ಬಂದಿದೆ. ನಮ್ಮ ಮೇಲೆ ನಂಬಿಕೆ ಇಟ್ಟಿದ್ದಕ್ಕೆ ಥ್ಯಾಂಕ್ಸ್.\n\n${card.kn(c, w)}\n\nನಮ್ಮ ಟೀಮ್ ಈಗಲೇ ಹುಡುಕೋಕೆ ಶುರು ಮಾಡುತ್ತೆ. ಸರಿಹೋಗೋ ಕೆಲಸ ಸಿಕ್ಕ ತಕ್ಷಣ ಇಲ್ಲೇ ತಿಳಿಸ್ತೀವಿ. ಮೇಲಿನದ್ರಲ್ಲಿ ಏನಾದ್ರೂ ತಪ್ಪಿದ್ರೆ ಹೇಳಿ.`,
    (n, c, w) => `ಒಳ್ಳೆ ಸುದ್ದಿ ${n} ಅವರೇ: ನಿಮ್ಮ ಪೇಮೆಂಟ್ ಬ್ಯಾಂಕ್‌ನಲ್ಲಿ ಕನ್ಫರ್ಮ್ ಆಗಿದೆ, ಪ್ರೊಫೈಲ್ ಆಕ್ಟಿವ್ ಆಗಿದೆ.\n\n${card.kn(c, w)}\n\nಇವತ್ತಿಂದ ನಮ್ಮ ಟೀಮ್ ನಿಮಗಾಗಿ ಹುಡುಕುತ್ತೆ. ಸರಿಯಾದ ಕೆಲಸ ಸಿಕ್ಕಾಗ ಕಾಲ್ ಮಾಡ್ತೀವಿ, ದಯವಿಟ್ಟು ಫೋನ್ ತೆಗೀರಿ. ಏನಾದ್ರೂ ಬದಲಾಯಿಸಬೇಕಾ? ಇಲ್ಲೇ ಬರೀರಿ.`,
    (n, c, w) => `Laboura ಗೆ ಸ್ವಾಗತ, ${n} ಅವರೇ! ನಿಮ್ಮ ಪೇಮೆಂಟ್ ಸಿಕ್ಕಿದೆ.\n\n${card.kn(c, w)}\n\nಹುಡುಕೋ ಕೆಲಸ ಈಗ ನಮ್ಮ ಟೀಮ್‌ದು. ನಿಮಗೆ ಸರಿಹೋಗೋ ಕೆಲಸ ಬಂದ ತಕ್ಷಣ ಮೆಸೇಜ್ ಅಥವಾ ಕಾಲ್ ಮಾಡ್ತೀವಿ. ಏನಾದ್ರೂ ಬದಲಾಯಿಸಬೇಕು ಅಂದ್ರೆ ಇಲ್ಲೇ ಹೇಳಿ.`,
    (n, c, w) => `ಪೇಮೆಂಟ್ ಬಂತು ${n} ಅವರೇ, ಥ್ಯಾಂಕ್ಸ್. ಈಗ ನೀವು ನಮ್ಮ ಲಿಸ್ಟ್‌ನಲ್ಲಿ ಆಕ್ಟಿವ್ ಇದ್ದೀರಾ.\n\n${card.kn(c, w)}\n\nಇದನ್ನೇ ನಾವು ಹುಡುಕ್ತೀವಿ. ಸರಿಯಾದ ಜಾಗ ಸಿಕ್ಕಿದ ಕೂಡಲೇ ತಿಳಿಸ್ತೀವಿ, ಫೋನ್ ಹತ್ತಿರ ಇಟ್ಕೊಳ್ಳಿ. ಏನಾದ್ರೂ ಸರಿ ಇಲ್ವಾ? ನಮಗೆ ಬರೀರಿ.`,
    (n, c, w) => `ಥ್ಯಾಂಕ್ಸ್ ${n} ಅವರೇ, ಪೇಮೆಂಟ್ ಸಿಕ್ತು, ಎಲ್ಲಾ ರೆಡಿ.\n\n${card.kn(c, w)}\n\nಇಲ್ಲಿಂದ ನಮ್ಮ ಟೀಮ್ ಹುಡುಕೋಕೆ ಶುರು ಮಾಡುತ್ತೆ. ನಿಮಗೆ ಬೇಕಾದ ತರಹದ ಕೆಲಸ ಸಿಕ್ಕಾಗ ಈ ಚಾಟ್‌ನಲ್ಲೇ ಹೇಳ್ತೀವಿ. ವಿವರ ಬದಲಾಯಿಸಬೇಕಾದ್ರೆ ಯಾವಾಗ ಬೇಕಾದ್ರೂ ಮೆಸೇಜ್ ಮಾಡಿ.`,
  ],
  hi: [
    (n, c, w) => `${n} जी, आपका पेमेंट हमें मिल गया। हम पर भरोसा करने के लिए धन्यवाद।\n\n${card.hi(c, w)}\n\nहमारी टीम अभी से आपके लिए ढूँढना शुरू कर रही है। सही काम मिलते ही यहीं बताएँगे। ऊपर कुछ गलत हो तो बता दीजिए।`,
    (n, c, w) => `अच्छी खबर, ${n} जी: बैंक ने आपका पेमेंट कन्फर्म कर दिया और आपकी प्रोफाइल एक्टिव है।\n\n${card.hi(c, w)}\n\nआज से हमारी टीम आपके लिए ढूँढ रही है। सही काम मिलने पर कॉल करेंगे, फ़ोन ज़रूर उठाइए। कुछ बदलना हो? यहीं लिखिए।`,
    (n, c, w) => `Laboura में स्वागत है, ${n} जी! आपका पेमेंट मिल गया।\n\n${card.hi(c, w)}\n\nढूँढने का काम अब हमारी टीम का है। आपके लायक काम आते ही मैसेज या कॉल करेंगे। कुछ बदलना हो तो यहीं बताइए।`,
    (n, c, w) => `पेमेंट मिल गया, ${n} जी, धन्यवाद। अब आप हमारी लिस्ट में एक्टिव हैं।\n\n${card.hi(c, w)}\n\nहम यही ढूँढेंगे। सही जगह मिलते ही आपको जल्दी बताएँगे, फ़ोन पास रखिए। कुछ सही नहीं है? हमें लिखिए।`,
    (n, c, w) => `धन्यवाद ${n} जी, पेमेंट आ गया, सब तैयार है।\n\n${card.hi(c, w)}\n\nयहाँ से हमारी टीम ढूँढना शुरू करती है। आपकी पसंद का काम मिलते ही इसी चैट पर बताएँगे। कोई जानकारी बदलनी हो तो कभी भी मैसेज कीजिए।`,
  ],
};

const PER: Record<FixedLanguage, Record<'monthly' | 'daily', string>> = {
  en: { monthly: 'a month', daily: 'a day' },
  kn: { monthly: 'ತಿಂಗಳಿಗೆ', daily: 'ದಿನಕ್ಕೆ' },
  hi: { monthly: 'महीना', daily: 'रोज़' },
};

/** What they look for, in one line, only with what is known. */
export function wishLine(f: WelcomeFacts, language: FixedLanguage): string {
  const per = f.salaryPeriod === 'daily' ? 'daily' : 'monthly';
  const money = f.salaryRupees ? `₹${f.salaryRupees.toLocaleString('en-IN')}` : '';
  const years = f.yearsExperience ?? 0;
  const parts: Record<FixedLanguage, string[]> = {
    en: [f.work, money && `from ${money} ${PER.en[per]}`, years ? `${years} year${years === 1 ? '' : 's'} of experience` : '', f.area ? `you stay in ${f.area}` : ''],
    kn: [f.work, money && `${PER.kn[per]} ${money} ಇಂದ`, years ? `${years} ವರ್ಷ ಅನುಭವ` : '', f.area ? `ಇರೋದು ${f.area}` : ''],
    hi: [f.work, money && `${money} ${PER.hi[per]} से`, years ? `${years} साल का अनुभव` : '', f.area ? `रहना ${f.area}` : ''],
  };
  return parts[language].filter(Boolean).join(', ');
}

export function welcomeText(f: WelcomeFacts, language: FixedLanguage, version: number): string {
  const at = (Math.max(1, version) - 1) % WELCOME[language].length;
  const parts = [WELCOME[language][at](f.firstName, f.code, wishLine(f, language)), TRUST[language][at]];
  if (f.receiptLink) parts.push(RECEIPT[language](f.receiptLink, f.amountRupees));
  return parts.join('\n\n');
}
