/**
 * What went wrong in the 616 chats of 29 and 30 December 2026, checked by the software so it cannot depend on the model (owner,
 * 31 Dec 2026: "she'll be stopping there. Why?"). Pure rules, no database: a clear yes gets the link, only a real "stop" ends a chat,
 * someone who paid or waits for the team is still answered, and salaries in lakhs are understood.
 */
import type { HandoverReason } from './sales-bot.rules';

const LAKH = String.raw`(?:lakhs?|lacs?|laks?|ಲಕ್ಷ|लाख|lpa)`;
const A_YEAR = /\b(lpa|ctc|p\.?\s?a\.?|per annum|annum|annual(?:ly)?|yearly|(?:per|a|\/)\s?year|varsha(?:kke)?)\b|ವರ್ಷ|साल|सालाना/i;
const A_MONTH = /\b(per month|a month|monthly|\/\s?month|p\.?m\.?|in ?hand|take ?home|tingalige)\b|ತಿಂಗಳ|महीन/i;
/** Nobody in our chats asks this much for one month: a bigger bare number of lakhs is for the year. */
const MOST_A_MONTH = 250_000;

/** "1.5 lac" and "18.5 LPA" as rupees a month; "10 to 12 LPA" gives the lower one. Undefined when no lakh is named. */
export function lakhsAMonth(all: string): number | undefined {
  // "Current is 9 LPA, looking for 12 LPA": the wish counts, never what they earn now.
  const wish = all.split(/\b(?:expect\w*|looking for|need|want|minimum|at ?least)\b/i).at(-1) ?? '';
  const words = new RegExp(LAKH, 'i').test(wish) && wish !== all ? wish : all;
  if (words === all && /\b(current|present)\b/i.test(all)) return undefined;
  const found = [...words.matchAll(new RegExp(String.raw`(\d{1,3}(?:\.\d{1,2})?)\s*(?:(?:-|–|to)\s*\d{1,3}(?:\.\d{1,2})?\s*)?${LAKH}(?![a-z])`, 'gi'))].map((m) => Number(m[1]) * 100_000).filter((n) => n > 0);
  if (!found.length) return undefined;
  const least = Math.min(...found);
  const yearly = A_YEAR.test(words) || (!A_MONTH.test(words) && least > MOST_A_MONTH);
  return Math.round(yearly ? least / 12 : least);
}

/** Every amount in lakhs, as it stands and as a month's part of a year. */
export function lakhAmounts(words: string): number[] {
  return [...words.matchAll(new RegExp(String.raw`(\d{1,3}(?:\.\d{1,2})?)\s*(?=(?:(?:-|–|to)\s*\d{1,3}(?:\.\d{1,2})?\s*)?${LAKH}(?![a-z]))`, 'gi'))]
    .flatMap((m) => [Number(m[1]) * 100_000, (Number(m[1]) * 100_000) / 12]);
}
/** The same amount, or a rounded one ("1,54,000" for 18.5 lakh a year). */
export const nearLakh = (n: number, words: string) => lakhAmounts(words).some((a) => Math.abs(n - a) <= a * 0.03);

// ------------------------------------------------------------------ a yes to the link

const LINK = /\blinks?\b|ಲಿಂಕ್|लिंक/i;
/** Our last message asked whether to send the link. */
export const asksToSendLink = (ours: string) => LINK.test(ours) && /[?？]/.test(ours) && !/did (the|it|your)|open(ed|ing)?\b|ಓಪನ್ ಆ|खुल/i.test(ours);

const YES = /^(y|yes+|ya+|yeah|yep|yup|s|ss|ok+|okay+|okey|oky|k|kk|sure|fine|send|done|go ahead|proceed|ha+|haa+n?|han|hu|hmm? ?ok|howdu|houdu|haudu|sari|seri|aytu|aagli|kalisi|kalsi|kodi|bhejo|bhej do|theek hai|thik hai|ಹೌದು|ಹೂಂ|ಸರಿ|ಓಕೆ|ಆಯ್ತು|ಆಗ್ಲಿ|ಕಳಿಸಿ|ಕಳುಹಿಸಿ|ಕೊಡಿ|हाँ|हां|जी|ठीक है|ओके|भेजो|भेज दो|भेजिए|👍|👌)$/i;
const NOT_NOW = /\b(no|not|don'?t|later|tomorrow|after|but|wait|why|how|what|which|when|beda|illa|naale|nale|amele|nahi|kal|baad)\b|[?？]|ಬೇಡ|ಇಲ್ಲ|ನಾಳೆ|ಆಮೇಲೆ|नहीं|कल|बाद/i;
const POLITE = /\b(sir|madam|mam|maam|medam|bro|please|pls|plz|it|me|the|link|now|ok|okay|i am ready|ready|send|yes|kalisi|kodi)\b|ಸರ್|ಮೇಡಂ|ಲಿಂಕ್|सर|मैडम|लिंक|[.!,🙏👍]/giu;

/** A short, clear yes ("Ok", "Yes sir send", "ಸರಿ ಕಳಿಸಿ"). */
export function saysYes(words: string): boolean {
  const lines = words.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length || lines.length > 3) return false;
  const all = lines.join(' ').trim();
  if (NOT_NOW.test(all) || /\d/.test(all) || all.split(/\s+/).length > 7) return false;
  if (YES.test(all.replace(/[.!,\s🙏]+$/gu, ''))) return true;
  const rest = all.replace(POLITE, ' ').replace(/\s+/g, ' ').trim();
  return (rest === '' && /\b(ok|okay|yes|send|link|ready|kalisi|kodi)\b|ಲಿಂಕ್|लिंक|👍/i.test(all)) || rest.split(' ').every((w) => YES.test(w));
}

/** They ask for the link themselves, whatever we said last ("Registration link?", "Where is link", "ಲಿಂಕ್ ಕೊಡಿ"). */
export function asksForLink(words: string): boolean {
  if (/\b(don'?t|not|no|beda|illa|open|work|what|which|why|fake|safe|interview|then|after)\b|ಬೇಡ|ಇಲ್ಲ|ಓಪನ್|नहीं/i.test(words)) return false;
  return /\b(send|give|share|resend|need|want|where'?s?|where is|provide)\b[^.?!\n]{0,25}\blink\b|\blink\b[^.?!\n]{0,12}\b(send|kalisi|kalsi|kodi|bhejo|bhej|please|pls|plz)\b|^(the |and |also |registration |payment |k |ok |okay )*link\W*$|ಲಿಂಕ್ (ಕಳಿಸಿ|ಕಳುಹಿಸಿ|ಕೊಡಿ|ಕೋಡಿ)|लिंक (भेज|दो|दीजिए)/im.test(words);
}

/**
 * They said yes to the link earlier in this talk and did not take it back: once the last detail is there, the link goes and nobody asks
 * for a second yes. A yes to a talk of "free" does not count (`takesBack`).
 */
export function agreedBefore(turns: readonly { from: 'person' | 'us'; text: string }[], takesBack: (ours: string) => boolean): boolean {
  let agreed = false;
  let ours = '';
  for (let i = 0; i < turns.length; i += 1) {
    if (turns[i].from === 'us') {
      // Two messages of one answer belong together: the question can stand in the first one.
      ours = i > 0 && turns[i - 1].from === 'us' ? `${ours}\n${turns[i].text}` : turns[i].text;
      if (takesBack(turns[i].text)) agreed = false;
      continue;
    }
    if (leavesItThere(turns[i].text) || asksToStop(turns[i].text)) agreed = false;
    else if ((asksToSendLink(ours) && saysYes(turns[i].text)) || asksForLink(turns[i].text)) agreed = true;
  }
  return agreed;
}

// ------------------------------------------------------------------ the end of a talk

/** They really ask us to stop writing. "Thanks", "bye", a thumbs up or "ok" never closes a chat (30 Dec 2026). */
export function asksToStop(words: string): boolean {
  return /\bstop\b|unsubscribe|\b(don'?t|do not|dont|never)\b.{0,15}\b(message|msg|text|contact|call|disturb|write)|\bnot? int(e)?rest|\bno interest|interest(ed)? illa|leave me|\b(remove|delete|block)\b|(message|msg|call) (madbedi|beda|mat)|\bbeda\b|ಬೇಡ|ಆಸಕ್ತಿ ಇಲ್ಲ|nahi chahiye|नहीं चाहिए|मैसेज मत|मत करो/i.test(words);
}

/** A goodbye or a clear no to our charge: she may answer it, but no reminder goes after it. */
export function leavesItThere(words: string): boolean {
  const t = words.trim().toLowerCase().replace(/[.!,\s🙏]+$/gu, '');
  return /^(no|nope|no thanks?|no thank you|no sir|no madam|no need|not now|bye|good ?bye|good night|beda sir|beda|ಬೇಡ|नहीं|nahi)$/.test(t)
    || /\b(can'?t|cannot|won'?t|will not|not able to|unable to|don'?t want to|do not want to|not going to|never) (pay|send money|give money|register)\b|\bnot (int(e)?rest|paying)|\bno interest|\b(got|found|have) (a |another |the )?job( already)?\b|(fake|fraud|scam)\b|ದುಡ್ಡು ಕೊಡಲ್ಲ|ಹಣ ಕೊಡಲ್ಲ|पैसे नहीं दूं?/i.test(t);
}

// ------------------------------------------------------------------ people the team has too

/** These go to the team, and she still answers. After the answer the chat stands with the team as before. */
export const TEAM_TOO: readonly (HandoverReason | null)[] = ['says_paid', 'asked_for_person', 'big_order'];

/** Only "ok", "thanks" or a smile: nothing to answer. */
export function onlyPolite(words: string): boolean {
  const t = words.trim().toLowerCase().replace(/[.!,\s]+$/g, '');
  return !/[\p{L}\p{N}]/u.test(t) || /^((ok|okay|okey|k|kk|hmm+|sari|ಸರಿ|ಓಕೆ|sure|fine|good|thanks|thank you|thank u|thanku|tq|tnx|ty|dhanyavada|ಧನ್ಯವಾದ(ಗಳು)?|ಥ್ಯಾಂಕ್ಸ್|ठीक है|धन्यवाद|bye|good night|gn|sir|madam|mam|bro|so much|very much)[\s.,!🙏👍]*)+$/u.test(t);
}

// ------------------------------------------------------------------ drafts that may not go out

/** She asks about a link, and none was ever sent (about 20 people on 30 Dec 2026). */
export function asksAboutLink(ours: string): boolean {
  return /\b(did|does|has|have|is|was)\b[^.?!\n]{0,30}\blink\b[^.?!\n]{0,30}\b(open|load|work|reach|come|arrive)|\blink\b[^.?!\n]{0,20}\b(opened|opening|open aytha|open aayta|open aaytha|bantha|bandidya)|ಲಿಂಕ್[^.?!\n]{0,15}(ಓಪನ್ ಆಯ್ತಾ|ಓಪನ್ ಆಗ್ತಿ|ಬಂತಾ|ಬಂದಿದ್ಯಾ)|लिंक[^.?!\n]{0,12}(खुला|खुल रहा|मिला)/i.test(ours);
}

/** Her note to herself, written to the person ("Ravi, they've been quiet for a while"). */
export const talksAboutThem = (ours: string) => /\bthey(?:'ve| have|'re| are)\b[^.?!\n]{0,25}\b(quiet|silent|not (?:replied|answered)|replied)\b/i.test(ours);

/** "Nothing is open", for work we have an open job in. */
export function saysNothingOpen(ours: string): boolean {
  return /\b(no|not any|isn'?t any|nothing)\b[^.?!\n]{0,45}\b(open(ing|ings)?|vacanc(y|ies))\b|\b(job|opening|vacancy)\b[^.?!\n]{0,30}\b(is|are)(?: not|n'?t) open\b|\bopen(ing)? illa\b|(ಓಪನ್|ಓಪನಿಂಗ್|ಖಾಲಿ)[^.?!\n]{0,8}ಇಲ್ಲ|(ओपन|ओपनिंग|खाली)[^.?!\n]{0,8}नहीं/i.test(ours);
}
