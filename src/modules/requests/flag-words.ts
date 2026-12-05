import { ODD_HOUR_END_IST, ODD_HOUR_START_IST } from '../login-code/login-code.crypto';

/**
 * Plain words for a review flag (TL / Manager test, 5 Dec 2026): who the flag is about (the job
 * seeker, partner or business with its code, not the agent who registered it) and what happened,
 * with no raw code words ("too_few_words") and no vague titles ("Login at an odd hour").
 */
export interface FlagAbout {
  type: 'job_seeker' | 'referral' | 'business';
  code: string;
  name: string | null;
}

const ABOUT_KEYS: Array<[string, FlagAbout['type']]> = [
  ['jobSeekerCode', 'job_seeker'],
  ['referralCode', 'referral'],
  ['businessCode', 'business'],
];

/** The code a flag's details name, if any (a job seeker, a partner or a business). */
export function flagAboutCode(details: Record<string, unknown>): { type: FlagAbout['type']; code: string } | null {
  for (const [key, type] of ABOUT_KEYS) {
    const value = details[key];
    if (typeof value === 'string' && value.trim()) return { type, code: value.trim() };
  }
  return null;
}

function hourWords(hour: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12} ${hour < 12 ? 'AM' : 'PM'}`;
}

const NAME_REASON: Record<string, string> = {
  too_few_words: 'The name on the Aadhaar and the name we registered have fewer than two words in common',
  different: 'The name on the Aadhaar is different from the name we registered',
};

/** One plain sentence on what happened, or null to let the screen use its own wording. */
export function flagPlainText(kind: string, details: Record<string, unknown>, about: FlagAbout | null, raisedAt: Date): string | null {
  const who = about ? `${about.code}${about.name ? ` · ${about.name}` : ''}` : null;
  const note = typeof details.note === 'string' && details.note.trim() ? details.note.trim() : null;
  switch (kind) {
    case 'registration_suspect': {
      const head = who ? `The Team Lead marked ${who}'s registration as possibly fake` : "The Team Lead marked a registration as possibly fake";
      return note ? `${head}: ${note}` : `${head}.`;
    }
    case 'name_check': {
      const reason = typeof details.reason === 'string' ? details.reason : '';
      const parts = [NAME_REASON[reason] ?? 'The name on the Aadhaar does not match the name we registered'];
      if (details.likelySpelling === true) parts.push('It looks like a spelling difference');
      if (details.stillVerified === true) parts.push('His ID was verified earlier, so he can still go on');
      return `${who ? `${who}: ` : ''}${parts.join('. ')}.`;
    }
    case 'odd_hour_login': {
      const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(raisedAt);
      return `Signed in at ${time.toUpperCase()}, outside the normal hours (between ${hourWords(ODD_HOUR_START_IST)} and ${hourWords(ODD_HOUR_END_IST)}).`;
    }
    default:
      return null;
  }
}
