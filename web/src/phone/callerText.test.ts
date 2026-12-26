import { describe, expect, it } from 'vitest';
import { callerText } from './BrowserPhone';
import { en } from '../i18n/en';
import { interpolate } from '../i18n/I18nProvider';
import type { CallContext } from './phone';

const t = ((key: keyof typeof en, vars?: Record<string, string | number>) => interpolate(en[key], vars)) as Parameters<typeof callerText>[1];
const ctx = (over: Partial<CallContext>): CallContext => ({ direction: 'inbound', callRecordId: null, callbackTaskId: null, startedAt: null, subject: null, ...over });
const subject = (over: Partial<NonNullable<CallContext['subject']>>) => ({ type: null, code: null, name: null, last4: null, number: null, ...over });

describe('the phone bar says who is calling (owner, 26 Dec 2026)', () => {
  it('a number we have no record of: "Incoming call · 98765 43210", never "Unknown caller"', () => {
    expect(callerText(ctx({ subject: subject({ number: '98765 43210' }) }), t)).toBe('Incoming call · 98765 43210');
  });

  it('writes the number in the staff format whatever way it came', () => {
    expect(callerText(ctx({ subject: subject({ number: '+919876543210' }) }), t)).toBe('Incoming call · 98765 43210');
  });

  it('"Unknown caller" only when truly nothing about the number is known; last 4 digits alone keep their own wording', () => {
    expect(callerText(ctx({ subject: null }), t)).toBe('Unknown caller');
    expect(callerText(ctx({ subject: subject({}) }), t)).toBe('Unknown caller');
    expect(callerText(ctx({ subject: subject({ last4: '4321' }) }), t)).toBe('Unknown caller ••4321');
  });

  it('a saved person is still named, with the number; an outgoing call to a new number says so', () => {
    expect(callerText(ctx({ subject: subject({ type: 'job_seeker', code: 'JS-00012', name: 'Asha Rao', number: '98765 43210' }) }), t)).toBe('Asha Rao · JS-00012 · 98765 43210');
    expect(callerText(ctx({ subject: subject({ code: 'BZ-00004', number: '98765 43210' }) }), t)).toBe('BZ-00004 · 98765 43210');
    expect(callerText(ctx({ direction: 'outbound', subject: subject({ number: '98765 43210' }) }), t)).toBe('New number 98765 43210');
    expect(callerText(ctx({ direction: 'outbound', subject: null }), t)).toBeNull();
  });
});
