import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { RuntimeSwitchService } from './runtime-switch.service';
import { RUNTIME_SWITCHES } from './runtime-switch.keys';
import { automaticHitsOn } from './automatic-hits';

class FakeClock {
  at = new Date('2026-12-21T10:00:00Z');
  now() {
    return this.at;
  }
}

function build(rows: Record<string, string> = {}) {
  const store = new Map(Object.entries(rows));
  let reads = 0;
  const prisma = {
    runtimeSwitch: {
      findUnique: async ({ where }: { where: { key: string } }) => {
        reads += 1;
        return store.has(where.key) ? { key: where.key, value: store.get(where.key) } : null;
      },
      upsert: async ({ where, create }: { where: { key: string }; create: { value: string } }) => {
        store.set(where.key, create.value);
      },
      findMany: async () => [],
    },
    staff: { findMany: async () => [] },
  };
  const logged: Array<Record<string, unknown>> = [];
  const audit = { log: async (p: Record<string, unknown>) => void logged.push(p) };
  const clock = new FakeClock();
  const service = new RuntimeSwitchService(prisma as never, audit as never, clock as never);
  return { service, store, logged, clock, reads: () => reads };
}

describe('RuntimeSwitchService', () => {
  afterEach(() => {
    for (const s of RUNTIME_SWITCHES) delete process.env[`RUNTIME_SWITCH_${s.key.toUpperCase()}`];
  });

  it('reads defaults when nothing is stored: outcome_gate on, the rest off', async () => {
    const { service } = build();
    expect(await service.value('outcome_gate')).toBe('on');
    for (const key of ['inbox_items', 'inbox_screen', 'inbox_assign', 'flood_mode', 'flood_texts', 'keep_in_line']) {
      expect(await service.value(key)).toBe('off');
      expect(await service.isOn(key)).toBe(false);
    }
    expect(await service.value('not_a_switch')).toBe('off');
  });

  it('automatic_hits is paused by default (no row), on only when the CEO turns it on (owner, 26 Dec 2026)', async () => {
    expect(await build().service.isOn('automatic_hits')).toBe(false);
    expect(await build({ automatic_hits: 'on' }).service.isOn('automatic_hits')).toBe(true);
    expect((await build().service.mine('CA-00001')).automaticHits).toBe(false);
    // The helper everything reads: no switch service at all also means paused.
    expect(await automaticHitsOn(undefined)).toBe(false);
    expect(await automaticHitsOn(build().service)).toBe(false);
    expect(await automaticHitsOn(build({ automatic_hits: 'on' }).service)).toBe(true);
  });

  it('mine().idCheck is false while the selfie and ID check switch is off (the default), true when the CEO turns it on (27 Dec 2026)', async () => {
    expect((await build().service.mine('CA-00001')).idCheck).toBe(false);
    expect((await build({ registration_selfie_id: 'on' }).service.mine('CA-00001')).idCheck).toBe(true);
  });

  it('a stored value beats the default; the environment kill beats the stored value', async () => {
    const { service, clock } = build({ flood_mode: 'on', outcome_gate: 'off' });
    expect(await service.isOn('flood_mode')).toBe(true);
    expect(await service.isOn('outcome_gate')).toBe(false);
    process.env.RUNTIME_SWITCH_FLOOD_MODE = 'off';
    expect(await service.value('flood_mode')).toBe('off');
    clock.at = new Date(clock.at.getTime() + 20_000);
    process.env.RUNTIME_SWITCH_FLOOD_MODE = 'OFF';
    expect(await service.isOn('flood_mode')).toBe(false);
  });

  it('caches for 15 seconds, and a change clears the cache', async () => {
    const { service, store, clock, reads } = build({ flood_texts: 'off' });
    await service.value('flood_texts');
    store.set('flood_texts', 'on');
    await service.value('flood_texts');
    expect(reads()).toBe(1);
    expect(await service.value('flood_texts')).toBe('off'); // still cached
    clock.at = new Date(clock.at.getTime() + 16_000);
    expect(await service.value('flood_texts')).toBe('on');
    await service.set({ id: 's1', role: 'ceo' }, 'flood_texts', 'off', 'testing the cache');
    expect(await service.value('flood_texts')).toBe('off');
  });

  it('inbox_screen: off, on, or only the listed staff codes', async () => {
    const { service, store, clock } = build();
    expect(await service.inboxScreenFor('CA-0001')).toBe(false);
    await service.set({ id: 's1', role: 'ceo' }, 'inbox_screen', 'ca-0001,CA-0002', 'try two people');
    expect(await service.inboxScreenFor('CA-0001')).toBe(true);
    expect(await service.inboxScreenFor('ca-0002')).toBe(true);
    expect(await service.inboxScreenFor('CA-0003')).toBe(false);
    await service.set({ id: 's1', role: 'ceo' }, 'inbox_screen', 'on', 'everyone');
    expect(await service.inboxScreenFor('CA-0003')).toBe(true);
    expect(store.get('inbox_screen')).toBe('on');
    clock.at = new Date(clock.at.getTime() + 1);
  });

  it('refuses a bad value, a missing reason and an unknown or internal key', async () => {
    const { service } = build();
    const ceo = { id: 's1', role: 'ceo' };
    await expect(service.set(ceo, 'flood_mode', 'maybe', 'why not')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.set(ceo, 'inbox_items', 'on', 'why not')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.set(ceo, 'flood_mode', 'on', '')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.set(ceo, 'flood_mode', 'on', 'x'.repeat(201))).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.set(ceo, 'flood_mode', 7, 'why not')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.set(ceo, 'nope', 'on', 'why not')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.set(ceo, '_cursor', 'on', 'why not')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('a Manager may change only flood_mode; Team Lead, agent, HR and Finance may change nothing', async () => {
    const { service } = build();
    await expect(service.set({ id: 'm', role: 'manager' }, 'flood_mode', 'on', 'big day')).resolves.toEqual({ key: 'flood_mode', value: 'on' });
    await expect(service.set({ id: 'm', role: 'manager' }, 'inbox_assign', 'on', 'big day')).rejects.toBeInstanceOf(ForbiddenException);
    for (const role of ['team_lead', 'call_agent', 'hr', 'finance', 'field_agent', 'quality_auditor']) {
      await expect(service.set({ id: 'x', role }, 'flood_mode', 'on', 'big day')).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('writes an audit row with before, after and the reason', async () => {
    const { service, logged } = build({ flood_mode: 'on' });
    await service.set({ id: 's1', role: 'ceo' }, 'flood_mode', 'off', 'day is over');
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      actorId: 's1',
      action: 'runtime_switch.changed',
      entityCode: 'flood_mode',
      before: { value: 'on' },
      after: { value: 'off' },
      reason: 'day is over',
    });
  });

  it('internal keys: only underscore keys, never listed', async () => {
    const { service } = build();
    expect(await service.getInternal('_cursor')).toBeNull();
    await service.setInternal('_cursor', '42');
    expect(await service.getInternal('_cursor')).toBe('42');
    await expect(service.setInternal('flood_mode', 'on')).rejects.toBeInstanceOf(BadRequestException);
    expect((await service.list()).map((s) => s.key)).not.toContain('_cursor');
  });
});
