/**
 * Account CA-00005 is the owner's account that holds every WhatsApp chat (switch all_chats_to). It is not a call agent in
 * practice: it gets no missed-call hand-out and is left out of scorecards and the weekly quality picks.
 */
export const HOLDING_ACCOUNT_CODE = 'CA-00005';

export function isHoldingAccount(staff: { code?: string | null } | null | undefined): boolean {
  return Boolean(staff?.code && staff.code.trim().toUpperCase() === HOLDING_ACCOUNT_CODE);
}
