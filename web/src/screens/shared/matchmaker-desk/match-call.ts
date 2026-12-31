/** A call placed from Matches: the outcome box adds the job questions (owner, 28 Dec 2026). */
export const MATCH_PURPOSE = 'match_call';
export const MATCH_RELATED = 'vacancy-match';
export const isMatchCall = (c: { purpose?: string | null; relatedType?: string | null }) => c.purpose === MATCH_PURPOSE || c.relatedType === MATCH_RELATED;

/** Where the desk was, so it opens at the same place (next person) after the call page. Kept for this browser tab only. */
export interface DeskPlace {
  tab?: 'side' | 'work' | 'owners' | 'refund' | 'needs';
  tradeKey?: string | null;
  businessId?: string | null;
  /** Side by side: which side is picked from, and the job or the person open. */
  startFrom?: 'jobs' | 'people';
  vacancyId?: string | null;
  personId?: string | null;
  /** Tab 2 shows "All kinds of work", whatever tab 1 has picked. */
  ownerAll?: boolean;
  /** The person just called: the desk scrolls to the one after them. */
  calledId?: string | null;
}
const KEY = 'laboura_match_desk_place';
export function readPlace(): DeskPlace {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as DeskPlace;
  } catch {
    return {};
  }
}
export function writePlace(patch: DeskPlace) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...readPlace(), ...patch }));
  } catch {
    /* storage refused: the desk just opens at the top */
  }
}
