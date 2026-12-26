import { BadRequestException } from '@nestjs/common';
import { parseProofInput, utrsInChatText } from './payment-proof.rules';

describe('payment proof rules (owner, 28 Dec 2026)', () => {
  const now = new Date('2026-12-28T10:00:00.000Z');

  describe('parseProofInput: what the agent form may hold', () => {
    it('takes the 12 digits (spaces ignored) and works out the last 4 itself', () => {
      const out = parseProofInput({ utr: '4312 1200 8877', payerNameShown: '  RAVI   KUMAR ', amountPaise: 9900, paidAtShown: '2026-12-28T09:30:00.000Z' }, now);
      expect(out).toEqual({ utr: '431212008877', utrLast4: '8877', payerNameShown: 'RAVI KUMAR', amountPaise: 9900, paidAtShown: new Date('2026-12-28T09:30:00.000Z') });
    });

    it('takes only the last 4 digits when that is all that could be read (it has no UTR, so it can never be joined to a bank line)', () => {
      expect(parseProofInput({ utrLast4: '8877' }, now)).toEqual({ utr: null, utrLast4: '8877', payerNameShown: null, amountPaise: null, paidAtShown: null });
    });

    it('refuses a proof with neither the 12 digits nor the last 4', () => {
      expect(() => parseProofInput({ payerNameShown: 'Ravi', amountPaise: 9900 }, now)).toThrow(BadRequestException);
      expect(() => parseProofInput(undefined, now)).toThrow(BadRequestException);
    });

    it.each([
      ['a UTR of 11 digits', { utr: '43121200887' }],
      ['a UTR of 13 digits', { utr: '4312120088771' }],
      ['letters in the UTR', { utr: '43121200887A' }],
      ['last digits of 3', { utrLast4: '887' }],
      ['an amount of 0', { utr: '431212008877', amountPaise: 0 }],
      ['a negative amount', { utr: '431212008877', amountPaise: -9900 }],
      ['a fraction of a paisa', { utr: '431212008877', amountPaise: 99.5 }],
      ['more than ₹1,00,000', { utr: '431212008877', amountPaise: 1_00_001_00 }],
      ['a time in the future', { utr: '431212008877', paidAtShown: '2026-12-31T00:00:00.000Z' }],
      ['a time that is not a time', { utr: '431212008877', paidAtShown: 'yesterday evening' }],
      ['a time over a year old', { utr: '431212008877', paidAtShown: '2025-01-01T00:00:00.000Z' }],
      ['a name of 81 letters', { utr: '431212008877', payerNameShown: 'A'.repeat(81) }],
    ])('refuses %s', (_label, body) => {
      expect(() => parseProofInput(body as Record<string, unknown>, now)).toThrow(BadRequestException);
    });
  });

  describe('utrsInChatText: which numbers a person types in the chat count', () => {
    it('finds one plain 12-digit number', () => {
      expect(utrsInChatText('paid sir, UPI ref 431212008877 please check')).toEqual(['431212008877']);
      expect(utrsInChatText('431212008877')).toEqual(['431212008877']);
    });

    it('lists distinct numbers once each, in order', () => {
      expect(utrsInChatText('431212008877 and again 431212008877 then 512345678901')).toEqual(['431212008877', '512345678901']);
    });

    it('ignores anything that is not exactly 12 digits', () => {
      expect(utrsInChatText('amount 99 paid')).toEqual([]);
      expect(utrsInChatText('phone 9876543210')).toEqual([]);
      expect(utrsInChatText('card 4312120088771234')).toEqual([]);
      expect(utrsInChatText('ref 43121200887')).toEqual([]);
      expect(utrsInChatText('ref 4312 1200 8877')).toEqual([]);
    });

    it('ignores a phone number with 91 in front', () => {
      expect(utrsInChatText('call me 919876543210')).toEqual([]);
      expect(utrsInChatText('919876543210 and 431212008877')).toEqual(['431212008877']);
    });

    it('never reads a message that talks about an ID card (an Aadhaar number is also 12 digits)', () => {
      expect(utrsInChatText('my aadhaar number 234512341234')).toEqual([]);
      expect(utrsInChatText('Aadhar 234512341234')).toEqual([]);
      expect(utrsInChatText('आधार 234512341234')).toEqual([]);
    });

    it('is empty for no text', () => {
      expect(utrsInChatText(null)).toEqual([]);
      expect(utrsInChatText('')).toEqual([]);
    });
  });
});
