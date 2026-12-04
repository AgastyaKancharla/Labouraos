import { HttpStatus } from '@nestjs/common';
import { CardPaymentsOffException, cardPaymentsEnabled, realCardGatewayConfigured } from './card-payments';
import { PaymentService } from './payment.service';
import { BankCollectionProvider } from './bank-collection-provider';
import { UpiCollectionService } from './upi-collection.service';
import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * Owner policy: UPI first, a card only when a card gateway exists (production
 * setup, open question 8). Production starts with CARD_PAYMENTS_ENABLED=false
 * and the pretend gateway; the test server and the automated tests keep the
 * pretend card flow.
 */
describe('Card payments only while a card gateway is set up', () => {
  const webhook = 'w'.repeat(32);
  const keys = { RAZORPAY_KEY_ID: 'rzp_test_key', RAZORPAY_KEY_SECRET: 'rzp_test_secret', RAZORPAY_WEBHOOK_SECRET: webhook };

  it('production config (CARD_PAYMENTS_ENABLED=false) never offers a card, even with a gateway', () => {
    expect(cardPaymentsEnabled({ NODE_ENV: 'production', LABOURA_SETUP: 'live', CARD_PAYMENTS_ENABLED: 'false', PAYMENT_PROVIDER_MODE: 'mock' })).toBe(false);
    expect(cardPaymentsEnabled({ NODE_ENV: 'production', CARD_PAYMENTS_ENABLED: 'false', PAYMENT_PROVIDER_MODE: 'razorpay', ...keys })).toBe(false);
    expect(cardPaymentsEnabled({ CARD_PAYMENTS_ENABLED: 'off' })).toBe(false);
  });

  it('the live setup never offers the pretend gateway, even when the flag is on', () => {
    expect(cardPaymentsEnabled({ NODE_ENV: 'production', LABOURA_SETUP: 'live', CARD_PAYMENTS_ENABLED: 'true', PAYMENT_PROVIDER_MODE: 'mock' })).toBe(false);
    // A real gateway with only one key is not set up either.
    expect(cardPaymentsEnabled({ NODE_ENV: 'production', LABOURA_SETUP: 'live', CARD_PAYMENTS_ENABLED: 'true', PAYMENT_PROVIDER_MODE: 'real', RAZORPAY_KEY_ID: 'k', RAZORPAY_WEBHOOK_SECRET: webhook })).toBe(false);
    expect(cardPaymentsEnabled({ NODE_ENV: 'production', LABOURA_SETUP: 'live', CARD_PAYMENTS_ENABLED: 'true', PAYMENT_PROVIDER_MODE: 'real', ...keys })).toBe(true);
  });

  it('the test server (CARD_PAYMENTS_ENABLED=true, pretend gateway) keeps the card', () => {
    expect(cardPaymentsEnabled({ NODE_ENV: 'production', LABOURA_SETUP: 'test', CARD_PAYMENTS_ENABLED: 'true', PAYMENT_PROVIDER_MODE: 'mock' })).toBe(true);
  });

  it('unset: on with a real gateway; with the pretend one only outside production (development and the automated tests)', () => {
    expect(cardPaymentsEnabled({ NODE_ENV: 'test' })).toBe(true);
    expect(cardPaymentsEnabled({})).toBe(true);
    expect(cardPaymentsEnabled({ NODE_ENV: 'production' })).toBe(false);
    expect(cardPaymentsEnabled({ NODE_ENV: 'production', PAYMENT_PROVIDER_MODE: 'razorpay', ...keys })).toBe(true);
    expect(realCardGatewayConfigured({ PAYMENT_PROVIDER_MODE: 'mock', ...keys })).toBe(false);
    expect(realCardGatewayConfigured({ PAYMENT_PROVIDER: 'real', ...keys })).toBe(true);
  });

  it('no card without a webhook secret the gateway provider accepts (else every "paid" report is refused)', () => {
    const live = { NODE_ENV: 'production', LABOURA_SETUP: 'live', CARD_PAYMENTS_ENABLED: 'true', PAYMENT_PROVIDER_MODE: 'razorpay', RAZORPAY_KEY_ID: 'k', RAZORPAY_KEY_SECRET: 's' };
    expect(cardPaymentsEnabled(live)).toBe(false);
    expect(cardPaymentsEnabled({ ...live, RAZORPAY_WEBHOOK_SECRET: 'too-short' })).toBe(false);
    expect(cardPaymentsEnabled({ ...live, RAZORPAY_WEBHOOK_SECRET: webhook })).toBe(true);
    expect(cardPaymentsEnabled({ ...live, PAYMENT_WEBHOOK_SECRET: webhook })).toBe(true);
    // The same order as RealPaymentProvider: PAYMENT_WEBHOOK_SECRET first, even when it is the short one.
    expect(cardPaymentsEnabled({ ...live, PAYMENT_WEBHOOK_SECRET: 'short', RAZORPAY_WEBHOOK_SECRET: webhook })).toBe(false);
  });

  describe('while off', () => {
    const saved = { ...process.env };
    beforeEach(() => {
      process.env.CARD_PAYMENTS_ENABLED = 'false';
    });
    afterEach(() => {
      process.env = { ...saved };
    });

    it('the card start answers a clear 409 and never asks the gateway for a link', async () => {
      const findUnique = jest.fn();
      const createCharge = jest.fn();
      const service = new PaymentService({ payment: { findUnique } } as never, {} as never, {} as never, { createCharge } as never, {} as never, {} as never, {} as never, {} as never);
      let error: unknown;
      try {
        await service.payByCard('PAY-00001-abcd1234');
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(CardPaymentsOffException);
      expect((error as CardPaymentsOffException).getStatus()).toBe(HttpStatus.CONFLICT);
      expect((error as CardPaymentsOffException).getResponse()).toEqual({
        statusCode: 409, code: 'CARD_PAYMENTS_OFF', message: 'Card payments are not available. Please pay by UPI.',
      });
      expect(findUnique).not.toHaveBeenCalled();
      expect(createCharge).not.toHaveBeenCalled();
    });

    it('a card offered by a bank API is dropped from the pay page; netbanking stays', async () => {
      process.env.COMPANY_UPI_VPA = 'laboura@bank';
      process.env.COMPANY_UPI_PAYEE_NAME = 'Laboura Staffing';
      const payment = {
        id: 'payment-1', code: 'PAY-00042', type: 'placement_fee', amount: 49900, expectedAmountPaise: 49900, status: 'pending',
        method: 'upi_direct', upiReference: 'PAY-00042-12ab34cd', subjectType: 'business', subjectId: 'b-1', jobSeekerId: null,
      };
      const prisma = {} as unknown as PrismaService;
      const bank: BankCollectionProvider = {
        name: 'future-bank',
        confirmsAutomatically: false,
        extraMethods: jest.fn().mockResolvedValue([
          { kind: 'card', label: 'Pay by card', startUrl: 'https://bank.example/card' },
          { kind: 'netbanking', label: 'Netbanking', startUrl: 'https://bank.example/nb' },
        ]),
      } as unknown as BankCollectionProvider;
      const upi = new UpiCollectionService(prisma, {} as never, {} as never, undefined, undefined, bank);
      const page = await upi.paymentPageFor(payment as never);
      expect(page.cardPayments).toBe(false);
      expect(page.extraMethods).toEqual([{ kind: 'netbanking', label: 'Netbanking', startUrl: 'https://bank.example/nb' }]);
    });
  });
});
