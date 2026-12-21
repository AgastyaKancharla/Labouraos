import { PlanAgent, PlanItem, agentCanTake, isHandable, planHandOut } from './inbox-assign-plan';
import { INBOX_CAP } from './inbox-assign-active';

const NOW = new Date('2027-09-14T06:00:00.000Z');
const ago = (m: number) => new Date(NOW.getTime() - m * 60_000);
const noAging = () => 0;
let n = 0;
const item = (over: Partial<PlanItem> = {}): PlanItem => ({
  phone: `9${String((n += 1)).padStart(9, '0')}`,
  state: 'new',
  needsReply: true,
  needsCall: false,
  priority: 50,
  waitingSince: ago(10),
  dueAt: null,
  lastHandledByStaffId: null,
  ownerStaffId: null,
  ...over,
});
const agent = (code: string, over: Partial<PlanAgent> = {}): PlanAgent => ({ id: code, code, workQueue: 'calls_and_chats', held: 0, ...over });

describe('one hand-out engine: the plan', () => {
  it('the cap is 15 per agent (owner decision 1)', () => {
    expect(INBOX_CAP).toBe(15);
    const items = Array.from({ length: 40 }, () => item());
    const steps = planHandOut(items, [agent('A1'), agent('A2')], NOW, noAging);
    expect(steps).toHaveLength(30);
    expect(steps.filter((s) => s.staffId === 'A1')).toHaveLength(15);
    expect(steps.filter((s) => s.staffId === 'A2')).toHaveLength(15);
  });

  it('an agent who already holds some only gets the rest up to 15', () => {
    const steps = planHandOut(Array.from({ length: 20 }, () => item()), [agent('A1', { held: 12 }), agent('A2', { held: 15 })], NOW, noAging);
    expect(steps).toHaveLength(3);
    expect(new Set(steps.map((s) => s.staffId))).toEqual(new Set(['A1']));
  });

  it('priority order: paid, business, asked for a call, registered, bot done, other; oldest first inside a band', () => {
    const bands = [50, 60, 70, 80, 90, 100];
    const items = bands.map((p) => item({ priority: p, phone: `p${p}` })).concat(item({ priority: 50, phone: 'p50-older', waitingSince: ago(500) }));
    const steps = planHandOut(items, [agent('A1')], NOW, noAging, 100);
    expect(steps.map((s) => s.phone)).toEqual(['p100', 'p90', 'p80', 'p70', 'p60', 'p50-older', 'p50']);
  });

  it('waiting over 4 working hours moves an item up one band (+10)', () => {
    const old = item({ priority: 50, phone: 'old', waitingSince: ago(600) });
    const fresh = item({ priority: 55, phone: 'fresh' });
    const officeMinutes = (from: Date) => (from.getTime() === old.waitingSince!.getTime() ? 300 : 5);
    expect(planHandOut([fresh, old], [agent('A1')], NOW, officeMinutes, 1).map((s) => s.phone)).toEqual(['old']);
    expect(planHandOut([fresh, old], [agent('A1')], NOW, noAging, 1).map((s) => s.phone)).toEqual(['fresh']);
  });

  it('at the same band a missed call comes before a reply-only item, then oldest first', () => {
    const reply = item({ phone: 'reply', waitingSince: ago(100) });
    const call = item({ phone: 'call', needsReply: false, needsCall: true, waitingSince: ago(5) });
    expect(planHandOut([reply, call], [agent('A1')], NOW, noAging).map((s) => s.phone)).toEqual(['call', 'reply']);
  });

  it('queue eligibility: calls to Calls, chats to Chats, both to Calls and chats, Outbound nothing', () => {
    const chat = item({ phone: 'chat' });
    const call = item({ phone: 'call', needsReply: false, needsCall: true });
    const both = item({ phone: 'both', needsCall: true, needsReply: true });
    const q = (workQueue: string) => agent(workQueue, { workQueue });
    expect(agentCanTake(q('chats'), chat)).toBe(true);
    expect(agentCanTake(q('chats'), call)).toBe(false);
    expect(agentCanTake(q('calls'), call)).toBe(true);
    expect(agentCanTake(q('calls'), chat)).toBe(false);
    expect(agentCanTake(q('calls_and_chats'), both)).toBe(true);
    expect(agentCanTake(q('calls'), both)).toBe(false);
    expect(agentCanTake(q('chats'), both)).toBe(false);
    expect(agentCanTake(q('outbound'), chat)).toBe(false);
    expect(agentCanTake(q('outbound'), call)).toBe(false);
    const steps = planHandOut([chat, call], [q('outbound'), q('chats'), q('calls')], NOW, noAging);
    expect(steps).toEqual([expect.objectContaining({ phone: 'call', staffId: 'calls' }), expect.objectContaining({ phone: 'chat', staffId: 'chats' })]);
  });

  it('an agent who still owes the outcome of his last call is handed no call (owner, 21 Dec 2026), but chats are fine', () => {
    const call = item({ needsReply: false, needsCall: true });
    expect(planHandOut([call], [agent('A1', { owesOutcome: true })], NOW, noAging)).toEqual([]);
    expect(planHandOut([item()], [agent('A1', { owesOutcome: true })], NOW, noAging)).toHaveLength(1);
  });

  it('sticky return: the agent who last handled the person gets him back, even when another holds fewer', () => {
    const back = item({ phone: 'back', lastHandledByStaffId: 'A2' });
    const steps = planHandOut([back], [agent('A1', { held: 0 }), agent('A2', { held: 5 })], NOW, noAging);
    expect(steps).toEqual([{ phone: 'back', staffId: 'A2' }]);
  });

  it('sticky return is skipped when he is at his cap, cannot take it, or is not working', () => {
    const back = item({ phone: 'back', lastHandledByStaffId: 'A2' });
    expect(planHandOut([back], [agent('A1'), agent('A2', { held: 15 })], NOW, noAging)).toEqual([{ phone: 'back', staffId: 'A1' }]);
    expect(planHandOut([back], [agent('A1')], NOW, noAging)).toEqual([{ phone: 'back', staffId: 'A1' }]);
    const call = item({ phone: 'c', needsReply: false, needsCall: true, lastHandledByStaffId: 'A2' });
    expect(planHandOut([call], [agent('A1'), agent('A2', { workQueue: 'chats' })], NOW, noAging)).toEqual([{ phone: 'c', staffId: 'A1' }]);
  });

  it('nobody working, or everybody full: everything waits', () => {
    expect(planHandOut([item(), item()], [], NOW, noAging)).toEqual([]);
    expect(planHandOut([item()], [agent('A1', { held: 15 })], NOW, noAging)).toEqual([]);
  });

  it('only items nobody holds, in a to-do state and owed; a retry or call-back not due yet waits', () => {
    expect(isHandable(item({ ownerStaffId: 'x' }), NOW)).toBe(false);
    expect(isHandable(item({ state: 'done' }), NOW)).toBe(false);
    expect(isHandable(item({ state: 'waiting_them' }), NOW)).toBe(false);
    expect(isHandable(item({ needsReply: false, needsCall: false }), NOW)).toBe(false);
    expect(isHandable(item({ state: 'tried', needsReply: false, needsCall: true, dueAt: ago(-30) }), NOW)).toBe(false);
    expect(isHandable(item({ state: 'tried', needsReply: false, needsCall: true, dueAt: ago(1) }), NOW)).toBe(true);
    expect(isHandable(item({ state: 'call_back', dueAt: ago(1) }), NOW)).toBe(true);
  });

  it('with no agents free for an item, later items still go (a Chats person is full of nothing but calls wait)', () => {
    const call = item({ phone: 'call', needsReply: false, needsCall: true });
    const chat = item({ phone: 'chat' });
    expect(planHandOut([call, chat], [agent('C', { workQueue: 'chats' })], NOW, noAging)).toEqual([{ phone: 'chat', staffId: 'C' }]);
  });
});
