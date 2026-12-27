import { HttpStatus } from '@nestjs/common';
import { APP_UPI_PAYMENT_SWITCH } from '../runtime-switch/runtime-switch.keys';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from './customer-auth.errors';

/**
 * Paying by UPI inside the Laboura app (switch `app_upi_payment`, off by default; docs/customer-app-api.md §25).
 *
 * The switch decides only what the APP may ask for: its own first-hire routes, and the payment step of a link the app
 * opened for the signed-in person. Links staff send, the web pages behind them and staff's own buttons never read it.
 * It changes no amount, GST, refund rule or clock. Anything unclear (no switch service, a failed read) means off.
 */

type Switches = { isOn(key: string): Promise<boolean> } | null | undefined;

/** The company UPI ID and payee name are set, so a request can be made at all (UpiCollectionService.getConfiguration). */
function upiConfigured(): boolean {
  return Boolean(process.env.COMPANY_UPI_VPA?.trim() && process.env.COMPANY_UPI_PAYEE_NAME?.trim());
}

/** May the app ask for a payment now? `appPayments` in GET /config is this answer. */
export async function appPaymentsOn(switches: Switches): Promise<boolean> {
  if (!switches || !upiConfigured()) return false;
  return switches.isOn(APP_UPI_PAYMENT_SWITCH).catch(() => false);
}

export const APP_PAYMENTS_OFF_MESSAGE = 'Paying in the Laboura app is not open yet. Nothing was charged.';

/** Refuses the app's own payment call while the switch is off: 409 PAYMENTS_OFF, nothing is written. */
export async function assertAppPaymentsOn(switches: Switches): Promise<void> {
  if (await appPaymentsOn(switches)) return;
  throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.PAYMENTS_OFF, APP_PAYMENTS_OFF_MESSAGE);
}

/** A link the app opened for the signed-in person (POST /me/profiles/:id/links): never sent to anyone. */
export function isAppIssuedLink(metadata: unknown): boolean {
  const issuedTo = metadata && typeof metadata === 'object' ? (metadata as { issuedTo?: unknown }).issuedTo : null;
  return typeof issuedTo === 'string' && issuedTo.startsWith('customer:');
}

/** The payment step of a link: refused while the switch is off only when the app opened that link. */
export async function assertLinkMayAskPayment(metadata: unknown, switches: Switches): Promise<void> {
  if (isAppIssuedLink(metadata)) await assertAppPaymentsOn(switches);
}
