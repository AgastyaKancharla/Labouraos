/**
 * Owner, 28 Dec 2026: each money link has its own message. Meta must approve a template first, so a template goes only once
 * its name is listed in WHATSAPP_APPROVED_TEMPLATES (comma separated); until then the approved fallback carries the same
 * link. SMS always uses the fallback (the new names have no DLT template). A chat message inside the 24-hour window needs
 * no approval and uses the new words at once.
 */
export const TEMPLATE_FALLBACKS: Readonly<Record<string, string>> = {
  js_pay_first: 'consent_link',
  js_pay_full: 'consent_link',
  js_consent_link: 'consent_link',
  js_pay_balance: 'payment_request',
  biz_pay_link: 'payment_request',
  payment_active: 'payment_receipt',
};

export function templateApproved(name: string): boolean {
  return (process.env.WHATSAPP_APPROVED_TEMPLATES ?? '').split(',').some((listed) => listed.trim() === name);
}

/** The approved template that goes by WhatsApp when this one may not. */
export function whatsappTemplateFor(name: string): string {
  const fallback = TEMPLATE_FALLBACKS[name];
  return fallback && !templateApproved(name) ? fallback : name;
}
