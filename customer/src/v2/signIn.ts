/**
 * How the remade app signs a person in, kept in one place so the screens do not change when the rule does.
 *
 * Owner, 25 Dec 2026: "For now they just enter number later we will update otp." So today a person types
 * the mobile number and makes a PIN, and nothing proves the number is theirs. Laboura's server works the
 * same way and calls it `signInMode: "pin"` (docs/customer-app-api.md §3.1b); when SMS codes are ready it
 * answers `"otp"` and the code step below shows, with no new screen to build.
 *
 * Known open risk while the proof is 'none' (owner's list, gap 2): anyone can make a PIN on a number that
 * has no app account yet. That is why nothing the team wrote down on a call may be shown on the number alone.
 */
export type NumberProof = 'none' | 'otp';

/**
 * When the record the team made on a call joins the person's app account, so "We have your details" may show:
 *  - 'off': never (today). The person fills the form like anyone else.
 *  - 'otp': once the number is proven by a code.
 *  - 'staff_confirmed': once the team has confirmed on a call that it is them (the server says so).
 * Not decided by the owner yet, so it is off.
 */
export type CallRecordJoin = 'off' | 'otp' | 'staff_confirmed';

export interface SignInRules {
  numberProof: NumberProof;
  callRecordJoin: CallRecordJoin;
}

/** Today's rules. The connected app will take `numberProof` from the server's `GET /config`. */
export const signInRules: SignInRules = { numberProof: 'none', callRecordJoin: 'off' };

/** The length of the code a person types when the number is proven by SMS. */
export const CODE_LENGTH = 6;

/**
 * May the app show what the team wrote down on a call? Never on a typed number alone: 'otp' needs the code
 * step to be on and passed, and 'staff_confirmed' needs the team's own word (`staffConfirmed`).
 */
export function mayShowCallRecord(rules: SignInRules, proof: { codePassed: boolean; staffConfirmed: boolean }): boolean {
  if (rules.callRecordJoin === 'otp') return rules.numberProof === 'otp' && proof.codePassed;
  if (rules.callRecordJoin === 'staff_confirmed') return proof.staffConfirmed;
  return false;
}
