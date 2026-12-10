import { createHmac } from 'node:crypto';
import { getJwtSecret } from '../../common/auth/jwt-secret';
import { signExpiringToken, verifyExpiringToken } from '../../common/signed-link-token';
import { INVOICE_LINK_VALID_DAYS } from '../placement/invoice-link';

/**
 * The invoice on a business's own payment (the ₹499 first hire, with or without the guarantee) opens through a
 * signed link, like the placement and no-bypass invoices. Its own signing context: a receipt or placement-invoice
 * token never opens it, and a payment id on its own opens nothing.
 */
const CONTEXT = 'laboura:payment-invoice:v1';

function key(): Buffer {
  return createHmac('sha256', getJwtSecret()).update(CONTEXT).digest();
}

export function paymentInvoiceToken(paymentId: string, now: Date = new Date()): string {
  return signExpiringToken(key(), paymentId, INVOICE_LINK_VALID_DAYS, now);
}

export function isValidPaymentInvoiceToken(paymentId: string, token: unknown, now: Date = new Date()): boolean {
  return verifyExpiringToken(key(), paymentId, token, now);
}

export function paymentInvoicePath(paymentId: string, now: Date = new Date()): string {
  return `/payments/${encodeURIComponent(paymentId)}/invoice?token=${paymentInvoiceToken(paymentId, now)}`;
}
