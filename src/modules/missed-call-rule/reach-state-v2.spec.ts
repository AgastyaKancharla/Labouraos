import { deriveReachV2, inCallPileV2, reopenTime, ReachEvent, StaticScoreFacts } from './reach-state';
import { OFFICE_CLOCK, shiftClock } from './work-clock';
import { isParkCandidate, summariseDryRun, PersonView } from './reach-rule.service';
import { buildChatAliases } from '../telephony/missed-call-insight';
import { lastTen } from '../telephony/missed-call-days';

/**
 * The missed-call rule with the switch on (owner, 27 Dec 2026; design "Missed calls and chats", section 3 and the 21 cases of
 * the PR 2 table). Pure: events in, one reading out. The clock is the company shift of Settings, 9:30 AM to 6:30 PM, Mon-Sat.
 * Week used: Mon 21 Dec 2026 ... Sat 26 Dec, Sun 27 Dec, Mon 28 Dec.
 */
const ist = (s: string) => new Date(`${s.replace(' ', 'T')}:00+05:30`);
const ring = (s: string): ReachEvent => ({ kind: 'ring', at: ist(s) });
const call = (s: string, answered = false, noAnswerOutcome = false): ReachEvent => ({ kind: 'our_call', at: ist(s), answered, noAnswerOutcome });
const live = (s: string): ReachEvent => ({ kind: 'live_call', at: ist(s) });
const staff = (s: string): ReachEvent => ({ kind: 'staff_message', at: ist(s) });
const reply = (s: string): ReachEvent => ({ kind: 'reply', at: ist(s) });
const outcome = (s: string): ReachEvent => ({ kind: 'outcome', at: ist(s) });
const registered = (s: string): ReachEvent => ({ kind: 'registered', at: ist(s) });
const CLOCK = shiftClock('09:30', '18:30');
const NONE: StaticScoreFacts = { registeredWithConsent: false, furtherAlong: false, paidBusinessOrPartner: false };
const PAID: StaticScoreFacts = { registeredWithConsent: true, furtherAlong: true, paidBusinessOrPartner: true };
const read = (events: ReachEvent[], now: string, fixed: StaticScoreFacts = NONE, customer = false) => deriveReachV2(events, ist(now), fixed, { clock: CLOCK, customer });

describe('the 21 cases of the design table (rule on)', () => {
  it('1. missed call with chat reply: ring, we write, they write back = Done, by WhatsApp', () => {
    const r = read([ring('2026-12-22 10:00'), staff('2026-12-22 10:30'), reply('2026-12-22 11:00')], '2026-12-22 15:00');
    expect([r.state, r.reason, r.detail]).toEqual(['done', 'reached_whatsapp', null]);
  });

  it('2. they wrote first and we answered = Done, answered in chat', () => {
    const r = read([ring('2026-12-22 10:00'), reply('2026-12-22 10:05'), staff('2026-12-22 10:40')], '2026-12-22 15:00');
    expect([r.state, r.reason, r.detail]).toEqual(['done', 'reached_whatsapp', 'answered_in_chat']);
  });

  it('3. bot only: Open, held by the chat owner for 4 working hours, then also on the calls list', () => {
    const r = read([ring('2026-12-22 10:00'), reply('2026-12-22 10:05')], '2026-12-22 10:30'); // the bot answered: not an event
    expect([r.state, r.wroteOnWhatsApp]).toEqual(['open', true]);
    const pile = (now: string, wroteAt = '2026-12-22 10:05') =>
      inCallPileV2({ state: 'open', chatOwnerId: 'chat-owner', wroteUnanswered: true, firstWroteAt: ist(wroteAt), ringsAfterOurMessage: 0, askedForCall: false }, ist(now), CLOCK);
    expect(pile('2026-12-22 10:30')).toBe(false);
    expect(pile('2026-12-22 14:04')).toBe(false);
    expect(pile('2026-12-22 14:05')).toBe(true); // 4 working hours after 10:05
    // they wrote at 5 PM: 1.5 h left that day, the other 2.5 h are the next morning from the 9:30 AM opening
    expect(pile('2026-12-23 11:59', '2026-12-22 17:00')).toBe(false);
    expect(pile('2026-12-23 12:00', '2026-12-22 17:00')).toBe(true);
    // nobody holds the chat: the calls team has it at once
    expect(inCallPileV2({ state: 'open', chatOwnerId: null, wroteUnanswered: true, firstWroteAt: ist('2026-12-22 10:05'), ringsAfterOurMessage: 0, askedForCall: false }, ist('2026-12-22 10:10'), CLOCK)).toBe(true);
  });

  it('4. staff message, no reply: waits until the next day, then Open "no reply in 24 h" and one try', () => {
    const events = [ring('2026-12-21 10:00'), staff('2026-12-21 11:00')];
    const waiting = read(events, '2026-12-21 15:00');
    expect([waiting.state, waiting.waitingSince, waiting.reopenAt]).toEqual(['waiting', ist('2026-12-21 11:00'), ist('2026-12-22 11:00')]);
    expect(read(events, '2026-12-22 10:59').state).toBe('waiting');
    const back = read(events, '2026-12-22 11:00');
    expect([back.state, back.noReply24h, back.reopened, back.tries, back.waitingSince]).toEqual(['open', true, true, 1, null]);
  });

  it('5. staff message on Saturday 5 PM, no reply: comes back Monday at the opening, not Sunday', () => {
    const events = [ring('2026-12-26 16:00'), staff('2026-12-26 17:00')];
    expect(reopenTime(ist('2026-12-26 17:00'), CLOCK)).toEqual(ist('2026-12-28 09:30'));
    expect(read(events, '2026-12-27 17:30').state).toBe('waiting'); // Sunday, 24 h are over but the office is closed
    expect(read(events, '2026-12-28 09:29').state).toBe('waiting');
    const back = read(events, '2026-12-28 09:30');
    expect([back.state, back.tries, back.noReply24h]).toEqual(['open', 1, true]);
  });

  it('6. callback answered: Done, by call', () => {
    const r = read([ring('2026-12-22 10:00'), call('2026-12-22 10:05', true)], '2026-12-22 15:00');
    expect([r.state, r.reason]).toEqual(['done', 'reached_call']);
  });

  it('7. callback answered but the agent marks "busy": Tried, not Done', () => {
    const r = read([ring('2026-12-22 10:00'), call('2026-12-22 10:05', true, true)], '2026-12-22 15:00', PAID);
    expect([r.state, r.tries]).toEqual(['tried', 1]);
  });

  it('8. not answered 3 times on 2 days (top lead): Tried 2 of 3, then Closed, could not reach', () => {
    const rings = [ring('2026-12-21 10:00'), ring('2026-12-21 10:05'), ring('2026-12-21 10:10')];
    const tries = [call('2026-12-21 11:00'), call('2026-12-21 15:00'), call('2026-12-22 10:00')];
    const after2 = read([...rings, ...tries.slice(0, 2)], '2026-12-21 16:00');
    expect([after2.state, after2.tries]).toEqual(['tried', 2]);
    const after3 = read([...rings, ...tries], '2026-12-22 10:30');
    expect([after3.state, after3.reason, after3.tries]).toEqual(['closed', 'could_not_reach', 3]);
  });

  it('9. not answered 3 times on the same day (top lead): still Tried, it needs a second day', () => {
    const rings = [ring('2026-12-21 10:00'), ring('2026-12-21 10:05'), ring('2026-12-21 10:10')];
    const r = read([...rings, call('2026-12-21 11:00'), call('2026-12-21 14:00'), call('2026-12-21 17:00')], '2026-12-21 17:30');
    expect([r.state, r.tries]).toEqual(['tried', 3]);
  });

  it('10. normal lead: closed after the second try, one in each half of the day', () => {
    const rings = [ring('2026-12-21 10:00'), ring('2026-12-21 10:05')];
    expect(read([...rings, call('2026-12-21 11:00')], '2026-12-21 12:00').state).toBe('tried');
    const r = read([...rings, call('2026-12-21 11:00'), call('2026-12-21 15:00')], '2026-12-21 16:00');
    expect([r.state, r.reason]).toEqual(['closed', 'could_not_reach']);
  });

  it('11. cold lead: rang once 4 days ago, one try closes it', () => {
    const r = read([ring('2026-12-18 20:00'), call('2026-12-22 10:00')], '2026-12-22 15:00');
    expect([r.state, r.reason]).toEqual(['closed', 'could_not_reach']);
  });

  it('12. a new ring after closing: a fresh row, Open, tries back to zero', () => {
    const r = read([ring('2026-12-18 20:00'), call('2026-12-22 10:00'), ring('2026-12-22 11:00')], '2026-12-22 15:00');
    expect([r.state, r.tries, r.rings.length]).toEqual(['open', 0, 1]);
  });

  it('13. a new ring while Tried: Open again, the tries so far are kept', () => {
    const r = read([ring('2026-12-22 10:00'), call('2026-12-22 10:30'), ring('2026-12-22 11:00')], '2026-12-22 15:00', PAID);
    expect([r.state, r.tries, r.rings.length]).toEqual(['open', 1, 2]);
  });

  it('14. a new ring after our WhatsApp: Open, and on the calls list even though the chat is alive', () => {
    const r = read([ring('2026-12-22 09:40'), staff('2026-12-22 10:00'), ring('2026-12-22 10:30'), ring('2026-12-22 10:40')], '2026-12-22 11:00');
    expect([r.state, r.ringedAfterOurTouch, r.ringsAfterOurTouch, r.waitingSince]).toEqual(['open', true, 2, null]);
    const held = (rings: number) => inCallPileV2({ state: r.state, chatOwnerId: 'chat-owner', wroteUnanswered: false, firstWroteAt: null, ringsAfterOurMessage: rings, askedForCall: false }, ist('2026-12-22 11:00'), CLOCK);
    expect(held(r.ringsAfterOurTouch)).toBe(true);
    expect(held(1)).toBe(true); // they did not write, so the chat does not hold them
    // while we wait for their reply the staff member who wrote holds it
    expect(inCallPileV2({ state: 'waiting', chatOwnerId: 'chat-owner', wroteUnanswered: false, firstWroteAt: null, ringsAfterOurMessage: 0, askedForCall: false }, ist('2026-12-22 11:00'), CLOCK)).toBe(false);
  });

  it('15. the chat is on another number of the record: the same events give Done, by WhatsApp (alias numbers are matched in the facts, see the next block)', () => {
    // missed call from number A; the job seeker has phone A and WhatsApp number B; the chat is on B: we write on B, they reply on B
    const r = read([ring('2026-12-22 10:00'), staff('2026-12-22 10:30'), reply('2026-12-22 11:00')], '2026-12-22 15:00');
    expect([r.state, r.reason]).toEqual(['done', 'reached_whatsapp']);
  });

  it('16. out-of-hours ring: Open, counted outside working hours, the 30-minute clock starts at the next opening', () => {
    const at = ist('2026-12-26 20:40'); // Saturday 8:40 PM
    expect(CLOCK.isOpen(at)).toBe(false);
    expect(CLOCK.nextOpenAt(at)).toEqual(ist('2026-12-28 09:30'));
    expect(CLOCK.isOpen(ist('2026-12-26 18:29'))).toBe(true);
    expect(CLOCK.isOpen(ist('2026-12-26 18:30'))).toBe(false);
    expect(CLOCK.isOpen(ist('2026-12-26 09:29'))).toBe(false);
    expect(CLOCK.isOpen(ist('2026-12-27 12:00'))).toBe(false); // Sunday
    // the old office clock opens at 9 AM and closes at 7 PM: the two clocks really differ
    expect(OFFICE_CLOCK.isOpen(ist('2026-12-26 18:45'))).toBe(true);
    expect(read([ring('2026-12-26 20:40')], '2026-12-27 10:00').state).toBe('open');
  });

  it('17. rang again and we picked up: Done, by call', () => {
    const r = read([ring('2026-12-22 10:00'), live('2026-12-22 10:20')], '2026-12-22 15:00');
    expect([r.state, r.reason]).toEqual(['done', 'reached_call']);
  });

  it('18. result saved: the agent closes it with "not interested" = Done with that result', () => {
    const r = read([ring('2026-12-22 10:00'), outcome('2026-12-22 10:30')], '2026-12-22 15:00');
    expect([r.state, r.reason]).toEqual(['done', 'result_saved']);
  });

  it('19. registered after the ring (consent taken, or paid) = Done, registered', () => {
    const r = read([ring('2026-12-22 10:00'), registered('2026-12-22 12:00')], '2026-12-22 15:00');
    expect([r.state, r.reason]).toEqual(['done', 'registered']);
  });

  it('20. a customer who rang: 3 tries on 2 days, never closed on one or two tries', () => {
    const base = [ring('2026-12-26 20:00')]; // a lone ring at night would be a one-try cold lead for anyone else
    expect(read([...base, call('2026-12-27 10:00')], '2026-12-27 10:30').state).toBe('closed'); // the same history for a lead: one try closes it
    const one = read([...base, call('2026-12-27 10:00')], '2026-12-27 10:30', NONE, true);
    expect([one.state, one.tries]).toEqual(['tried', 1]);
    const sameDay = read([...base, call('2026-12-27 10:00'), call('2026-12-27 12:00'), call('2026-12-27 16:00')], '2026-12-27 17:00', NONE, true);
    expect([sameDay.state, sameDay.tries]).toEqual(['tried', 3]);
    const twoDays = read([...base, call('2026-12-27 10:00'), call('2026-12-27 16:00'), call('2026-12-28 10:00')], '2026-12-28 11:00', NONE, true);
    expect([twoDays.state, twoDays.reason]).toEqual(['closed', 'could_not_reach']);
  });

  it('21. two spellings of one number are one person (same last 10 digits)', () => {
    expect(lastTen('+919876543210')).toBe('9876543210');
    expect(lastTen('09876543210')).toBe('9876543210');
    expect(lastTen('91 98765 43210')).toBe('9876543210');
    // one person, one row: the rings of both spellings are read as one history
    const r = read([ring('2026-12-22 10:00'), ring('2026-12-22 10:05')], '2026-12-22 11:00');
    expect([r.rings.length, r.state]).toEqual([2, 'open']);
  });
});

describe('the rest of the rule', () => {
  it('one wait per ring: a second staff message does not restart the 24 hours, and no second wait starts for the same ring', () => {
    const events = [ring('2026-12-21 10:00'), staff('2026-12-21 11:00'), staff('2026-12-21 20:00')];
    const r = read(events, '2026-12-22 11:00'); // 24 h after the FIRST message
    expect([r.state, r.tries]).toEqual(['open', 1]);
    const again = read([...events, staff('2026-12-22 12:00')], '2026-12-22 13:00');
    expect([again.state, again.tries]).toEqual(['open', 1]); // no new wait, no second try for the same ring
    // a new ring allows one new wait
    const next = read([...events, ring('2026-12-22 12:30'), staff('2026-12-22 13:00')], '2026-12-22 14:00');
    expect([next.state, next.tries]).toEqual(['waiting', 1]);
  });

  it('the no-reply try counts toward the tries but does not close the row by itself', () => {
    const events = [ring('2026-12-21 10:00'), ring('2026-12-21 10:05'), staff('2026-12-21 11:00')];
    const back = read(events, '2026-12-22 11:00');
    expect([back.state, back.tries]).toEqual(['open', 1]);
    // the next unanswered call is the second try (one in the morning half, one after 1 PM here): a normal lead is then closed
    const closed = read([...events, call('2026-12-22 14:00')], '2026-12-22 15:00'); // two rings on one day, in hours = a normal lead: 2 tries, one before 1 PM and one after
    expect([closed.state, closed.tries]).toEqual(['closed', 2]);
  });

  it('their reply after the 24 hours are over still counts as reached', () => {
    const r = read([ring('2026-12-21 10:00'), staff('2026-12-21 11:00'), reply('2026-12-22 12:00')], '2026-12-22 13:00');
    expect([r.state, r.reason]).toEqual(['done', 'reached_whatsapp']);
  });

  it('a result or a registration from before the ring does not close a new ring; a try after Done changes nothing', () => {
    expect(read([outcome('2026-12-21 10:00'), registered('2026-12-21 10:00'), ring('2026-12-22 10:00')], '2026-12-22 11:00').state).toBe('open');
    expect(read([ring('2026-12-22 10:00'), live('2026-12-22 10:20'), call('2026-12-22 11:00')], '2026-12-22 15:00').state).toBe('done');
  });

  it('a ring after Done starts a fresh cycle', () => {
    const r = read([ring('2026-12-21 10:00'), outcome('2026-12-21 10:30'), ring('2026-12-22 10:00')], '2026-12-22 11:00');
    expect([r.state, r.tries, r.rings.length]).toEqual(['open', 0, 1]);
  });

  it('a staff WhatsApp message nobody answered is "waiting", never Done', () => {
    expect(read([ring('2026-12-22 10:00'), staff('2026-12-22 10:10')], '2026-12-22 11:00').state).toBe('waiting');
  });

  it('asked for a call, or rang twice after our message: the calls team has it even with a chat owner', () => {
    expect(inCallPileV2({ state: 'open', chatOwnerId: 'x', wroteUnanswered: true, firstWroteAt: ist('2026-12-22 10:00'), ringsAfterOurMessage: 0, askedForCall: true }, ist('2026-12-22 10:10'), CLOCK)).toBe(true);
    expect(inCallPileV2({ state: 'open', chatOwnerId: 'x', wroteUnanswered: true, firstWroteAt: ist('2026-12-22 10:00'), ringsAfterOurMessage: 2, askedForCall: false }, ist('2026-12-22 10:10'), CLOCK)).toBe(true);
  });
});

describe('the other numbers of a record (chats found on an alias field)', () => {
  it('a record owns the missed number A; its WhatsApp number B and an extra WhatsApp number C lead to the same person', () => {
    const a = buildChatAliases([{ type: 'job_seeker', id: 'js1', owned: ['9876500001'], numbers: ['+919876500001', '+919876500002', '+919876500003'] }]);
    expect(a.byTen.get('9876500002')).toEqual(['9876500001']);
    expect(a.byTen.get('9876500003')).toEqual(['9876500001']);
    expect(a.bySubject.get('job_seeker:js1')).toEqual(['9876500001']);
    expect(a.subjectIds).toEqual(['js1']);
  });

  it('a record that owns none of the missed numbers adds nothing', () => {
    expect(buildChatAliases([{ type: 'business', id: 'b1', owned: [], numbers: ['+919876500009'] }]).byTen.size).toBe(0);
  });

  it('two missed numbers of one record share the chat on the third', () => {
    const a = buildChatAliases([{ type: 'business', id: 'b1', owned: ['9876500001', '9876500002'], numbers: ['9876500001', '9876500002', '9876500003'] }]);
    expect(a.byTen.get('9876500003')).toEqual(['9876500001', '9876500002']);
  });
});

function view(extra: Partial<PersonView>): PersonView {
  return {
    ten: '9876500000', taskIds: [], openTaskIds: [], state: 'open', reason: null, rings: 1, tries: 0, waitingSince: null, reopenAt: null, reopened: false,
    firstRingAt: ist('2026-12-20 10:00'), lastRingAt: ist('2026-12-20 10:00'), score: 1, bucket: 'low', priority: 3, effectivePriority: 3, kind: null, registered: false,
    trade: null, wroteOnWhatsApp: false, askedForCall: false, inCallPile: true, stickyOwnerId: null, chatOwnerId: null, rule: 'new', lane: 'lead', detail: null,
    noReply24h: false, inChats: false, firstWroteAt: null, ringDays: 1, ringsInWorkingHours: 1, ringsOutsideWorkingHours: 0, callBackClockStartsAt: null,
    touchedByStaff: false, ringedAfterOurTouch: false, ...extra,
  };
}

describe('parked preview and the dry-run counts', () => {
  const NOW = ist('2026-12-27 12:00');
  it('only old cold rows are candidates: a customer, a record, a chat, 3 rings, 2 days, a try, or a recent ring is never one', () => {
    expect(isParkCandidate(view({}), NOW)).toBe(true);
    expect(isParkCandidate(view({ lane: 'customer' }), NOW)).toBe(false);
    expect(isParkCandidate(view({ kind: 'job_seeker' }), NOW)).toBe(false);
    expect(isParkCandidate(view({ inChats: true }), NOW)).toBe(false);
    expect(isParkCandidate(view({ rings: 3 }), NOW)).toBe(false);
    expect(isParkCandidate(view({ ringDays: 2 }), NOW)).toBe(false);
    expect(isParkCandidate(view({ touchedByStaff: true }), NOW)).toBe(false);
    expect(isParkCandidate(view({ lastRingAt: ist('2026-12-25 12:00') }), NOW)).toBe(false); // 2 days ago
    expect(isParkCandidate(view({ state: 'tried' }), NOW)).toBe(false);
  });

  it('one state per person: the eight numbers add up to the people, and the detail lines add up to their parent', () => {
    const views = [
      view({ ten: '1', state: 'done', reason: 'reached_call' }),
      view({ ten: '2', state: 'done', reason: 'reached_whatsapp' }),
      view({ ten: '3', state: 'done', reason: 'reached_whatsapp', detail: 'answered_in_chat' }),
      view({ ten: '4', state: 'done', reason: 'result_saved' }),
      view({ ten: '5', state: 'done', reason: 'registered' }),
      view({ ten: '6', state: 'closed', reason: 'could_not_reach' }),
      view({ ten: '7', state: 'waiting' }),
      view({ ten: '8', state: 'tried', tries: 1, touchedByStaff: true }),
      view({ ten: '9' }), // open, never touched, cold and old: parked preview
      view({ ten: '10', noReply24h: true, touchedByStaff: true, lastRingAt: ist('2026-12-26 10:00'), ringsInWorkingHours: 0, ringsOutsideWorkingHours: 1 }),
      view({ ten: '11', touchedByStaff: true, ringedAfterOurTouch: true, lane: 'customer', lastRingAt: ist('2026-12-26 10:00') }),
      view({ ten: '12', lastRingAt: ist('2026-12-26 10:00') }),
    ];
    const d = summariseDryRun(views, 15, NOW, false);
    expect(d.readOnly).toBe(true);
    expect(d.switchOn).toBe(false);
    expect([d.people, d.rings]).toEqual([12, 15]);
    expect(d.states).toEqual({ doneByCall: 1, doneByWhatsApp: 1, doneAnsweredInChat: 1, doneSavedOrRegistered: 2, closedCouldNotReach: 1, waitingForTheirReply: 1, triedNoAnswer: 1, open: 4 });
    expect(Object.values(d.states).reduce((a, b) => a + b, 0)).toBe(d.people);
    expect(d.doneDetail).toEqual({ savedResult: 1, registered: 1 });
    expect(d.openDetail).toEqual({ neverTouched: 2, rangAgainAfterOurTouch: 1, noReplyIn24h: 1 });
    expect(d.openDetail.neverTouched + d.openDetail.rangAgainAfterOurTouch + d.openDetail.noReplyIn24h).toBe(d.states.open);
    expect([d.done, d.stillWaiting]).toEqual([5, 6]);
    expect([d.parkedPreview, d.waitingAfterParking]).toEqual([1, 5]);
    expect(d.customersWaiting).toBe(1);
    expect([d.stillWaitingInWorkingHours, d.stillWaitingOutsideWorkingHours]).toEqual([5, 1]);
    // no phone number, no name, no rupee figure anywhere in the answer
    expect(JSON.stringify(d)).not.toMatch(/\d{10}|paise|amount|rupee|name/i);
  });
});
