import { ApiError, networkError } from '@/api/errors';
import type { Journey, JourneyEntry } from '@/api/types';
import { jsHome, runningJsHome } from '@/test/fixtures';
import { addressOf, businessOf, directionsUrl, leftWords, newestFirst, noBody, openOffers, replyError, salaryWords, statusOf, stepsLeft, timeChangeError, titleOf, upcomingInterviews, waitingOf, warningBody, whenIst } from './journeyParts';

/** One step of a made-up journey (no real person or business). */
const entry = (over: Partial<JourneyEntry> & Pick<JourneyEntry, 'id' | 'kind'>): JourneyEntry => ({
  at: '2026-12-05T06:00:00Z', trade: 'Housekeeping', area: 'BTM Layout', salaryMinPaise: 1_700_000, salaryMaxPaise: 1_900_000, salaryPeriod: 'monthly',
  startsAt: null, replyDueAt: null, businessName: null, address: null, latitude: null, longitude: null, result: null, resultReason: null,
  selectedSalaryPaise: null, joiningDate: null, hit: false, interviewId: null, canReply: false, canAskTimeChange: false, timeChangeRequested: false,
  cancelReason: null, newStartsAt: null, ...over,
});

const journey = (entries: JourneyEntry[]): Journey => ({ guarantee: null, counts: { shared: 0, offers: 0, interviews: 0, hits: 0, hitsMax: 3 }, entries, hits: [] });

/** The app's own English, enough for these checks. */
const t = (key: string): string => (key === 'common.networkError' ? 'Could not reach Laboura. Check your internet and try again.' : 'Something went wrong. Please try again.');

describe('the words of a journey (journeyParts)', () => {
  it('writes times in India time, 12-hour', () => {
    expect(whenIst('2026-12-28T05:30:00.000Z')).toBe('Mon 28 Dec, 11:00 AM');
    expect(whenIst('2026-12-28T12:45:00.000Z')).toBe('Mon 28 Dec, 6:15 PM');
  });

  it('writes the salary the server sent, and nothing when it sent none', () => {
    expect(salaryWords(entry({ id: 'a', kind: 'offer' }))).toBe('₹17,000 – ₹19,000 a month');
    expect(salaryWords(entry({ id: 'a', kind: 'offer', salaryMaxPaise: 1_700_000 }))).toBe('₹17,000 a month');
    expect(salaryWords(entry({ id: 'a', kind: 'offer', salaryMinPaise: 70_000, salaryMaxPaise: null, salaryPeriod: 'daily' }))).toBe('₹700 a day');
    expect(salaryWords(entry({ id: 'a', kind: 'offer', salaryMinPaise: null, salaryMaxPaise: null }))).toBeNull();
  });

  it('counts down to a time and stops once it has passed', () => {
    const now = Date.parse('2026-12-25T06:00:00Z');
    expect(leftWords('2026-12-25T06:20:00Z', now)).toBe('in 20 min');
    expect(leftWords('2026-12-25T07:30:00Z', now)).toBe('in 1 hour');
    expect(leftWords('2026-12-25T09:30:00Z', now)).toBe('in 3 hours');
    expect(leftWords('2026-12-28T06:00:00Z', now)).toBe('in 3 days');
    expect(leftWords('2026-12-25T05:00:00Z', now)).toBeNull();
    expect(leftWords(null, now)).toBeNull();
  });

  it('never names the business or its address before the interview is booked', () => {
    for (const kind of ['shared', 'offer', 'offer_declined', 'offer_no_reply'] as const) {
      const e = entry({ id: 'x', kind, businessName: 'Secret Shop', address: '5 Hidden Road', latitude: 12.9, longitude: 77.6 });
      expect(businessOf(e)).toBeNull();
      expect(addressOf(e)).toBeNull();
      expect(directionsUrl(e)).toBeNull();
      expect(titleOf(e)).not.toMatch(/Secret Shop/);
    }
    const booked = entry({ id: 'b', kind: 'interview_booked', businessName: 'Test Tiffins', address: '12 Test Road' });
    expect(businessOf(booked)).toBe('Test Tiffins');
    expect(addressOf(booked)).toBe('12 Test Road');
    expect(titleOf(booked)).toBe('Interview booked at Test Tiffins');
  });

  it('gives directions only from what the server sent: the pin, else the address, never for a phone interview', () => {
    expect(directionsUrl(entry({ id: 'b', kind: 'interview_booked', latitude: 12.9, longitude: 77.6, address: '12 Test Road' }))).toBe('https://www.google.com/maps/dir/?api=1&destination=12.9,77.6');
    expect(directionsUrl(entry({ id: 'b', kind: 'interview_booked', address: '12 Test Road' }))).toBe('https://www.google.com/maps/dir/?api=1&destination=12%20Test%20Road');
    expect(directionsUrl(entry({ id: 'b', kind: 'interview_booked' }))).toBeNull();
    expect(directionsUrl(entry({ id: 'b', kind: 'interview_booked', latitude: 12.9, longitude: 77.6, interviewType: 'phone' }))).toBeNull();
  });

  it('names each step in plain words', () => {
    expect(titleOf(entry({ id: 's', kind: 'shared' }))).toBe('Your profile was sent to a business for Housekeeping in BTM Layout');
    expect(titleOf(entry({ id: 'o', kind: 'offer', area: null }))).toBe('Interview offer: Housekeeping');
    expect(titleOf(entry({ id: 'd', kind: 'offer_declined' }))).toBe('You said no to an offer for Housekeeping');
    expect(titleOf(entry({ id: 'n', kind: 'offer_no_reply', trade: null }))).toBe('You did not reply in time to an offer for a job');
    expect(titleOf(entry({ id: 'b', kind: 'interview_booked' }))).toBe('Interview booked for Housekeeping');
    expect(titleOf(entry({ id: 'r', kind: 'interview_done', result: 'selected', businessName: 'Test Tiffins' }))).toBe('Selected at Test Tiffins');
    expect(titleOf(entry({ id: 'r', kind: 'interview_done', result: 'not_selected', businessName: 'Test Tiffins' }))).toBe('Not selected at Test Tiffins');
    expect(titleOf(entry({ id: 'm', kind: 'interview_missed', businessName: 'Test Tiffins' }))).toBe('You did not go to the interview at Test Tiffins');
    expect(titleOf(entry({ id: 'j', kind: 'joined', businessName: 'Test Tiffins' }))).toBe('You joined Test Tiffins');
    expect(statusOf(entry({ id: 'o', kind: 'offer', canReply: true }))).toEqual({ label: 'Waiting for your answer', tone: 'orange' });
    expect(statusOf(entry({ id: 'm', kind: 'interview_missed' }))).toEqual({ label: 'Missed', tone: 'red' });
  });

  it('picks the open offers, the interviews ahead (next first) and puts every step newest first', () => {
    const now = Date.parse('2026-12-25T06:00:00Z');
    const all = journey([
      entry({ id: 'old', kind: 'shared', at: '2026-12-01T06:00:00Z' }),
      entry({ id: 'open', kind: 'offer', at: '2026-12-20T06:00:00Z', canReply: true, interviewId: 'iv-2' }),
      entry({ id: 'closed', kind: 'offer', at: '2026-12-10T06:00:00Z', canReply: false, interviewId: 'iv-3' }),
      entry({ id: 'later', kind: 'interview_booked', at: '2026-12-21T06:00:00Z', startsAt: '2026-12-30T06:00:00Z' }),
      entry({ id: 'sooner', kind: 'interview_booked', at: '2026-12-22T06:00:00Z', startsAt: '2026-12-26T06:00:00Z' }),
      entry({ id: 'gone', kind: 'interview_booked', at: '2026-12-11T06:00:00Z', startsAt: '2026-12-12T06:00:00Z' }),
    ]);
    expect(openOffers(all).map((e) => e.id)).toEqual(['open']);
    expect(upcomingInterviews(all, now).map((e) => e.id)).toEqual(['sooner', 'later']);
    expect(newestFirst(all.entries).map((e) => e.id)).toEqual(['sooner', 'later', 'open', 'gone', 'closed', 'old']);
  });

  it('says which sign-up steps the server still waits for', () => {
    expect(stepsLeft(jsHome())).toEqual(['permission', 'photo', 'fee', 'ID check']);
    expect(stepsLeft(runningJsHome())).toEqual([]);
    const waiting = waitingOf(jsHome());
    expect(waiting?.title).toBe('Interview offers start after your sign-up is complete');
    expect(waiting?.body).toBe("Still to do: permission, photo, fee, ID check. Go to Home to do your permission, photo and ID check. Laboura's team will tell you how to pay the fee.");
    expect(waitingOf(runningJsHome())).toBeNull();
    expect(waitingOf(null)).toBeNull();
    // A fee the server is still confirming is not asked for again.
    const confirming = waitingOf(runningJsHome({ steps: { phone: 'done', profile: 'done', consent: 'done', selfie: 'done', idCheck: 'done', payment: 'in_progress' }, payment: { status: 'confirming', amountPaise: 49_900 } }));
    expect(confirming?.body).toMatch(/Still to do: fee \(being confirmed\)\./);
    expect(confirming?.body).not.toMatch(/Paying in this app/);
    const paused = waitingOf(runningJsHome({ guarantee: { status: 'deactivated', day: null, totalDays: 30, endsOn: null, hits: 3, maxHits: 3 } }));
    expect(paused?.title).toBe('Your profile is paused');
    // Paying switched on by the server: nothing says "coming soon".
    expect(waitingOf(jsHome(), true)?.body).toMatch(/The fee is under Me, My payments\.$/);
    expect(waitingOf(runningJsHome({ guarantee: { status: 'deactivated', day: null, totalDays: 30, endsOn: null, hits: 3, maxHits: 3 } }), true)?.body).toBe('After 3 warnings interview offers stop. To start again, talk to Laboura from Help.');
  });

  it('builds the body of a "no" with only what was chosen', () => {
    expect(noBody(null, false)).toEqual({ answer: 'no' });
    expect(noBody('Too far', false)).toEqual({ answer: 'no', reason: 'Too far' });
    expect(noBody(null, true)).toEqual({ answer: 'no', confirmHit: true });
    expect(noBody('Too far', true)).toEqual({ answer: 'no', reason: 'Too far', confirmHit: true });
  });

  it('says what a "no" costs with the server\'s count, and the refund only as Home reports the fee', () => {
    expect(warningBody({ now: 2, max: 3 }, runningJsHome())).toBe('This offer matches what you asked for. Saying no makes it warning 2 of 3 and ends your ₹499 refund.');
    expect(warningBody({ now: 1, max: 3 }, jsHome())).toBe('This offer matches what you asked for. Saying no makes it warning 1 of 3.');
    expect(warningBody({ now: 1, max: 3 }, null)).toBe('This offer matches what you asked for. Saying no makes it warning 1 of 3 and ends your refund.');
  });

  it('puts a refusal in plain words, never the server\'s own', () => {
    const refused = (code: string) => new ApiError({ status: 409, messages: ['Interview iv-1 is not awaiting a reply (staff text)'], body: { code } });
    expect(replyError(t, refused('NOT_ALLOWED'))).toBe('This offer is no longer waiting for an answer.');
    expect(replyError(t, refused('RECONSENT_REQUIRED'))).toMatch(/terms have changed/);
    expect(replyError(t, refused('UNDER_REVIEW'))).toBe('Our team is checking your details. We will call you.');
    expect(replyError(t, new ApiError({ status: 400, messages: ['Do not write ID or phone numbers here'], body: { code: 'VALIDATION_FAILED', field: 'reason' } }))).toBe('Something went wrong. Please try again.');
    expect(replyError(t, networkError())).toBe('Could not reach Laboura. Check your internet and try again.');
    expect(timeChangeError(t, refused('NOT_ALLOWED'))).toBe('The time of this interview can no longer be changed from here. Talk to Laboura from Help.');
    expect(timeChangeError(t, networkError())).toBe('Could not reach Laboura. Check your internet and try again.');
  });
});
