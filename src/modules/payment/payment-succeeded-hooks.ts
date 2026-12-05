import { Injectable, Logger } from '@nestjs/common';

type Listener = (paymentId: string, confirmedAt: Date) => Promise<void>;

/**
 * Work that runs after a payment of a given type reached the bank, registered by the module that
 * owns it (the first-hire ₹499 and its guarantee upgrade, 1 Dec 2026) so PaymentService does not
 * depend on it. A listener's failure is logged and never undoes the confirmed payment; each
 * listener is safe to run twice (a repeated webhook).
 */
@Injectable()
export class PaymentSucceededHooks {
  private readonly logger = new Logger(PaymentSucceededHooks.name);
  private readonly listeners = new Map<string, Listener[]>();

  /** Several modules may listen to one type (5 Dec 2026: the vacancy-filled rule beside the fee). */
  on(paymentType: string, run: Listener): void {
    this.listeners.set(paymentType, [...(this.listeners.get(paymentType) ?? []), run]);
  }

  async succeeded(paymentType: string, paymentId: string, confirmedAt: Date): Promise<void> {
    for (const run of this.listeners.get(paymentType) ?? []) {
      try {
        await run(paymentId, confirmedAt);
      } catch (error) {
        this.logger.warn(`After-payment work for ${paymentType} failed: ${(error as Error).message}`);
      }
    }
  }
}
