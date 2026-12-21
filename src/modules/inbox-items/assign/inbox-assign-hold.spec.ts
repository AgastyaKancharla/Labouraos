import { LeadAgent, pickLeadAgent } from '../../whatsapp-inbox/lead-assignment';
import { AUTO_MISSED_CALL_REASONS } from '../../telephony/call-agent-load';
import { inboxAssignActive } from './inbox-assign-active';

const agent: LeadAgent = { id: 'a1', code: 'A1', teamLeadId: null, onShift: true, openItems: 0, lastAssignedAt: null, workQueue: 'calls_and_chats' };
const switchesOf = (values: Record<string, string>) => ({ value: async (key: string) => values[key] ?? 'off' });

describe('inbox_assign: the old hand-out holds', () => {
  it('switch off: pickLeadAgent is unchanged (own agent, then in turn)', () => {
    expect(pickLeadAgent([agent], ['a1'])).toEqual({ staffId: 'a1', reason: 'own_agent' });
    expect(pickLeadAgent([agent], [])).toEqual({ staffId: 'a1', reason: 'fair_share' });
    expect(pickLeadAgent([agent], [], { hold: false })).toEqual({ staffId: 'a1', reason: 'fair_share' });
  });

  it('switch on: pickLeadAgent returns "hold" (nobody), even for the own agent and the morning share', () => {
    expect(pickLeadAgent([agent], ['a1'], { hold: true })).toBeNull();
    expect(pickLeadAgent([agent], [], { hold: true, morning: true, fromPool: true })).toBeNull();
  });

  it('the engine rules only with inbox_assign on AND the inbox table filled; no switch service = off', async () => {
    expect(await inboxAssignActive(switchesOf({ inbox_assign: 'on', inbox_items: 'shadow' }))).toBe(true);
    expect(await inboxAssignActive(switchesOf({ inbox_assign: 'on', inbox_items: 'off' }))).toBe(false);
    expect(await inboxAssignActive(switchesOf({ inbox_assign: 'off', inbox_items: 'shadow' }))).toBe(false);
    expect(await inboxAssignActive(undefined)).toBe(false);
  });

  it('what the engine gave returns to the pile when the shift ends untouched (same rule as the old hand-out)', () => {
    expect(AUTO_MISSED_CALL_REASONS).toContain('inbox_assign');
    expect(AUTO_MISSED_CALL_REASONS).toEqual(expect.arrayContaining(['in_turn', 'in_turn_nobody_logged_in', 'morning_share', 'own_agent', 'same_caller']));
  });
});
