import { deriveReach, inCallPile, reopenTime, ReachEvent } from './reach-state';

const ist = (s: string) => new Date(`${s.replace(' ', 'T')}:00+05:30`);
const ring = (s: string): ReachEvent => ({ kind: 'ring', at: ist(s) });
const call = (s: string, answered = false): ReachEvent => ({ kind: 'our_call', at: ist(s), answered });
const staff = (s: string): ReachEvent => ({ kind: 'staff_message', at: ist(s) });
const reply = (s: string): ReachEvent => ({ kind: 'reply', at: ist(s) });
const NOW = ist('2026-12-22 15:00'); // Tuesday

describe('deriveReach: done only when we reached them', () => {
  it('a ring with nothing else is open', () => expect(deriveReach([ring('2026-12-22 10:00')], NOW).state).toBe('open'));
  it('an unanswered try is Tried and does not close', () => {
    const r = deriveReach([ring('2026-12-22 10:00'), call('2026-12-22 10:05')], NOW);
    expect(r.state).toBe('tried');
    expect(r.tries).toBe(1);
  });
  it('an answered call back is Done', () => {
    const r = deriveReach([ring('2026-12-22 10:00'), call('2026-12-22 10:05', true)], NOW);
    expect([r.state, r.reason]).toEqual(['done', 'reached_call']);
  });
  it('many rings are one person', () => {
    const r = deriveReach([ring('2026-12-22 09:00'), ring('2026-12-22 09:10'), ring('2026-12-22 09:20')], NOW);
    expect(r.rings).toHaveLength(3);
  });
  it('a staff WhatsApp message with no reply is Waiting, with the time', () => {
    const r = deriveReach([ring('2026-12-22 10:00'), staff('2026-12-22 10:10')], NOW);
    expect(r.state).toBe('waiting');
    expect(r.waitingSince).toEqual(ist('2026-12-22 10:10'));
  });
  it('their reply after a staff message is Done', () => {
    const r = deriveReach([ring('2026-12-22 10:00'), staff('2026-12-22 10:10'), reply('2026-12-22 10:20')], NOW);
    expect([r.state, r.reason]).toEqual(['done', 'reached_whatsapp']);
  });
  it('a reply with no staff message (bot or automatic message only) is NOT Done', () => {
    const r = deriveReach([ring('2026-12-22 10:00'), reply('2026-12-22 10:20')], NOW);
    expect(r.state).toBe('open');
    expect(r.wroteOnWhatsApp).toBe(true);
  });
  it('a reply before the staff message does not close', () => {
    const r = deriveReach([ring('2026-12-22 10:00'), reply('2026-12-22 10:05'), staff('2026-12-22 10:10')], NOW);
    expect(r.state).toBe('waiting');
  });
});

describe('reopen after 24 hours', () => {
  it('stays waiting just under 24 h, reopens at exactly 24 h when that is in office hours', () => {
    const events = [ring('2026-12-21 10:00'), staff('2026-12-21 10:30')];
    expect(deriveReach(events, ist('2026-12-22 10:29')).state).toBe('waiting');
    const r = deriveReach(events, ist('2026-12-22 10:30'));
    expect(r.state).toBe('open');
    expect(r.reopened).toBe(true);
  });
  it('24 h landing outside office hours reopens at 9 AM next working day', () => {
    // message Tue 22:00 -> due Wed 22:00 (closed) -> Thu 09:00
    expect(reopenTime(ist('2026-12-22 22:00'))).toEqual(ist('2026-12-24 09:00'));
    const events = [ring('2026-12-22 21:00'), staff('2026-12-22 22:00')];
    expect(deriveReach(events, ist('2026-12-23 22:30')).state).toBe('waiting');
    expect(deriveReach(events, ist('2026-12-24 08:59')).state).toBe('waiting');
    expect(deriveReach(events, ist('2026-12-24 09:00')).state).toBe('open');
  });
  it('due before opening: 9 AM the same morning', () => expect(reopenTime(ist('2026-12-22 05:00'))).toEqual(ist('2026-12-23 09:00')));
  it('due on a Saturday evening: Monday 9 AM (Sunday is closed)', () => expect(reopenTime(ist('2026-12-25 20:00'))).toEqual(ist('2026-12-28 09:00')));
  it('due on a Sunday: Monday 9 AM', () => expect(reopenTime(ist('2026-12-26 11:00'))).toEqual(ist('2026-12-28 09:00')));
  it('a reply after the reopen still counts as reached', () => {
    const r = deriveReach([ring('2026-12-21 10:00'), staff('2026-12-21 10:30'), reply('2026-12-22 11:00')], ist('2026-12-22 12:00'));
    expect(r.state).toBe('done');
  });
});

describe('new ring', () => {
  it('after a staff message, reopens and is at the top (ringedAfterOurTouch)', () => {
    const r = deriveReach([ring('2026-12-22 09:00'), staff('2026-12-22 09:10'), ring('2026-12-22 10:00')], NOW);
    expect(r.state).toBe('open');
    expect(r.ringedAfterOurTouch).toBe(true);
    expect(r.waitingSince).toBeNull();
  });
  it('after an unanswered try, reopens with the tries kept', () => {
    const r = deriveReach([ring('2026-12-22 09:00'), call('2026-12-22 09:10'), ring('2026-12-22 10:00')], NOW);
    expect([r.state, r.tries]).toEqual(['open', 1]);
  });
  it('after Done starts a fresh cycle', () => {
    const r = deriveReach([ring('2026-12-21 09:00'), call('2026-12-21 09:10', true), ring('2026-12-22 10:00')], NOW);
    expect([r.state, r.tries, r.rings.length]).toEqual(['open', 0, 1]);
  });
  it('a try after Done without a new ring changes nothing', () => {
    expect(deriveReach([ring('2026-12-21 09:00'), call('2026-12-21 09:10', true), call('2026-12-21 11:00')], NOW).state).toBe('done');
  });
});

describe('three tries over two days', () => {
  const lowEvents = (extra: ReachEvent[]) => [ring('2026-12-20 03:00'), ...extra]; // Sunday night ring: low score, 1 try closes
  it('a top person: 3 tries on one day does not close; the third on a second day closes', () => {
    const fixed = { registeredWithConsent: true, furtherAlong: true, paidBusinessOrPartner: true };
    const ev = [ring('2026-12-22 09:00'), call('2026-12-22 09:30'), call('2026-12-22 12:00'), call('2026-12-22 14:00')];
    expect(deriveReach(ev, NOW, fixed).state).toBe('tried');
    const r = deriveReach([...ev, call('2026-12-23 10:00')], ist('2026-12-23 11:00'), fixed);
    expect([r.state, r.reason, r.tries]).toEqual(['closed', 'could_not_reach', 4]);
  });
  it('a top person with 3 tries over 2 days closes exactly at the third', () => {
    const fixed = { registeredWithConsent: true, furtherAlong: true, paidBusinessOrPartner: true };
    const ev = [ring('2026-12-21 09:00'), call('2026-12-21 09:30'), call('2026-12-21 15:00'), call('2026-12-22 10:00')];
    expect(deriveReach(ev, NOW, fixed).state).toBe('closed');
    expect(deriveReach(ev.slice(0, 3), NOW, fixed).state).toBe('tried');
  });
  it('a normal person closes on 2 tries in different half-days', () => {
    const fixed = { registeredWithConsent: true, furtherAlong: false, paidBusinessOrPartner: false }; // 2 + 1 office + 2 recent = 5
    const ev = [ring('2026-12-22 09:00'), call('2026-12-22 09:30')];
    expect(deriveReach(ev, NOW, fixed).state).toBe('tried');
    expect(deriveReach([...ev, call('2026-12-22 13:30')], NOW, fixed).state).toBe('closed');
    expect(deriveReach([...ev, call('2026-12-22 11:00')], NOW, fixed).state).toBe('tried');
  });
  it('a low person closes after 1 try', () => {
    expect(deriveReach(lowEvents([call('2026-12-22 10:00')]), NOW).state).toBe('closed');
  });
  it('a ring after Closed reopens with tries back to zero', () => {
    const ev = lowEvents([call('2026-12-22 10:00'), ring('2026-12-22 11:00')]);
    const r = deriveReach(ev, NOW);
    expect([r.state, r.tries]).toEqual(['open', 0]);
  });
});

describe('who the calls team may take', () => {
  it('nobody holds the chat: in the pile', () => expect(inCallPile({ chatOwnerId: null, chatAlive: true, ringsAfterOurMessage: 0, askedForCall: false })).toBe(true));
  it('a live chat with an owner: skipped', () => expect(inCallPile({ chatOwnerId: 'a', chatAlive: true, ringsAfterOurMessage: 1, askedForCall: false })).toBe(false));
  it('a dead chat: in the pile', () => expect(inCallPile({ chatOwnerId: 'a', chatAlive: false, ringsAfterOurMessage: 0, askedForCall: false })).toBe(true));
  it('rang twice after our message: joins the pile', () => expect(inCallPile({ chatOwnerId: 'a', chatAlive: true, ringsAfterOurMessage: 2, askedForCall: false })).toBe(true));
  it('asked for a call: joins the pile', () => expect(inCallPile({ chatOwnerId: 'a', chatAlive: true, ringsAfterOurMessage: 0, askedForCall: true })).toBe(true));
});
