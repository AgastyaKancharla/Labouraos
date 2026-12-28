import { BadRequestException } from '@nestjs/common';
import {
  CONTACT_OUTCOMES,
  CONTACT_OUTCOME_CODES,
  firstOfMonthIst,
  istMonthOf,
  mapOldOutcome,
  outcomeOptions,
  toLegacyCallOutcome,
  validateOutcome,
} from './contact-outcomes';
import { AGENT_OUTCOMES } from '../call/call-outcomes';
import { CONVERSATION_OUTCOMES } from '../whatsapp-inbox/whatsapp-inbox.service';

const NOW = new Date('2026-12-21T05:30:00.000Z'); // 21 Dec 2026, 11:00 IST

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    return ((error as BadRequestException).getResponse() as { code?: string }).code;
  }
  return undefined;
}

describe('Contact outcomes: the one list', () => {
  it('has the ten outcomes in four groups, and the three of a Matches call after them', () => {
    expect(CONTACT_OUTCOME_CODES).toHaveLength(13);
    expect(CONTACT_OUTCOMES.map((o) => o.group)).toEqual(['won', 'won', 'won', 'later', 'later', 'closed', 'closed', 'closed', 'dead', 'dead', 'won', 'later', 'closed']);
    expect(outcomeOptions().outcomes).toHaveLength(10);
    expect(outcomeOptions().matchOutcomes.map((o) => o.code)).toEqual(['said_yes_to_job', 'not_looking_now', 'already_got_job']);
  });

  it('"Not looking now" needs 15, 30 or 60 days', () => {
    expect(codeOf(() => validateOutcome({ outcome: 'not_looking_now' }, NOW))).toBe('DAYS_REQUIRED');
    expect(codeOf(() => validateOutcome({ outcome: 'not_looking_now', days: 20 }, NOW))).toBe('DAYS_REQUIRED');
    expect(validateOutcome({ outcome: 'not_looking_now', days: 15 }, NOW).followUpAt).toEqual(new Date(NOW.getTime() + 15 * 86_400_000));
  });

  it('needs nothing extra for the simple outcomes', () => {
    for (const outcome of ['registered', 'business_lead', 'partner_signed', 'already_registered', 'question_answered', 'no_reply', 'wrong_number_spam']) {
      expect(validateOutcome({ outcome }, NOW)).toMatchObject({ outcome, reasons: [], followUpAt: null, followUpMonth: null });
    }
  });

  it('refuses an unknown outcome', () => {
    expect(codeOf(() => validateOutcome({ outcome: 'maybe' }, NOW))).toBe('OUTCOME_UNKNOWN');
    expect(codeOf(() => validateOutcome({}, NOW))).toBe('OUTCOME_UNKNOWN');
  });

  it('call_back needs a date and time in the future', () => {
    expect(codeOf(() => validateOutcome({ outcome: 'call_back' }, NOW))).toBe('FOLLOW_UP_DATE_REQUIRED');
    expect(codeOf(() => validateOutcome({ outcome: 'call_back', followUpAt: 'tomorrow' }, NOW))).toBe('FOLLOW_UP_DATE_REQUIRED');
    expect(codeOf(() => validateOutcome({ outcome: 'call_back', followUpAt: '2026-12-21T05:00:00.000Z' }, NOW))).toBe('FOLLOW_UP_IN_PAST');
    const ok = validateOutcome({ outcome: 'call_back', followUpAt: '2026-12-22T09:00:00.000Z' }, NOW);
    expect(ok.followUpAt?.toISOString()).toBe('2026-12-22T09:00:00.000Z');
  });

  it('future needs a month after this one; the reason is optional; the 1st of it is when he appears', () => {
    expect(codeOf(() => validateOutcome({ outcome: 'future' }, NOW))).toBe('MONTH_REQUIRED');
    expect(codeOf(() => validateOutcome({ outcome: 'future', month: '2026-12' }, NOW))).toBe('MONTH_IN_PAST');
    expect(codeOf(() => validateOutcome({ outcome: 'future', month: '2026-13' }, NOW))).toBe('MONTH_REQUIRED');
    const ok = validateOutcome({ outcome: 'future', month: '2027-02', reason: 'after exams' }, NOW);
    expect(ok.followUpMonth).toBe('2027-02');
    expect(ok.note).toBe('after exams');
    // 1 Feb 2027 00:00 IST = 31 Jan 18:30 UTC
    expect(ok.followUpAt?.toISOString()).toBe('2027-01-31T18:30:00.000Z');
    expect(validateOutcome({ outcome: 'future', month: '2027-02' }, NOW).note).toBeNull();
  });

  it('not_interested needs at least one known reason; "other" needs a note of 3 to 200 characters', () => {
    expect(codeOf(() => validateOutcome({ outcome: 'not_interested' }, NOW))).toBe('REASON_REQUIRED');
    expect(codeOf(() => validateOutcome({ outcome: 'not_interested', reasons: ['bad_weather'] }, NOW))).toBe('REASON_REQUIRED');
    expect(validateOutcome({ outcome: 'not_interested', reasons: ['fee_too_high', 'found_job', 'fee_too_high'] }, NOW).reasons).toEqual(['fee_too_high', 'found_job']);
    expect(codeOf(() => validateOutcome({ outcome: 'not_interested', reasons: ['other'] }, NOW))).toBe('OTHER_NOTE_REQUIRED');
    expect(codeOf(() => validateOutcome({ outcome: 'not_interested', reasons: ['other'], note: 'ab' }, NOW))).toBe('OTHER_NOTE_REQUIRED');
    expect(codeOf(() => validateOutcome({ outcome: 'not_interested', reasons: ['other'], note: 'x'.repeat(201) }, NOW))).toBe('OTHER_NOTE_REQUIRED');
    const ok = validateOutcome({ outcome: 'not_interested', reasons: ['does_not_trust', 'other'], note: '  wants a friend to check  ' }, NOW);
    expect(ok).toMatchObject({ reasons: ['does_not_trust', 'other'], note: 'wants a friend to check' });
  });

  it('keeps no reasons or note on outcomes that do not take them', () => {
    expect(validateOutcome({ outcome: 'registered', reasons: ['fee_too_high'], note: 'typed' }, NOW)).toMatchObject({ reasons: [], note: null });
  });

  it('maps every old call outcome and every old chat outcome (stored data keeps working)', () => {
    for (const old of AGENT_OUTCOMES) {
      const mapped = mapOldOutcome(old);
      if (old === 'accepted_offer' || old === 'rejected_offer') expect(mapped).toBeNull();
      else expect(CONTACT_OUTCOME_CODES).toContain(mapped);
    }
    for (const old of CONVERSATION_OUTCOMES) expect(CONTACT_OUTCOME_CODES).toContain(mapOldOutcome(old));
    expect(mapOldOutcome('call_booked')).toBe('call_back');
    expect(mapOldOutcome('spam')).toBe('wrong_number_spam');
    expect(mapOldOutcome('wrong_number')).toBe('wrong_number_spam');
    expect(mapOldOutcome('do_not_call')).toBe('wrong_number_spam');
    expect(mapOldOutcome('registered')).toBe('registered');
    expect(mapOldOutcome(null)).toBeNull();
    expect(mapOldOutcome('something_else')).toBeNull();
    // An old value is accepted as the outcome too.
    expect(validateOutcome({ outcome: 'answered_question' }, NOW).outcome).toBe('question_answered');
  });

  it('the new outcomes map to an old call outcome the call logic still understands', () => {
    for (const code of CONTACT_OUTCOME_CODES) expect(AGENT_OUTCOMES).toContain(toLegacyCallOutcome(code));
    expect(toLegacyCallOutcome('call_back')).toBe('callback_requested');
    expect(toLegacyCallOutcome('wrong_number_spam')).toBe('wrong_number');
  });

  it('works out IST months', () => {
    expect(istMonthOf(new Date('2026-12-31T19:00:00.000Z'))).toBe('2027-01'); // 1 Jan 00:30 IST
    expect(firstOfMonthIst('2027-01').toISOString()).toBe('2026-12-31T18:30:00.000Z');
  });
});
