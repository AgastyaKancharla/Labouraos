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

type Person = { id: string; code: string; name: string };

/**
 * Who each flag is about: the job seeker, partner or business its details name by code, or else the
 * one its subject points at (an Aadhaar name check names no code, only subjectType and subjectId).
 * `find` looks people up by code and/or id.
 */
export async function resolveFlagAbout(
  rows: Array<{ id: string; subjectType: string; subjectId: string; details: unknown }>,
  find: (type: FlagAbout['type'], where: { OR: Array<{ code: { in: string[] } } | { id: { in: string[] } }> }) => Promise<Person[]>,
): Promise<Map<string, FlagAbout>> {
  const SUBJECT_TYPES: FlagAbout['type'][] = ['job_seeker', 'referral', 'business'];
  const items = rows
    .map((row) => {
      const named = flagAboutCode((row.details ?? {}) as Record<string, unknown>);
      if (named) return { id: row.id, type: named.type, by: 'code' as const, key: named.code };
      const type = SUBJECT_TYPES.find((t) => t === row.subjectType);
      return type && row.subjectId ? { id: row.id, type, by: 'id' as const, key: row.subjectId } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  const keys = (type: FlagAbout['type'], by: 'code' | 'id') => [...new Set(items.filter((x) => x.type === type && x.by === by).map((x) => x.key))];
  const lookup = async (type: FlagAbout['type']): Promise<Person[]> => {
    const codes = keys(type, 'code');
    const ids = keys(type, 'id');
    if (!codes.length && !ids.length) return [];
    return find(type, { OR: [...(codes.length ? [{ code: { in: codes } }] : []), ...(ids.length ? [{ id: { in: ids } }] : [])] });
  };
  const [js, rf, bz] = await Promise.all([lookup('job_seeker'), lookup('referral'), lookup('business')]);
  const found = { job_seeker: js, referral: rf, business: bz };
  const out = new Map<string, FlagAbout>();
  for (const item of items) {
    const hit = found[item.type].find((r) => (item.by === 'code' ? r.code === item.key : r.id === item.key));
    if (hit) out.set(item.id, { type: item.type, code: hit.code, name: hit.name });
    else if (item.by === 'code') out.set(item.id, { type: item.type, code: item.key, name: null });
  }
  return out;
}
