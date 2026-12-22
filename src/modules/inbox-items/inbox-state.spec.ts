import { InboxFacts, deriveInboxItem, effectivePriority } from './inbox-state';

const NOW = new Date('2026-12-22T10:00:00.000Z');
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3600_000);

const chat = (over: Partial<NonNullable<InboxFacts['chat']>> = {}): NonNullable<InboxFacts['chat']> => ({
  id: 'c1', assignedStaffId: null, assignedAt: null, assignmentReason: null, waitingSince: null, lastInboundAt: null, lastOutboundAt: null,
  lastMessageAt: null, botStep: null, botKind: null, botEnded: null, ...over,
});
const facts = (over: Partial<InboxFacts> = {}): InboxFacts => ({
  record: null, chat: null, callbacks: [], calls: [], humanMessages: [], humanContactEver: false, humanOutboundEver: false, outcome: null, ...over,
});
const missed = (hoursAgo: number, over: Partial<InboxFacts['callbacks'][number]> = {}) => ({ createdAt: ago(hoursAgo), open: true, assignedToStaffId: null, assignedAt: null, assignmentReason: null, ...over });
const outCall = (hoursAgo: number, answered = false) => ({ at: ago(hoursAgo), direction: 'outbound' as const, answered, staffId: 's1' });

describe('deriveInboxItem', () => {
  it('a new chat nobody answered: new, owes a reply, waiting since the message', () => {
    const r = deriveInboxItem(facts({ chat: chat({ waitingSince: ago(1), lastInboundAt: ago(1) }) }), NOW);
    expect(r).toMatchObject({ state: 'new', needsReply: true, needsCall: false, waitingSince: ago(1), priority: 50, kind: 'unsure' });
  });

  it('a missed call only: new, owes a call, waiting since the oldest open missed call', () => {
    const r = deriveInboxItem(facts({ callbacks: [missed(5), missed(2)] }), NOW);
    expect(r).toMatchObject({ state: 'new', needsCall: true, needsReply: false, waitingSince: ago(5), missedRings: 2 });
  });

  it('chat and missed call: waitingSince is the earlier of the two', () => {
    const r = deriveInboxItem(facts({ chat: chat({ waitingSince: ago(1) }), callbacks: [missed(3)] }), NOW);
    expect(r.waitingSince).toEqual(ago(3));
    expect(r).toMatchObject({ needsReply: true, needsCall: true });
  });

  it('nothing owed and nobody ever spoke: new, no waitingSince', () => {
    expect(deriveInboxItem(facts({ chat: chat() }), NOW)).toMatchObject({ state: 'new', waitingSince: null, needsReply: false, needsCall: false });
  });

  it('nothing owed after a person wrote: waiting_them', () => {
    expect(deriveInboxItem(facts({ chat: chat(), humanOutboundEver: true, humanContactEver: true }), NOW).state).toBe('waiting_them');
  });

  it('owed again after we spoke before: waiting_us', () => {
    const r = deriveInboxItem(facts({ chat: chat({ waitingSince: ago(1), lastInboundAt: ago(1) }), humanOutboundEver: true, humanContactEver: true }), NOW);
    expect(r.state).toBe('waiting_us');
  });

  it('called back, not answered, no reply owed: tried, due by the retry rule', () => {
    const r = deriveInboxItem(facts({ callbacks: [missed(5)], calls: [outCall(4)] }), NOW);
    expect(r).toMatchObject({ state: 'tried', callTries: 1 });
    expect(r.dueAt).toEqual(new Date(ago(4).getTime() + 3 * 3600_000));
  });

  it('a reply is owed as well: not tried', () => {
    const r = deriveInboxItem(facts({ chat: chat({ waitingSince: ago(1) }), callbacks: [missed(5)], calls: [outCall(4)] }), NOW);
    expect(r.state).toBe('new');
  });

  it('an answered call is not a try', () => {
    const r = deriveInboxItem(facts({ callbacks: [missed(5)], calls: [outCall(4, true)] }), NOW);
    expect(r.callTries).toBe(0);
    expect(r.state).toBe('new');
  });

  it('outcome after the last inbound: won / closed / dead = done with the code', () => {
    for (const code of ['registered', 'not_interested', 'no_reply'] as const) {
      const r = deriveInboxItem(facts({ chat: chat({ waitingSince: ago(5), lastInboundAt: ago(5) }), outcome: { code, at: ago(1), followUpAt: null } }), NOW);
      expect(r).toMatchObject({ state: 'done', doneReason: code });
    }
  });

  it('an outcome older than the last inbound is ignored (they wrote again: waiting_us)', () => {
    const r = deriveInboxItem(facts({ chat: chat({ waitingSince: ago(1), lastInboundAt: ago(1) }), humanContactEver: true, outcome: { code: 'registered', at: ago(10), followUpAt: null } }), NOW);
    expect(r.state).toBe('waiting_us');
    expect(r.doneReason).toBeNull();
  });

  it('call_back with a time: call_back, due then; future: waiting_them', () => {
    const due = ago(-2);
    expect(deriveInboxItem(facts({ chat: chat({ lastInboundAt: ago(5) }), outcome: { code: 'call_back', at: ago(1), followUpAt: due } }), NOW)).toMatchObject({ state: 'call_back', dueAt: due });
    expect(deriveInboxItem(facts({ chat: chat({ lastInboundAt: ago(5) }), outcome: { code: 'future', at: ago(1), followUpAt: null } }), NOW).state).toBe('waiting_them');
  });

  it('three tries and 48 hours of silence: done, no_reply (auto)', () => {
    const r = deriveInboxItem(facts({ chat: chat({ waitingSince: ago(60), lastInboundAt: ago(60) }), callbacks: [missed(60)], calls: [outCall(50), outCall(40), outCall(30)] }), NOW);
    expect(r).toMatchObject({ state: 'done', doneReason: 'no_reply', callTries: 3 });
  });

  it('three tries but they wrote within 48 hours: not done', () => {
    const r = deriveInboxItem(facts({ chat: chat({ lastInboundAt: ago(10) }), callbacks: [missed(10)], calls: [outCall(9), outCall(8), outCall(7)] }), NOW);
    expect(r.state).not.toBe('done');
  });

  it('calls before their last message are not counted as tries', () => {
    const r = deriveInboxItem(facts({ chat: chat({ waitingSince: ago(1), lastInboundAt: ago(1) }), calls: [outCall(5), outCall(4)] }), NOW);
    expect(r.callTries).toBe(0);
  });

  it('answered on WhatsApp: a person wrote after the oldest open missed call (shown, still owes a call)', () => {
    const r = deriveInboxItem(facts({ callbacks: [missed(5)], humanMessages: [{ at: ago(4), staffId: 's2' }] }), NOW);
    expect(r).toMatchObject({ needsCall: true, answeredOnWhatsAppAt: ago(4), lastHandledByStaffId: 's2', callTries: 0 });
  });

  it('a person wrote before the missed call: not answered on WhatsApp', () => {
    expect(deriveInboxItem(facts({ callbacks: [missed(5)], humanMessages: [{ at: ago(8), staffId: 's2' }] }), NOW).answeredOnWhatsAppAt).toBeNull();
  });

  it('owner: the chat agent, else the newest open missed call agent; conflict when both differ', () => {
    expect(deriveInboxItem(facts({ chat: chat({ assignedStaffId: 'a1', assignedAt: ago(2), assignmentReason: 'own_agent' }) }), NOW)).toMatchObject({ ownerStaffId: 'a1', ownerConflict: false, ownerReason: 'own_agent' });
    expect(deriveInboxItem(facts({ callbacks: [missed(5, { assignedToStaffId: 'a2' }), missed(3, { assignedToStaffId: 'a3' })] }), NOW).ownerStaffId).toBe('a3');
    const both = deriveInboxItem(facts({ chat: chat({ assignedStaffId: 'a1', waitingSince: ago(1) }), callbacks: [missed(5, { assignedToStaffId: 'a2' })] }), NOW);
    expect(both).toMatchObject({ ownerStaffId: 'a1', ownerConflict: true });
    expect(deriveInboxItem(facts({ chat: chat({ assignedStaffId: 'a1' }), callbacks: [missed(5, { assignedToStaffId: 'a1' })] }), NOW).ownerConflict).toBe(false);
  });

  it('kind: record type first, then the bot answer, else unsure', () => {
    expect(deriveInboxItem(facts({ record: { type: 'job_seeker', id: 'j', paid: false } }), NOW).kind).toBe('job');
    expect(deriveInboxItem(facts({ record: { type: 'business', id: 'b', paid: false } }), NOW).kind).toBe('staff');
    expect(deriveInboxItem(facts({ chat: chat({ botKind: 'staff' }) }), NOW).kind).toBe('staff');
    expect(deriveInboxItem(facts({ chat: chat({ botKind: 'unsure' }) }), NOW).kind).toBe('unsure');
  });

  it('priority bands', () => {
    const p = (f: Partial<InboxFacts>) => deriveInboxItem(facts(f), NOW).priority;
    expect(p({ record: { type: 'job_seeker', id: 'j', paid: true } })).toBe(100);
    expect(p({ record: { type: 'business', id: 'b', paid: true } })).toBe(100);
    expect(p({ record: { type: 'business', id: 'b', paid: false } })).toBe(90);
    expect(p({ chat: chat({ botKind: 'staff' }) })).toBe(90);
    expect(p({ callbacks: [missed(3), missed(2), missed(1)] })).toBe(80);
    expect(p({ chat: chat({ botEnded: 'call_me' }) })).toBe(80);
    expect(p({ record: { type: 'job_seeker', id: 'j', paid: false } })).toBe(70);
    expect(p({ chat: chat({ botStep: 'done' }) })).toBe(60);
    expect(p({ chat: chat({ botStep: 'name' }) })).toBe(50);
  });

  it('is a pure function: the same facts give the same answer', () => {
    const f = facts({ chat: chat({ waitingSince: ago(1) }), callbacks: [missed(3)] });
    expect(deriveInboxItem(f, NOW)).toEqual(deriveInboxItem(f, NOW));
  });
});

describe('effectivePriority', () => {
  const item = (over = {}) => ({ priority: 60, waitingSince: ago(6), state: 'new', ...over });
  it('adds 10 after more than 4 working hours', () => {
    expect(effectivePriority(item(), NOW, () => 241)).toBe(70);
    expect(effectivePriority(item(), NOW, () => 240)).toBe(60);
  });
  it('nothing for done, waiting_them or nobody waiting', () => {
    expect(effectivePriority(item({ state: 'done' }), NOW, () => 999)).toBe(60);
    expect(effectivePriority(item({ state: 'waiting_them' }), NOW, () => 999)).toBe(60);
    expect(effectivePriority(item({ waitingSince: null }), NOW, () => 999)).toBe(60);
  });
});
