/*
 * Plain-Kannada key points of the three legal documents (owner, 18 Dec 2026: "Terms & conditions in Kannada").
 *
 * There is NO Kannada legal text (src/modules/legal/content has English only, rev 193), and none is made up here.
 * These lines only explain the English "In short" points in simple spoken Kannada, for reading on a link page. The
 * page always says the English text is the official one, and what is accepted, signed and recorded stays the
 * English text and its hash. Each line follows one English "In short" line of the version named in
 * KN_SUMMARY_VERSIONS; the numbers are read from the English lines the server sent, so a changed price shows
 * here too. A line whose number cannot be found is left out rather than guessed. When a document gets a new
 * version, check these lines against its "In short" and add the version.
 */
import type { LegalDocumentKey } from '../screens/public/shared/legal';

/** The versions whose "In short" these lines were written from. */
export const KN_SUMMARY_VERSIONS: Record<LegalDocumentKey, readonly string[]> = {
  job_seeker_terms: ['1.4'],
  business_agreement: ['1.3', '1.4'],
  referral_terms: ['1.0'],
};

type Values = Record<string, string | undefined>;

const MONEY = '(₹[\\d,]+(?:\\.\\d+)?)';
const NUM = '(\\d+(?:\\.\\d+)?)';

function pick(text: string, pattern: string): string | undefined {
  return new RegExp(pattern, 'i').exec(text)?.[1];
}

/** Fills {name} from values; null when a value is missing (the line is then left out). */
function fill(template: string, values: Values): string | null {
  let missing = false;
  const out = template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = values[name];
    if (value === undefined) missing = true;
    return value ?? '';
  });
  return missing ? null : out;
}

function jobSeekerValues(text: string): Values {
  return {
    fee: pick(text, `You pay ${MONEY} (?:once|to register)`),
    // Switch terms_two_part (22 Dec 2026): "₹99 now and ₹400 only when your job is finalised". Absent with the normal text.
    first: pick(text, `or ${MONEY} now and`),
    second: pick(text, `now and ${MONEY} only when your job is finalised`),
    days: pick(text, `within ${NUM} days of your registration`),
    hours: pick(text, `within ${NUM} hours`),
    hits: pick(text, `${NUM} "hits"`),
  };
}

function businessValues(text: string): Values {
  const gst = pick(text, `plus ${NUM}% GST`);
  return {
    firstFee: pick(text, `Your first hire: ${MONEY}`),
    firstDays: pick(text, `within ${NUM} days of your payment`),
    turnDowns: pick(text, `turned down ${NUM} suitable`),
    pct: pick(text, `${NUM}% of the agreed first month`),
    gst: gst ? ` + ${gst}% GST` : '',
    dueHours: pick(text, `within ${NUM} hours of the payment link`),
    windowDays: pick(text, `a ${NUM}-day guarantee`),
    maxRepl: pick(text, `up to ${NUM} free replacements`),
    searchDays: pick(text, `within ${NUM} days of your report`),
    claimDays: pick(text, `leaving within ${NUM} days`),
    months: pick(text, `within ${NUM} months`),
    bypass: pick(text, `owe ${NUM}% of`),
  };
}

function referralValues(text: string): Values {
  return {
    reward: pick(text, `You earn ${MONEY} when`),
    cooling: pick(text, `${NUM}-hour wait`),
  };
}

const LINES: Record<LegalDocumentKey, readonly string[]> = {
  job_seeker_terms: [
    'ನೋಂದಣಿಗೆ ಒಂದೇ ಸಲ {fee} ಕಟ್ಟಬೇಕು. Laboura ನಿಮ್ಮ ಮಾಲೀಕರಲ್ಲ. ನಿಮ್ಮನ್ನು ಕೆಲಸಕ್ಕೆ ತೆಗೆದುಕೊಳ್ಳುವ ಅಂಗಡಿ ಅಥವಾ ಕಂಪನಿಯೇ ನಿಮ್ಮ ಮಾಲೀಕರು, ಸಂಬಳ ಅವರೇ ತೀರ್ಮಾನಿಸುತ್ತಾರೆ.',
    'ನಮ್ಮ ಭರವಸೆ: ನಿಮ್ಮ ನೋಂದಣಿ ಪೂರ್ತಿಯಾದ {days} ದಿನಗಳಲ್ಲಿ (ನಿಮ್ಮ {fee} ನಮ್ಮ ಬ್ಯಾಂಕ್‌ಗೆ ಬಂದು, ನಿಮ್ಮ ID ಪರಿಶೀಲನೆ ಆದ ಮೇಲೆ) ಕನಿಷ್ಠ ಒಂದು ಸರಿಯಾದ ಕೆಲಸದ ಆಫರ್ (ಖಚಿತವಾದ ಇಂಟರ್ವ್ಯೂ) ಕೊಡುತ್ತೇವೆ. ಇಲ್ಲದಿದ್ದರೆ ಪೂರ್ತಿ {fee} ವಾಪಸ್, ಏನೂ ಕಡಿತ ಇಲ್ಲ.',
    'ನಿಮ್ಮ {days} ದಿನಗಳು ಸರ್ಕಾರಿ ID ಪರಿಶೀಲನೆ ಆದ ಮೇಲೆಯೇ ಶುರು. ಅಲ್ಲಿಯವರೆಗೆ ನೋಂದಣಿ ನಿಂತಿರುತ್ತದೆ. ID ಪರಿಶೀಲನೆ ಆಗದಿದ್ದರೆ (ಅಥವಾ 18 ವರ್ಷಕ್ಕಿಂತ ಕಡಿಮೆ ಎಂದು ತೋರಿಸಿದರೆ) ಪೂರ್ತಿ {fee} ವಾಪಸ್ ಕೇಳಬಹುದು. ನಕಲಿ ಅಥವಾ ತಿದ್ದಿದ ID ಗೆ ಹಣ ವಾಪಸ್ ಇಲ್ಲ.',
    '"ಸರಿಯಾದ ಕೆಲಸ" ಅಂದರೆ: ನಿಮ್ಮ ಕೆಲಸದ ವಿಧ, ಹಣ ಕಟ್ಟುವ ಮೊದಲು ನೀವು ನೋಡಿ ಒಪ್ಪಿದ ಕನಿಷ್ಠ ಸಂಬಳ ಅಥವಾ ಅದಕ್ಕಿಂತ ಹೆಚ್ಚು, ನೀವು ಹೋಗಬಲ್ಲ ದೂರದೊಳಗೆ, ನಿಮ್ಮ ಶಿಫ್ಟ್, ಮತ್ತು ನಿಜವಾದ ಅಂಗಡಿಯಲ್ಲಿ ನಿಜವಾದ ಇಂಟರ್ವ್ಯೂ ಸಮಯ.',
    'ಹಣ ವಾಪಸ್ ಸಿಗುವುದಿಲ್ಲ: ಸರಿಯಾದ ಆಫರ್‌ಗೆ "ಬೇಡ" ಅಂದರೆ, ಆಫರ್‌ಗೆ {hours} ಗಂಟೆಯೊಳಗೆ ಉತ್ತರ ಕೊಡದಿದ್ದರೆ, ಬುಕ್ ಆದ ಇಂಟರ್ವ್ಯೂಗೆ ಹೋಗದಿದ್ದರೆ, ನೀವೇ ಕೆಲಸ ಹುಡುಕಿಕೊಂಡರೆ, ಕೆಲಸ ಬೇಡ ಅಂದರೆ, ಅಥವಾ Laboura ಪರಿಚಯಿಸಿದ ಅಂಗಡಿಯಲ್ಲಿ Laboura ಮೂಲಕ ಹೋಗದೆ ಕೆಲಸಕ್ಕೆ ಸೇರಿದರೆ.',
    '{hits} "ಹಿಟ್" ಆದರೆ ನಿಮ್ಮ ಪ್ರೊಫೈಲ್ ನಿಲ್ಲುತ್ತದೆ. ಹಿಟ್ ಅಂದರೆ: ಒಂದೇ ದಿನ ಬೆಳಗ್ಗೆ ಕರೆ, ಸಂಜೆ ಕರೆ ಮತ್ತು WhatsApp ಅಥವಾ SMS ಎಲ್ಲಕ್ಕೂ ಉತ್ತರ ಇಲ್ಲದಿರುವುದು, ಸರಿಯಾದ ಆಫರ್‌ಗೆ "ಬೇಡ" ಅನ್ನುವುದು, {hours} ಗಂಟೆಯೊಳಗೆ ಉತ್ತರ ಕೊಡದಿರುವುದು, ಅಥವಾ ಇಂಟರ್ವ್ಯೂಗೆ ಹೋಗದಿರುವುದು. ಮತ್ತೆ {fee} ಕಟ್ಟಿ ವಾಪಸ್ ಬರಬಹುದು.',
    'ಎಲ್ಲಾ ಕರೆಗಳು Laboura ನಂಬರ್ ಮೂಲಕ ಹೋಗುತ್ತವೆ ಮತ್ತು ರೆಕಾರ್ಡ್ ಆಗುತ್ತವೆ. ಅಂಗಡಿಯವರಿಗೆ ನಿಮ್ಮ ಫೋನ್ ನಂಬರ್ ಎಂದೂ ಕಾಣುವುದಿಲ್ಲ.',
    'ನಿಮ್ಮ ID ಯನ್ನು ಆಧಾರ್ Secure QR ಅಥವಾ PAN, ಡ್ರೈವಿಂಗ್ ಲೈಸೆನ್ಸ್, ವೋಟರ್ ID ಮೂಲಕ ಪರಿಶೀಲಿಸುತ್ತೇವೆ. ನಿಮ್ಮ ಪೂರ್ತಿ ಆಧಾರ್ ನಂಬರ್ ಅಥವಾ ಆಧಾರ್ ಕಾರ್ಡ್ ಫೋಟೋ ನಾವು ಇಟ್ಟುಕೊಳ್ಳುವುದಿಲ್ಲ.',
    'ನೀವು ಆರು ಬೇರೆ ಬೇರೆ ಅನುಮತಿ ಕೊಡುತ್ತೀರಿ (ಐದು ಕಡ್ಡಾಯ, ಒಂದು ನಿಮ್ಮ ಇಷ್ಟ). ನಂತರ ಹಿಂಪಡೆಯಬಹುದು. ಆದರೆ ಹಣ ಕಟ್ಟಿದ ಮೇಲೆ ಕೆಲಸದ ಅನುಮತಿಗಳನ್ನು ಹಿಂಪಡೆದರೆ ಹಣ ವಾಪಸ್ ಸಿಗುವುದಿಲ್ಲ.',
  ],
  business_agreement: [
    'Laboura ಪರಿಶೀಲಿಸಿದ ಕೆಲಸಗಾರರನ್ನು ನಿಮಗೆ ಪರಿಚಯಿಸುತ್ತದೆ. ಕೆಲಸ ಕೊಡುವ ಮಾಲೀಕರು ನೀವೇ, Laboura ಅಲ್ಲ.',
    'ಮೊದಲ ಕೆಲಸಗಾರ: {firstFee}. ಸಹಿ ಮಾಡಿದ ತಕ್ಷಣ, ಪ್ರೊಫೈಲ್ ಕಳಿಸುವ ಮೊದಲು ಕಟ್ಟಬೇಕು. ಇದು ಮೊದಲ ಒಬ್ಬರಿಗೆ ಮಾತ್ರ. ಆ ವ್ಯಕ್ತಿ ಸಿಕ್ಕ ಮೇಲೆ ಬದಲಿ ವ್ಯಕ್ತಿ ಇಲ್ಲ, ಹಣ ವಾಪಸ್ ಇಲ್ಲ. ಹಣ ಕಟ್ಟಿದ {firstDays} ದಿನಗಳಲ್ಲಿ ಯಾರನ್ನೂ ಆಯ್ಕೆ ಮಾಡದಿದ್ದರೆ {firstFee} ವಾಪಸ್. ಆದರೆ ನೀವು {turnDowns} ಸರಿಯಾದ ವ್ಯಕ್ತಿಗಳನ್ನು ಬೇಡ ಅಂದಿದ್ದರೆ ವಾಪಸ್ ಇಲ್ಲ.',
    'ಮೊದಲನೆಯವರ ನಂತರ ಪ್ರತಿ ಕೆಲಸಗಾರನಿಗೆ (ಅಥವಾ ಗ್ಯಾರಂಟಿ ಬೇಕಾದರೆ ಮೊದಲನೆಯವರಿಗೂ): ಒಪ್ಪಿದ ಮೊದಲ ತಿಂಗಳ ಒಟ್ಟು ಸಂಬಳದ {pct}%{gst}. ಮೊದಲ ಕೆಲಸಗಾರನಿಗೆ ನೀವು ಕಟ್ಟಿದ {firstFee} ಇದರಲ್ಲೇ ಸೇರುತ್ತದೆ.',
    'ಕೆಲಸಗಾರನನ್ನು ಆಯ್ಕೆ ಮಾಡಿದಾಗ {pct}% ಕಟ್ಟಬೇಕು: ಪೇಮೆಂಟ್ ಲಿಂಕ್ ಬಂದ {dueHours} ಗಂಟೆಯೊಳಗೆ, UPI ಮೂಲಕ Laboura ಕಂಪನಿ ಖಾತೆಗೆ. ಹಣ ನಮ್ಮ ಬ್ಯಾಂಕ್‌ಗೆ ಬಂದ ಮೇಲೆಯೇ ಕೆಲಸಕ್ಕೆ ಸೇರುವ ದಿನ ಖಚಿತ.',
    '{pct}% ಕಟ್ಟಿದರೆ {windowDays} ದಿನಗಳ ಗ್ಯಾರಂಟಿ (ಕೆಲಸಗಾರ ಸೇರಿದ ದಿನದಿಂದ): ಅವರು ಬಿಟ್ಟು ಹೋದರೆ {maxRepl} ವರೆಗೆ ಬದಲಿ ವ್ಯಕ್ತಿಗಳು ಉಚಿತ. ನೀವು ತಿಳಿಸಿದ {searchDays} ದಿನಗಳಲ್ಲಿ ಬದಲಿ ವ್ಯಕ್ತಿ ಕೊಡಲಾಗದಿದ್ದರೆ ಶುಲ್ಕದ 100% ವಾಪಸ್. {firstFee} ಮೊದಲ ಕೆಲಸಗಾರ ಇನ್ನೂ ಕೆಲಸದಲ್ಲಿದ್ದರೆ ಅವರಿಗೂ ನಂತರ ಗ್ಯಾರಂಟಿ ಸೇರಿಸಬಹುದು.',
    'ಕೆಲಸಗಾರ ಬಿಟ್ಟು ಹೋದ {claimDays} ದಿನಗಳೊಳಗೆ, ಪಟ್ಟಿಯಲ್ಲಿರುವ ಒಂದು ಕಾರಣದೊಂದಿಗೆ ನಮಗೆ ತಿಳಿಸಿ. ಕೆಲವು ಕಾರಣಗಳಿಗೆ ಗ್ಯಾರಂಟಿ ಇಲ್ಲ.',
    'Laboura ಪರಿಚಯಿಸಿದ ಯಾರನ್ನಾದರೂ {months} ತಿಂಗಳೊಳಗೆ Laboura ಗೆ ಹಣ ಕೊಡದೆ ಕೆಲಸಕ್ಕೆ ತೆಗೆದುಕೊಂಡರೆ, ಆ ವ್ಯಕ್ತಿಯ ಮೊದಲ ತಿಂಗಳ ಸಂಬಳದ {bypass}%{gst} ಕಟ್ಟಬೇಕು.',
    'ಕೆಲಸಗಾರರ ಫೋನ್ ನಂಬರ್ ಮುಚ್ಚಿರುತ್ತದೆ. ಕರೆಗಳು Laboura ನಂಬರ್ ಮೂಲಕ ಹೋಗುತ್ತವೆ ಮತ್ತು ರೆಕಾರ್ಡ್ ಆಗುತ್ತವೆ.',
    'ಕೆಲಸಗಾರರ ವಿವರಗಳನ್ನು ಗುಟ್ಟಾಗಿಡಿ. ನಿಮ್ಮ ಕೆಲಸಕ್ಕೆ ಜನರನ್ನು ತೆಗೆದುಕೊಳ್ಳಲು ಮಾತ್ರ ಬಳಸಿ.',
  ],
  referral_terms: [
    'ನೀವು ಕಳಿಸಿದ ಕೆಲಸ ಹುಡುಕುವವರು Laboura ಮೂಲಕ ಕೆಲಸಕ್ಕೆ ಸೇರಿದಾಗ ನಿಮಗೆ {reward} ಸಿಗುತ್ತದೆ. ಅವರು ನೋಂದಣಿ ಮಾಡಿದಾಗ ಅಥವಾ ಹಣ ಕಟ್ಟಿದಾಗ ಮಾತ್ರ ಏನೂ ಸಿಗುವುದಿಲ್ಲ.',
    'ಅಂಗಡಿ ಅಥವಾ ಬಿಸಿನೆಸ್ ಕಳಿಸಿದರೆ ಸದ್ಯಕ್ಕೆ ಹಣ ಇಲ್ಲ. ನಿಮ್ಮನ್ನೇ ನೀವು ಕಳಿಸಿಕೊಂಡರೆ ಎಂದೂ ಹಣ ಇಲ್ಲ.',
    'ಕೆಲಸಕ್ಕೆ ಸೇರಿದ ದಿನ {reward} ಸಾಲಿಗೆ ಸೇರುತ್ತದೆ. CEO ಅಥವಾ Finance ಒಪ್ಪಿದ ಮೇಲೆ ಪ್ರತಿದಿನ UPI ಅಥವಾ ಬ್ಯಾಂಕ್ ಮೂಲಕ, ನಿಮ್ಮ ಸ್ವಂತ ಹೆಸರಿನ ಖಾತೆಗೆ ಮಾತ್ರ ಕೊಡುತ್ತೇವೆ.',
    'ಹಣ ಬರುವ ಖಾತೆ ವಿವರ ಬದಲಿಸಲು OTP ಬೇಕು. ಬದಲಿಸಿದ ಮೇಲೆ ಮುಂದಿನ ಪೇಮೆಂಟ್‌ಗೆ {cooling} ಗಂಟೆ ಕಾಯಬೇಕು.',
    'ವರ್ಷದ ಒಟ್ಟು ಮೊತ್ತ ಕಾನೂನು ಮಿತಿ ದಾಟಿದರೆ TDS ಕಡಿತ ಆಗಬಹುದು. ನಿಮ್ಮ PAN ಕೇಳಬಹುದು.',
    'ನೀವು Laboura ನೌಕರ ಅಥವಾ ಏಜೆಂಟ್ ಅಲ್ಲ. ಕೆಲಸ ಹುಡುಕುವವರಿಂದ ಎಂದೂ ಹಣ ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ. ಯಾರಿಗೂ ಕೆಲಸದ ಭರವಸೆ ಕೊಡಬೇಡಿ.',
    'Laboura ಜೊತೆಗಿನ ಕರೆಗಳು ರೆಕಾರ್ಡ್ ಆಗುತ್ತವೆ. ನಿಮ್ಮ ID ಪರಿಶೀಲಿಸಿ ಸೆಲ್ಫಿ ತೆಗೆದುಕೊಳ್ಳುತ್ತೇವೆ.',
  ],
};

/**
 * Switch terms_two_part: with the two-part English wording the three lines that say "pay once" and "the full fee back" are
 * replaced by these (same meaning as the English lines; written in simple spoken Kannada, to be read by a Kannada speaker
 * before the switch is turned on). Index in LINES.job_seeker_terms: line 0 (the fee), 1 (the promise), 2 (the ID check).
 */
const JOB_SEEKER_TWO_PART_LINES: Record<number, string> = {
  0: 'ನೋಂದಣಿಗೆ {fee} ಕಟ್ಟಬೇಕು: ಒಮ್ಮೆಲೇ ಪೂರ್ತಿ, ಅಥವಾ ಈಗ {first} ಮತ್ತು ನಿಮ್ಮ ಕೆಲಸ ಖಚಿತವಾದಾಗ ಮಾತ್ರ {second}. Laboura ನಿಮ್ಮ ಮಾಲೀಕರಲ್ಲ. ನಿಮ್ಮನ್ನು ಕೆಲಸಕ್ಕೆ ತೆಗೆದುಕೊಳ್ಳುವ ಅಂಗಡಿ ಅಥವಾ ಕಂಪನಿಯೇ ನಿಮ್ಮ ಮಾಲೀಕರು, ಸಂಬಳ ಅವರೇ ತೀರ್ಮಾನಿಸುತ್ತಾರೆ.',
  1: 'ನಮ್ಮ ಭರವಸೆ: ನಿಮ್ಮ ನೋಂದಣಿ ಪೂರ್ತಿಯಾದ {days} ದಿನಗಳಲ್ಲಿ (ನಿಮ್ಮ ಮೊದಲ ಪೇಮೆಂಟ್ ನಮ್ಮ ಬ್ಯಾಂಕ್‌ಗೆ ಬಂದು, ನಿಮ್ಮ ID ಪರಿಶೀಲನೆ ಆದ ಮೇಲೆ) ಕನಿಷ್ಠ ಒಂದು ಸರಿಯಾದ ಕೆಲಸದ ಆಫರ್ (ಖಚಿತವಾದ ಇಂಟರ್ವ್ಯೂ) ಕೊಡುತ್ತೇವೆ. ಇಲ್ಲದಿದ್ದರೆ ನೀವು ಕಟ್ಟಿದ ಹಣ ಪೂರ್ತಿ ವಾಪಸ್, ಏನೂ ಕಡಿತ ಇಲ್ಲ.',
  2: 'ನಿಮ್ಮ {days} ದಿನಗಳು ಸರ್ಕಾರಿ ID ಪರಿಶೀಲನೆ ಆದ ಮೇಲೆಯೇ ಶುರು. ಅಲ್ಲಿಯವರೆಗೆ ನೋಂದಣಿ ನಿಂತಿರುತ್ತದೆ. ID ಪರಿಶೀಲನೆ ಆಗದಿದ್ದರೆ (ಅಥವಾ 18 ವರ್ಷಕ್ಕಿಂತ ಕಡಿಮೆ ಎಂದು ತೋರಿಸಿದರೆ) ನೀವು ಕಟ್ಟಿದ ಹಣ ವಾಪಸ್ ಕೇಳಬಹುದು. ನಕಲಿ ಅಥವಾ ತಿದ್ದಿದ ID ಗೆ ಹಣ ವಾಪಸ್ ಇಲ್ಲ.',
};

const NOT_READY = 'ಈ ನಿಯಮಗಳ ಕನ್ನಡ ಸಾರಾಂಶ ಇನ್ನೂ ಸಿದ್ಧವಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು ಕೆಳಗಿನ ಇಂಗ್ಲಿಷ್ ಓದಿ, ಅಥವಾ ನಿಮ್ಮ Laboura ಏಜೆಂಟ್‌ಗೆ ಕರೆ ಮಾಡಿ ಕನ್ನಡದಲ್ಲಿ ಕೇಳಿ.';

/**
 * The Kannada key points of a document. `englishSummary` is the server's English "In short" as plain text (the
 * numbers come from it); `version` is the document's version (another version gets the "not ready" line).
 */
export function kannadaTermsLines(key: LegalDocumentKey, englishSummary: string, version?: string | null): string[] {
  if (version && !KN_SUMMARY_VERSIONS[key].includes(version)) return [NOT_READY];
  const values = key === 'job_seeker_terms' ? jobSeekerValues(englishSummary) : key === 'business_agreement' ? businessValues(englishSummary) : referralValues(englishSummary);
  const twoPart = key === 'job_seeker_terms' && /only when your job is finalised/i.test(englishSummary);
  const lines = LINES[key]
    .map((line, index) => fill(twoPart ? JOB_SEEKER_TWO_PART_LINES[index] ?? line : line, values))
    .filter((line): line is string => line !== null);
  return lines.length ? lines : [NOT_READY];
}

/** What each consent box means, in plain Kannada (the box's own words stay the official English). */
const TICKS: Record<LegalDocumentKey, Record<string, string>> = {
  job_seeker_terms: {
    job_matching: 'ಅರ್ಥ: ನಿಮ್ಮ ಪ್ರೊಫೈಲ್‌ಗೆ ಹೊಂದುವ ಕೆಲಸಗಳನ್ನು Laboura ಹುಡುಕಲು ಅನುಮತಿ.',
    profile_sharing: 'ಅರ್ಥ: ನಿಮ್ಮ ಮೊದಲ ಹೆಸರು, ಸೆಲ್ಫಿ, ವಯಸ್ಸು, ಅನುಭವ, ಭಾಷೆ, ದೂರ, ಬೇಕಾದ ಸಂಬಳ ಮತ್ತು ಪರಿಶೀಲನೆ ಆಗಿದೆಯೇ ಎಂಬುದನ್ನು ಕೆಲಸ ಕೊಡುವವರಿಗೆ ತೋರಿಸಲು ಅನುಮತಿ. ನಿಮ್ಮ ಫೋನ್ ನಂಬರ್ ಎಂದೂ ತೋರಿಸುವುದಿಲ್ಲ.',
    call_recording: 'ಅರ್ಥ: Laboura ಸಿಬ್ಬಂದಿ ಮತ್ತು ಕೆಲಸ ಕೊಡುವವರ ಜೊತೆಗಿನ ಕರೆಗಳು ರೆಕಾರ್ಡ್ ಆಗಲು ಅನುಮತಿ. ಪ್ರತಿ ಕರೆಯ ಶುರುವಿನಲ್ಲಿ ಹೇಳುತ್ತೇವೆ.',
    aadhaar_verification: 'ಅರ್ಥ: ನೀವು ಯಾರು, 18 ವರ್ಷ ಮೇಲ್ಪಟ್ಟವರೇ ಎಂದು ನೋಡಲು ನಿಮ್ಮ ID ಪರಿಶೀಲಿಸಲು ಅನುಮತಿ (ಆಧಾರ್ QR, ಅಥವಾ PAN, ಡ್ರೈವಿಂಗ್ ಲೈಸೆನ್ಸ್, ವೋಟರ್ ID). ಪೂರ್ತಿ ಆಧಾರ್ ನಂಬರ್, ಕಾರ್ಡ್ ಫೋಟೋ ಅಥವಾ ಪೂರ್ತಿ ವಿಳಾಸ ಇಟ್ಟುಕೊಳ್ಳುವುದಿಲ್ಲ.',
    job_updates: 'ಅರ್ಥ: ಕೆಲಸದ ಸುದ್ದಿ, ಇಂಟರ್ವ್ಯೂ ಸಮಯ ಮತ್ತು ಅಪ್ಡೇಟ್‌ಗಳನ್ನು SMS, WhatsApp ಮತ್ತು ಫೋನ್‌ನಲ್ಲಿ ಕಳಿಸಲು ಅನುಮತಿ.',
    promotions: 'ಅರ್ಥ: Laboura ಆಫರ್‌ಗಳು ಮತ್ತು ಸುದ್ದಿ ಕಳಿಸಲು ಅನುಮತಿ. ಇದು ನಿಮ್ಮ ಇಷ್ಟ.',
  },
  business_agreement: {
    agreement_terms: 'ಅರ್ಥ: ಬಿಸಿನೆಸ್ ಪರವಾಗಿ ಈ ನಿಯಮಗಳಿಗೆ ಒಪ್ಪಿಗೆ: ಶುಲ್ಕ ಮತ್ತು GST, ಆಯ್ಕೆ ಮಾಡಿದಾಗ ಹಣ ಕಟ್ಟುವುದು, ಗ್ಯಾರಂಟಿ, ಮತ್ತು Laboura ಮೂಲಕವೇ ಕೆಲಸಕ್ಕೆ ತೆಗೆದುಕೊಳ್ಳುವ ನಿಯಮ.',
    agreement_authority: 'ಅರ್ಥ: ನೀವು ಮಾಲೀಕರು, ಮ್ಯಾನೇಜರ್, HR ಅಥವಾ ಬಿಸಿನೆಸ್ ಪರವಾಗಿ ಒಪ್ಪಿಗೆ ಕೊಡಲು ಅಧಿಕಾರ ಇರುವವರು.',
    call_recording: 'ಅರ್ಥ: Laboura ಜೊತೆಗಿನ ಮತ್ತು Laboura ಜೋಡಿಸುವ ಕೆಲಸಗಾರರ ಜೊತೆಗಿನ ಕರೆಗಳು ರೆಕಾರ್ಡ್ ಆಗಲು ಒಪ್ಪಿಗೆ.',
  },
  referral_terms: {
    agreement_terms: 'ಅರ್ಥ: ಈ ರೆಫರಲ್ ನಿಯಮಗಳಿಗೆ ಒಪ್ಪಿಗೆ: ನೀವು Laboura ನೌಕರ ಅಥವಾ ಏಜೆಂಟ್ ಅಲ್ಲ, ಕೆಲಸ ಹುಡುಕುವವರಿಂದ ಹಣ ತೆಗೆದುಕೊಳ್ಳುವುದಿಲ್ಲ, ಕೆಲಸದ ಭರವಸೆ ಕೊಡುವುದಿಲ್ಲ, ಮತ್ತು ಪೇಮೆಂಟ್ ಹಾಗೂ TDS ನಿಯಮಗಳು.',
    call_recording: 'ಅರ್ಥ: Laboura ಜೊತೆಗಿನ ಕರೆಗಳು ರೆಕಾರ್ಡ್ ಆಗಲು ಅನುಮತಿ.',
    aadhaar_verification: 'ಅರ್ಥ: ನಿಮ್ಮ ID ಪರಿಶೀಲಿಸಲು (ಆಧಾರ್ QR ಅಥವಾ ಬೇರೆ ID) ಮತ್ತು ಲೈವ್ ಸೆಲ್ಫಿ ತೆಗೆದುಕೊಳ್ಳಲು ಅನುಮತಿ.',
  },
};

export function kannadaTickGist(key: LegalDocumentKey, purpose: string): string | null {
  return TICKS[key][purpose] ?? null;
}
