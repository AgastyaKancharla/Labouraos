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
 *     PAYMENT_PROVIDER_MODE real/razorpay with RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET;
 *   - unset: on with a real gateway (mode and keys); with the pretend gateway only
 *     outside production (local development and the automated tests, which use
 *     the pretend card flow).
 */
export const CARD_PAYMENTS_SETTING = 'CARD_PAYMENTS_ENABLED';

export function realCardGatewayConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  const mode = paymentProviderMode(env).trim().toLowerCase();
  return (mode === 'real' || mode === 'razorpay') && Boolean(env.RAZORPAY_KEY_ID?.trim() && env.RAZORPAY_KEY_SECRET?.trim());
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
