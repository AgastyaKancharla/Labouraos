import { describe, expect, it } from 'vitest';
import { pickNumber } from './pickNumber';

/** The same cases as src/modules/extra-number/extra-number.rules.spec.ts: the two sides must agree. */
describe('pickNumber (owner, 21 Dec 2026)', () => {
  const main = '+919800000001';
  const wa = '+919800000002';
  const x = (id: string, phone: string, useFor: string | null) => ({ id, name: id, phone, useFor });

  it('WhatsApp: a number marked whatsapp or both, else the WhatsApp number, else the main number', () => {
    expect(pickNumber({ mainPhone: main, extras: [x('a', '+919800000003', 'whatsapp')] }, 'whatsapp').auto.id).toBe('a');
    expect(pickNumber({ mainPhone: main, extras: [x('a', '+919800000003', 'both')] }, 'whatsapp').auto.id).toBe('a');
    expect(pickNumber({ mainPhone: main, whatsappPhone: wa, extras: [x('a', '+919800000003', 'calls')] }, 'whatsapp').auto).toMatchObject({ kind: 'whatsapp', phone: wa });
    expect(pickNumber({ mainPhone: main, extras: [] }, 'whatsapp').auto).toMatchObject({ kind: 'main', phone: main });
    expect(pickNumber({ mainPhone: main, whatsappPhone: main, extras: [] }, 'whatsapp').choices).toHaveLength(1);
  });

  it('Call: a number marked calls or both, else the main number (the WhatsApp number is never used for a call by itself)', () => {
    expect(pickNumber({ mainPhone: main, whatsappPhone: wa, extras: [x('a', '+919800000003', 'calls')] }, 'call').auto.id).toBe('a');
    expect(pickNumber({ mainPhone: main, extras: [x('a', '+919800000003', 'both')] }, 'call').auto.id).toBe('a');
    expect(pickNumber({ mainPhone: main, whatsappPhone: wa, extras: [x('a', '+919800000003', 'whatsapp')] }, 'call').auto.kind).toBe('main');
    expect(pickNumber({ mainPhone: main, whatsappPhone: wa, extras: [] }, 'call').choices.map((c) => c.phone)).toEqual([main]);
  });

  it('the picker has choices only when there is more than one different number', () => {
    expect(pickNumber({ mainPhone: main, extras: [] }, 'call').choices).toHaveLength(1);
    expect(pickNumber({ mainPhone: main, extras: [x('a', '+919800000003', null)] }, 'call').choices).toHaveLength(2);
    expect(pickNumber({ mainPhone: main, extras: [x('a', main, null)] }, 'call').choices).toHaveLength(1);
    expect(pickNumber({ mainPhone: main, whatsappPhone: wa, extras: [x('a', '+919800000003', null)] }, 'whatsapp').choices).toHaveLength(3);
  });

  it('the first marked number wins when two are marked', () => {
    const r = pickNumber({ mainPhone: main, extras: [x('a', '+919800000003', 'whatsapp'), x('b', '+919800000004', 'both')] }, 'whatsapp');
    expect(r.auto.id).toBe('a');
  });
});
