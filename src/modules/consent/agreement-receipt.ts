/**
 * The message after a business owner signs the agreement (owner, 29 Dec 2026: a business that finished signing heard nothing):
 * what was signed, what happens next, and "reply NO if this was not you" (owner decision, 13 Dec 2026, for signing without a
 * code). Its text is in src/modules/message/whatsapp-templates.ts. Not approved by Meta yet: until it is, it goes only as a
 * chat message inside the open 24-hour window (MessagingService.sendChatFirst).
 */
export const AGREEMENT_RECEIPT_TEMPLATE = 'agreement_signed_receipt';

export function agreementReceiptText(input: { signedName: string; businessName: string; code: string; signedAtIst: string }): { firstName: string; businessName: string; code: string; date: string } {
  return { firstName: input.signedName.trim().split(/\s+/)[0] || 'there', businessName: input.businessName, code: input.code, date: input.signedAtIst };
}
