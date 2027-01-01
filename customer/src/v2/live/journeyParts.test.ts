import { ApiError, networkError } from '@/api/errors';
import type { Journey, JourneyEntry } from '@/api/types';
import { jsHome, runningJsHome } from '@/test/fixtures';
import { addressOf, businessOf, detailsOf, directionsUrl, jobLine, leftWords, newestFirst, noBody, openOffers, progressOf, replyError, resultDue, salaryWords, statusOf, stepsLeft, subLine, timeChangeError, titleOf, upcomingInterviews, waitingOf, warningBody, whenIst } from './journeyParts';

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

  it('the photo and ID check can be done now; the fee is never among what is left', () => {
    expect(stepsLeft(jsHome())).toEqual(['permission', 'photo', 'ID check']);
    expect(stepsLeft(runningJsHome())).toEqual([]);
    // An ID the team is looking at is done for the person, until another one is asked for.
    const steps = { ...runningJsHome().steps, idCheck: 'in_progress' as const };
    expect(stepsLeft(runningJsHome({ steps, idWaitingForTeamLead: true }))).toEqual([]);
    expect(stepsLeft(runningJsHome({ steps, idWaitingForTeamLead: true, anotherIdRequested: true }))).toEqual(['ID check']);
  });

  it('an empty page is calm on every server: nothing waits for a sign-up step and no fee is named', () => {
    const empty = waitingOf(jsHome());
    expect(empty).toEqual({ paused: false, title: 'No interview yet', body: 'When a business wants to meet you, we show it here first.', checks: 'Your permission, photo and ID check' });
    expect(waitingOf(jsHome(), true).body).toBe('Like a job? Tap Interested. When the business says yes too, you fix the interview here.');
    expect(waitingOf(runningJsHome()).checks).toBeNull();
    expect(waitingOf(null)).toMatchObject({ paused: false, title: 'No interview yet', checks: null });
    for (const home of [jsHome(), runningJsHome(), null]) for (const on of [true, false]) expect(JSON.stringify(waitingOf(home, on))).not.toMatch(/fee|pay|₹|sign-up|still to do/i);
  });

  it('a payment that is really being checked is said, and a paused profile says only how to start again', () => {
    const confirming = waitingOf(runningJsHome({ steps: { phone: 'done', profile: 'done', consent: 'done', selfie: 'done', idCheck: 'done', payment: 'in_progress' }, payment: { status: 'confirming', amountPaise: 49_900 } }));
    expect(confirming.body).toMatch(/Your payment is being checked\. Do not pay again\.$/);
    const paused = waitingOf(jsHome({ guarantee: { status: 'deactivated', day: null, totalDays: 30, endsOn: null, hits: 3, maxHits: 3 } }));
    expect(paused).toEqual({ paused: true, title: 'Your profile is paused', body: 'After 3 warnings interview offers stop. To start again, talk to Laboura from Help.', checks: null });
  });

  it('draws a step from what the server sent: its name, its facts and how far it got', () => {
    const booked = entry({ id: 'b', kind: 'interview_booked', businessName: 'Test Tiffins', startsAt: '2026-12-28T05:30:00Z', interviewType: 'in_person' });
    expect(jobLine(booked)).toBe('Housekeeping · Test Tiffins');
    expect(jobLine(entry({ id: 'o', kind: 'offer', businessName: 'Secret Shop' }))).toBe('Housekeeping');
    expect(subLine(booked)).toBe('BTM Layout · ₹17,000 – ₹19,000 a month · Walk-in');
    expect(progressOf(booked)).toEqual({ done: 2, ended: false });
    expect(progressOf(entry({ id: 'o', kind: 'offer', canReply: true }))).toEqual({ done: 1, ended: false });
    expect(progressOf(entry({ id: 'm', kind: 'interview_missed' }))).toEqual({ done: 2, ended: true });
    expect(progressOf(entry({ id: 'r', kind: 'interview_done', result: 'selected' }))).toEqual({ done: 4, ended: true });
    expect(progressOf(entry({ id: 's', kind: 'shared' }))).toBeNull();
    const start = Date.parse('2026-12-28T05:30:00Z');
    expect(resultDue(booked, start + 3_600_000)).toBe(false);
    expect(resultDue(booked, start + 4 * 3_600_000)).toBe(true);
    expect(resultDue(entry({ id: 'n', kind: 'interview_done' }), start)).toBe(true);
  });

  it('writes under a step only what the server sent for it', () => {
    const running: Journey['guarantee'] = { day: 12, of: 30, startsAt: '2098-12-20T00:00:00Z', endsAt: '2099-01-19T00:00:00Z' };
    expect(detailsOf(entry({ id: 'o', kind: 'offer' }), running)).toEqual([]);
    expect(detailsOf(entry({ id: 'n', kind: 'interview_done', result: 'not_selected', resultReason: 'attitude_problem' }), null)).toEqual(['Not selected this time. This is not a warning.']);
    expect(detailsOf(entry({ id: 'c', kind: 'interview_cancelled', cancelReason: 'offer_not_followed_up' }), running)).toEqual([]);
    expect(detailsOf(entry({ id: 'd', kind: 'offer_declined' }), running)).toEqual(['No warning for this.']);
    expect(detailsOf(entry({ id: 'd', kind: 'offer_declined', hit: true }), running)).toEqual([]);
    // A closed offer has no "Reply by".
    expect(detailsOf(entry({ id: 'o', kind: 'offer', replyDueAt: '2099-01-01T12:00:00Z', canReply: false }), running)).toEqual([]);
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
