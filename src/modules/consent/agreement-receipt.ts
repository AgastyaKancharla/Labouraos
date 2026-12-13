/**
 * The receipt sent on WhatsApp after a business owner signs the agreement WITHOUT typing a code (NO_CODE_PROOF=on,
 * owner decision 13 Dec 2026): name, agreement version, date, and "reply NO if this was not you".
 *
 * TODO(owner, WhatsApp template): no approved WhatsApp template in src/modules/message/whatsapp-templates.ts fits this
 * receipt, and this build must not invent or submit one. Until the owner approves a template, set its name in
 * AGREEMENT_RECEIPT_TEMPLATE (its variables are `name`, `version`, `date`) and the receipt goes out through the normal
 * MessagingService; while it is null nothing is sent and the signing audit row says `receipt: pending_template`.
 * Proposed text, NOT submitted to Meta (for the owner to approve):
 *
 *   "Hi {{name}}, you signed the Laboura business agreement (version {{version}}) on {{date}}.
 *    If this was not you, reply NO to this message and we will call you."
 */
export const AGREEMENT_RECEIPT_TEMPLATE: string | null = null;

/** The variables of the receipt, in the words the proposed text uses. */
export function agreementReceiptText(input: { signedName: string; version: string; signedAtIst: string }): { name: string; version: string; date: string } {
  const first = input.signedName.trim().split(/\s+/)[0] ?? input.signedName.trim();
  return { name: first, version: input.version, date: input.signedAtIst };
}
