/**
 * Plain words for a shop visit on the CEO's Field operations (18 Dec 2026): why the agent went,
 * what came of it and the field flags, never the raw code words ("owner_not_there").
 */

const PURPOSE: Record<string, string> = {
  shop_visit: 'New shop visit',
  verification: 'Owner asked for a visit',
  revisit: 'Revisit',
  follow_up: 'Follow-up, no vacancy yet',
  business_signup: 'Signed up in the app, check visit',
  interview_attendance: 'Interview at the shop',
};

const OUTCOME: Record<string, string> = {
  onboarded: 'Registered on the visit',
  interested_later: 'Interested later',
  not_interested: 'Not interested',
  owner_not_there: 'Owner not there',
};

const REASON: Record<string, string> = {
  hires_family_friends: 'hires family and friends',
  fee_too_high: 'fee too high',
  no_staff_needed: 'no staff needed',
  other_agency: 'uses another agency',
  other: 'other reason',
};

const FLAG: Record<string, string> = {
  visit_short: 'Very short visit',
  visit_far_from_pin: 'Shop photo far from the pin',
  visits_too_far_apart: 'Two shops too far apart for the time',
  visit_photo_reused: 'Photo used before',
  visit_gps_suspect: 'GPS looks faked',
  visits_no_onboarding: 'Many visits, no sign-up',
  visit_flagged: 'Flagged by the Team Lead',
  gps_mismatch: 'GPS away from the shop',
  odd_hour_login: 'Signed in at an odd hour',
};

function sentence(code: string): string {
  const s = code.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function purposeWords(purpose: string | null): string {
  if (!purpose) return 'New shop visit';
  return PURPOSE[purpose] ?? sentence(purpose);
}

/** "Not interested (fee too high)"; "No result yet" when no outcome was chosen yet. */
export function outcomeWords(outcome: string | null, reason?: string | null): string {
  if (!outcome) return 'No result yet';
  const head = OUTCOME[outcome] ?? sentence(outcome);
  return reason ? `${head} (${REASON[reason] ?? reason.replace(/_/g, ' ')})` : head;
}

export function fieldFlagWords(kind: string): string {
  return FLAG[kind] ?? sentence(kind);
}
