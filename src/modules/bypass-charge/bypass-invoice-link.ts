import { createHmac } from 'node:crypto';
import { getJwtSecret } from '../../common/auth/jwt-secret';
import { signExpiringToken, verifyExpiringToken } from '../../common/signed-link-token';
import { INVOICE_LINK_VALID_DAYS } from '../placement/invoice-link';

/**
 * A no-bypass charge's invoice opens through a signed link, like a placement invoice (a staff member's browser
 * tab carries no login header). The token is signed with its own context, so a placement invoice token never
 * opens a charge and a charge id on its own opens nothing; it expires after INVOICE_LINK_VALID_DAYS.
 */
const CONTEXT = 'laboura:bypass-charge-invoice:v1';

function key(): Buffer {
  return createHmac('sha256', getJwtSecret()).update(CONTEXT).digest();
}

export function bypassInvoiceToken(chargeId: string, now: Date = new Date()): string {
  return signExpiringToken(key(), chargeId, INVOICE_LINK_VALID_DAYS, now);
}

export function isValidBypassInvoiceToken(chargeId: string, token: unknown, now: Date = new Date()): boolean {
  return verifyExpiringToken(key(), chargeId, token, now);
}

export function bypassInvoicePath(chargeId: string, now: Date = new Date()): string {
  return `/bypass-charges/${encodeURIComponent(chargeId)}/invoice/copy?token=${bypassInvoiceToken(chargeId, now)}`;
}
