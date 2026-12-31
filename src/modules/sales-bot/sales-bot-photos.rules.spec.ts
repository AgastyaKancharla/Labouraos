import { BadRequestException } from '@nestjs/common';
import { MAX_PHOTO_BYTES, PHOTO_SCHEMA, asksSomething, nameOnly, needsFinanceWords, parseReceived, payeeIsUs, readPhotoAnswer, readablePhoto, warningsOf, warningsOfReading } from './sales-bot-photos.rules';
import { isPhotoGotText, photoGotText, recentLanguage } from './sales-bot-prompt';
import { replyProblem } from './sales-bot.rules';

const now = new Date('2026-12-29T10:00:00.000Z');
const answer = (more: Record<string, unknown> = {}) => ({ isPayment: true, status: 'success', amountRupees: '99', utr: '431212008877', upiLast4: '8877', payerName: 'RAVI K', payeeName: 'LABOURA PRIVATE LIMITED', paidAt: '2026-12-29T14:02+05:30', app: 'PhonePe', ...more });

describe('payment photos, the rules (owner, 29 Dec 2026)', () => {
  it('reads a good payment screen', () => {
    expect(readPhotoAnswer(answer(), now)).toEqual({
      isPayment: true, status: 'success', amountPaise: 9900, utr: '431212008877', utrLast4: '8877', payerName: 'RAVI K', payeeName: 'LABOURA PRIVATE LIMITED', paidAt: new Date('2026-12-29T08:32:00.000Z'), app: 'PhonePe', screenShows: null,
    });
  });

  it('a photo that is not a payment gives nothing at all, whatever else the answer holds (an ID card)', () => {
    expect(readPhotoAnswer(answer({ isPayment: false }), now)).toEqual({ isPayment: false, status: 'unknown', amountPaise: null, utr: null, utrLast4: null, payerName: null, payeeName: null, paidAt: null, app: null, screenShows: null });
  });

  it.each([
    ['11 digits', { utr: '43121200887', upiLast4: '' }, null, null],
    ['13 digits', { utr: '4312120088771', upiLast4: '' }, null, null],
    ['an app ID with letters, and the last 4', { utr: 'T2512291402', upiLast4: '8877' }, null, '8877'],
    ['spaces between the digits', { utr: '4312 1200 8877', upiLast4: '' }, '431212008877', '8877'],
    ['three last digits', { utr: '', upiLast4: '877' }, null, null],
  ])('the UPI number: %s', (_label, more, utr, utrLast4) => {
    expect(readPhotoAnswer(answer(more), now)).toMatchObject({ utr, utrLast4 });
  });

  it.each([['₹1,499.50', 149950], ['99.5', 9950], ['', null], ['0', null], ['ninety nine', null], ['250000', null], ['-99', null]])('the amount %s', (amountRupees, amountPaise) => {
    expect(readPhotoAnswer(answer({ amountRupees }), now)).toMatchObject({ amountPaise });
  });

  it.each([['2026-12-28', '2026-12-28T06:30:00.000Z'], ['', null], ['yesterday', null], ['2027-03-01', null], ['2020-01-01', null], ['2026-02-31', null]])('the date %s', (paidAt, iso) => {
    expect(readPhotoAnswer(answer({ paidAt }), now)?.paidAt?.toISOString() ?? null).toBe(iso);
  });

  it('an answer without the shape cannot be used', () => {
    for (const raw of [null, 'x', {}, { isPayment: 'yes' }]) expect(readPhotoAnswer(raw, now)).toBeNull();
    expect(PHOTO_SCHEMA.required).toEqual(Object.keys(PHOTO_SCHEMA.properties));
  });

  it('a name never carries a phone number or a UPI ID', () => {
    expect(nameOnly('Ravi 9876543210')).toBe('Ravi');
    expect(nameOnly('9876543210@ybl')).toBeNull();
    expect(nameOnly('+91 98765 43210')).toBeNull();
    expect(nameOnly('ರವಿ ಕುಮಾರ್')).toBe('ರವಿ ಕುಮಾರ್');
  });

  it('only small JPEG, PNG and WebP photos are sent', () => {
    const data = Buffer.from('x');
    expect(readablePhoto({ contentType: 'image/jpeg; charset=binary', data })).toBe('image/jpeg');
    expect(readablePhoto({ contentType: 'image/webp', data })).toBe('image/webp');
    expect(readablePhoto({ contentType: 'image/gif', data })).toBeNull();
    expect(readablePhoto({ contentType: 'application/pdf', data })).toBeNull();
    expect(readablePhoto({ contentType: 'image/png', data: Buffer.alloc(0) })).toBeNull();
    expect(readablePhoto({ contentType: 'image/png', data: Buffer.alloc(MAX_PHOTO_BYTES + 1) })).toBeNull();
  });

  it('knows our own name loosely', () => {
    const names = ['Laboura Private Limited', 'LPL Staffing Pvt Ltd'];
    for (const ours of ['LABOURA PRIVATE LIMITED', 'Laboura Pvt', 'laboura', 'LPL STAFFING PVT', 'M/s Laboura']) expect(payeeIsUs(ours, names)).toBe(true);
    for (const other of ['Ravi Kumar', 'Labour Office', 'LPL']) expect(payeeIsUs(other, names)).toBe(false);
  });

  it('warns the CEO of each thing by itself, and of nothing on a good photo', () => {
    const good = { photoWarnings: [], amountPaise: 9900, expectedPaise: 9900, payeeName: 'LABOURA', companyNames: [], utr: '431212008877', utrUsedByOther: false, paidAt: now, askedAt: now };
    expect(warningsOf(good)).toEqual([]);
    expect(warningsOf({ ...good, amountPaise: 9800 })).toEqual(['amount_differs']);
    expect(warningsOf({ ...good, payeeName: 'Ravi Stores' })).toEqual(['payee_not_laboura']);
    expect(warningsOf({ ...good, payeeName: null, amountPaise: null, paidAt: null })).toEqual([]);
    expect(warningsOf({ ...good, utr: null })).toEqual(['no_utr']);
    expect(warningsOf({ ...good, utrUsedByOther: true })).toEqual(['utr_used_by_other']);
    expect(warningsOf({ ...good, paidAt: new Date(now.getTime() - 25 * 3600_000) })).toEqual(['old_date']);
    expect(warningsOf({ ...good, paidAt: new Date(now.getTime() - 23 * 3600_000) })).toEqual([]);
    for (const status of ['pending', 'failed', 'unknown']) expect(warningsOf({ ...good, photoWarnings: warningsOfReading(readPhotoAnswer(answer({ status }), now)!) })).toEqual(['not_success']);
  });

  it('the CEO must give all three as his bank shows them', () => {
    const body = { utr: '4312 1200 8877', amountPaise: 9900, receivedAt: '2026-12-29' };
    expect(parseReceived(body, now)).toEqual({ utr: '431212008877', amountPaise: 9900, receivedAt: '2026-12-29' });
    for (const wrong of [{ utr: '8877' }, { amountPaise: 99.5 }, { amountPaise: 0 }, { amountPaise: '9900' }, { receivedAt: '' }, { receivedAt: '29/12/2026' }, { receivedAt: '2026-12-30' }, { receivedAt: '2024-01-01' }]) {
      expect(() => parseReceived({ ...body, ...wrong }, now)).toThrow(BadRequestException);
    }
    expect(() => parseReceived(undefined, now)).toThrow(BadRequestException);
    expect(needsFinanceWords('utr_two_people')).toContain('another person');
    expect(needsFinanceWords(null)).toContain('Finance');
  });

  it('"paid" beside the photo needs no answer of its own, a question does', () => {
    expect(asksSomething('paid sir')).toBe(false);
    expect(asksSomething('')).toBe(false);
    expect(asksSomething('paid. when is the interview?')).toBe(true);
    expect(asksSomething('i paid now please tell me what is next')).toBe(true);
  });

  it('the thank-you is the owner\'s own words, is known again in every language, and never says the money came', () => {
    expect(photoGotText('Ravi', 'en')).toBe('Hi Ravi, thank you. We got your payment photo. We are checking it with our bank, and your receipt will come here on WhatsApp once it is confirmed. - Laboura');
    expect(photoGotText(null, 'en')).toMatch(/^Hi, thank you\./);
    for (const language of ['en', 'kn', 'hi'] as const) {
      expect(isPhotoGotText(photoGotText('Ravi', language))).toBe(true);
      expect(photoGotText('Ravi', language)).toContain('Ravi');
      expect(replyProblem({ messages: [photoGotText('Ravi', language)], vacancyCode: '' }, { prices: [], known: '', vacancyCodes: [], paid: false, ownPhone: '' })).toBeNull();
    }
    expect(isPhotoGotText('Which work?')).toBe(false);
    expect(replyProblem({ messages: ['We got your payment.'], vacancyCode: '' }, { prices: [], known: '', vacancyCodes: [], paid: false, ownPhone: '' })).not.toBeNull();
  });

  it('the language is the one of their last five messages, not of one old word', () => {
    expect(recentLanguage(['ನಮಸ್ಕಾರ', 'hi', 'driver', 'Jayanagar', '4 years', 'ok send'])).toBe('en');
    expect(recentLanguage(['hi', 'ಕೆಲಸ ಬೇಕು'])).toBe('kn');
    expect(recentLanguage(['मुझे काम चाहिए', '1', '2', '3', '4', '5'])).toBe('hi');
    expect(recentLanguage([])).toBe('en');
  });
});
