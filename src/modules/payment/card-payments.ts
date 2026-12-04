import { HttpException, HttpStatus } from '@nestjs/common';
import { isLiveSetup } from '../../common/customer-auth/customer-otp-test-mode';
import { paymentProviderMode } from './payment-mode';

/**
 * Card payments (owner policy: UPI first, card only when a card gateway exists;
 * production setup open question 8). The "Pay by card" option and its start
 * route (POST /payments/request/:token/card) exist only while this is true.
 *
 * CARD_PAYMENTS_ENABLED (render.production.yaml: "false"; render.yaml, the test
 * server: "true"):
 *   - "false" (or off/no/0): never;
 *   - "true" (or on/yes/1): on, except that the live setup (LABOURA_SETUP=live)
 *     never offers a card through the pretend gateway: it needs
 *     PAYMENT_PROVIDER_MODE real/razorpay with RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET
 *     and a webhook secret of at least 32 characters (realCardGatewayConfigured);
 *   - unset: on with a real gateway (mode and keys); with the pretend gateway only
 *     outside production (local development and the automated tests, which use
 *     the pretend card flow).
 */
export const CARD_PAYMENTS_SETTING = 'CARD_PAYMENTS_ENABLED';

/** The webhook secret RealPaymentProvider checks card payments with: at least this long, or every event is refused. */
export const MIN_PAYMENT_WEBHOOK_SECRET_LENGTH = 32;

/**
 * A real card gateway: mode real/razorpay, both API keys, and a webhook secret the
 * provider accepts (PAYMENT_WEBHOOK_SECRET, else RAZORPAY_WEBHOOK_SECRET, the same
 * order as RealPaymentProvider; at least 32 characters). Without the secret every
 * "paid" report would be refused and card payments would stay pending.
 */
export function realCardGatewayConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  const mode = paymentProviderMode(env).trim().toLowerCase();
  if (mode !== 'real' && mode !== 'razorpay') return false;
  if (!env.RAZORPAY_KEY_ID?.trim() || !env.RAZORPAY_KEY_SECRET?.trim()) return false;
  const webhookSecret = env.PAYMENT_WEBHOOK_SECRET ?? env.RAZORPAY_WEBHOOK_SECRET ?? '';
  return webhookSecret.length >= MIN_PAYMENT_WEBHOOK_SECRET_LENGTH;
}

export function cardPaymentsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = env[CARD_PAYMENTS_SETTING]?.trim().toLowerCase();
  if (flag === 'false' || flag === 'off' || flag === 'no' || flag === '0') return false;
  const realGateway = realCardGatewayConfigured(env);
  if (flag === 'true' || flag === 'on' || flag === 'yes' || flag === '1') return realGateway || !isLiveSetup(env);
  return realGateway || env.NODE_ENV !== 'production';
}

export const CARD_PAYMENTS_OFF_MESSAGE = 'Card payments are not available. Please pay by UPI.';

/** The card start while card payments are off: a clear 409, never a pretend gateway link. */
export class CardPaymentsOffException extends HttpException {
  constructor() {
    super({ statusCode: HttpStatus.CONFLICT, code: 'CARD_PAYMENTS_OFF', message: CARD_PAYMENTS_OFF_MESSAGE }, HttpStatus.CONFLICT);
  }
}
