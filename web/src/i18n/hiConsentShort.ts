/*
 * Hindi for the short box on the job seeker consent page (consentShort.ts), the only Hindi in the web app (30 Dec 2026).
 * Everything else on that page stays English when Hindi is picked. HI: needs native review.
 */
import type { MessageKey } from './en';

/** The Hindi button of the language switch. */
export const HINDI_NAME = 'हिंदी';

export const hi: Partial<Record<MessageKey, string>> = {
  'pub.short.title': 'थोड़े शब्दों में',
  'pub.short.what': 'हम आपके लायक काम ढूँढते हैं और इंटरव्यू बुक करते हैं। किसे काम पर रखना है, यह दुकान या कंपनी तय करती है।',
  'pub.short.payFirst': 'अभी {first} दें। {second} तभी दें जब काम पक्का हो (आप और काम देने वाले, दोनों राज़ी हों)। कुल {fee}।',
  'pub.short.payFirstOnly': 'पूरी फ़ीस {fee} है। इस लिंक पर अभी {first} देने हैं।',
  'pub.short.payFull': 'अभी {fee} दें। यही पूरी फ़ीस है।',
  'pub.short.payNothing': 'इस पेज पर कोई पैसा नहीं देना है। फ़ीस {fee} है, जो बाद में देनी है: एक बार में पूरी, या पहले {first} और काम पक्का होने पर ही {second}।',
  'pub.short.payNothingOnce': 'इस पेज पर कोई पैसा नहीं देना है। फ़ीस {fee} है, जो बाद में एक ही बार देनी है।',
  'pub.short.back': '{days} दिन में हमारे ज़रिए काम नहीं मिला, तो आपका दिया हुआ पूरा पैसा वापस। दिन तब शुरू होते हैं जब पैसा हमें मिल जाए और आपकी ID की जाँच हो जाए।',
  'pub.short.noBack': 'पैसा वापस नहीं मिलेगा अगर आप सही काम को मना करें, ऑफ़र का जवाब {hours} घंटे में न दें, बुक हुए इंटरव्यू में न जाएँ, या खुद काम ढूँढ लें। और भी कारण हैं: नीचे पढ़ें।',
  'pub.short.data': 'हम आपकी जानकारी आपके लिए काम ढूँढने और उसके बारे में कॉल और मैसेज करने के लिए इस्तेमाल करते हैं। हम इसे कभी नहीं बेचते।',
  'pub.short.now': 'अब: नीचे आख़िर तक जाएँ। जिन बातों से आप सहमत हैं, उन पर टिक करें। “{button}” दबाएँ।',
  'pub.short.official': 'यह सिर्फ़ छोटी मदद है। आप नीचे लिखी पूरी अंग्रेज़ी शर्तों से सहमत होते हैं।',
  'pub.short.progress': 'आप {percent}% पहुँच गए। नीचे जाते रहें।',
};
