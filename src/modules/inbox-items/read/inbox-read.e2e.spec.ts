import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../../app.module';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../../common/runtime-switch/runtime-switch.service';
import { phoneProofHash } from '../../../common/number-proof/number-proof.service';
import { ContactOutcomeClock } from '../../contact-outcome/contact-outcome.clock';

class MovableClock {
  at: Date | null = null;
  now(): Date {
    return this.at ?? new Date();
  }
}

/** The Inbox read API (behind the inbox_screen switch): scope, paging, timeline, take, looking marker, masking. */
describe('Inbox read API', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let switches: RuntimeSwitchService;
  const clock = new MovableClock();
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const staffIds: string[] = [];
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const phones: string[] = [];
  let n = 0;
  const base = String(Math.floor(100000 + Math.random() * 899999));
  const digits = () => {
    const d = `9${base}${String(100 + (n += 1))}`;
    phones.push(d);
    return d;
  };
  const minutes = (m: number) => new Date(Date.now() - m * 60_000);
  const e164 = (d: string) => `+91${d}`;

  async function staff(key: string, role: string, extra: Record<string, unknown> = {}) {
    const row = await prisma.staff.create({
      data: { code: `IR-${key}-${tag}`, name: `IR ${key}`, email: `ir_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`, passwordHash: await bcrypt.hash('Inbox-Read-1!', 4), role, status: 'active', ...extra },
    });
    staffIds.push(row.id);
    ids[key] = row.id;
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email });
  }
  const get = (path: string, key: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokens[key]}`);
  const post = (path: string, key: string) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${tokens[key]}`);
  const setSwitch = async (key: string, value: string) => {
    await prisma.runtimeSwitch.upsert({ where: { key }, create: { key, value }, update: { value } });
    (switches as unknown as { cache?: Map<string, unknown> }).cache?.clear?.();
  };
  async function item(over: Record<string, unknown> = {}) {
    const d = digits();
    const row = await prisma.inboxItem.create({
      data: {
        phone: d,
        state: typeof over.state === 'string' ? over.state : 'new',
        kind: 'job',
        needsReply: true,
        waitingSince: minutes(30),
        priority: typeof over.priority === 'number' ? over.priority : 50,
        ownerStaffId: typeof over.ownerStaffId === 'string' ? over.ownerStaffId : null,
        conversationId: typeof over.conversationId === 'string' ? over.conversationId : null,
        dueAt: over.dueAt instanceof Date ? over.dueAt : null,
      },
    });
    return row;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ContactOutcomeClock).useValue(clock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    switches = app.get(RuntimeSwitchService);
    await staff('CEO', 'ceo');
    await staff('MG', 'manager');
    await staff('TL', 'team_lead', { reportsToId: ids.MG });
    await staff('TL2', 'team_lead', { reportsToId: ids.MG });
    await staff('A1', 'call_agent', { teamLeadId: ids.TL, reportsToId: ids.TL });
    await staff('A2', 'call_agent', { teamLeadId: ids.TL, reportsToId: ids.TL });
    await staff('A3', 'call_agent', { teamLeadId: ids.TL2, reportsToId: ids.TL2 });
    await staff('HR', 'hr');
    await staff('FIN', 'finance');
    await setSwitch('inbox_screen', 'on');
    await setSwitch('inbox_items', 'shadow');
  });

  afterAll(async () => {
    const plus = phones.map(e164);
    await prisma.contactOutcome.deleteMany({ where: { phoneHash: { in: phones.map(phoneProofHash) } } });
    await prisma.callRecord.deleteMany({ where: { customerPhoneHash: { in: phones.map(phoneProofHash) } } });
    await prisma.inboxItem.deleteMany({ where: { phone: { in: phones } } });
    await prisma.callbackTask.deleteMany({ where: { phone: { in: plus } } });
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: plus } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await setSwitch('inbox_screen', 'off');
    await setSwitch('inbox_items', 'off');
    await app.close();
  });

  describe('GET /inbox/config', () => {
    it('says whether the screen is on for me and the items mode; HR and Finance never get the screen', async () => {
      expect((await get('/inbox/config', 'A1').expect(200)).body).toEqual({ screen: true, items: 'shadow' });
      expect((await get('/inbox/config', 'HR').expect(200)).body.screen).toBe(false);
      expect((await get('/inbox/config', 'FIN').expect(200)).body.screen).toBe(false);
    });
    it('follows the switch: off, and a list of staff codes', async () => {
      await setSwitch('inbox_screen', 'off');
      expect((await get('/inbox/config', 'A1').expect(200)).body.screen).toBe(false);
      await setSwitch('inbox_screen', `IR-A2-${tag}`);
      expect((await get('/inbox/config', 'A2').expect(200)).body.screen).toBe(true);
      expect((await get('/inbox/config', 'A1').expect(200)).body.screen).toBe(false);
      await setSwitch('inbox_screen', 'on');
    });
    it('with the switch off nothing else answers (403 INBOX_OFF)', async () => {
      await setSwitch('inbox_screen', 'off');
      const res = await get('/inbox/my?tab=todo', 'A1').expect(403);
      expect(res.body.code).toBe('INBOX_OFF');
      await get(`/inbox/items/${randomUUID()}`, 'A1').expect(403);
      await setSwitch('inbox_screen', 'on');
    });
  });

  describe('GET /inbox/my', () => {
    it('to do, waiting, done today and the pile, for one agent', async () => {
      const todo = await item({ ownerStaffId: ids.A1 });
      const later = await item({ ownerStaffId: ids.A1, state: 'call_back', dueAt: new Date(Date.now() + 3600_000) });
      const due = await item({ ownerStaffId: ids.A1, state: 'call_back', dueAt: minutes(5) });
      const waiting = await item({ ownerStaffId: ids.A1, state: 'waiting_them' });
      const doneToday = await item({ ownerStaffId: ids.A1, state: 'done' });
      const doneOld = await item({ ownerStaffId: ids.A1, state: 'done' });
      await prisma.inboxItem.update({ where: { id: doneOld.id }, data: { updatedAt: new Date(Date.now() - 3 * 24 * 3600_000) } });
      const others = await item({ ownerStaffId: ids.A2 });
      const pile = await item({ priority: 99 });
      const idsOf = (res: request.Response) => (res.body.rows as Array<{ id: string }>).map((r) => r.id);

      const t = idsOf(await get('/inbox/my?tab=todo', 'A1').expect(200));
      expect(t).toEqual(expect.arrayContaining([todo.id, due.id]));
      expect(t).not.toContain(later.id);
      expect(t).not.toContain(others.id);
      expect(idsOf(await get('/inbox/my?tab=waiting', 'A1').expect(200))).toEqual([waiting.id]);
      const d = idsOf(await get('/inbox/my?tab=done', 'A1').expect(200));
      expect(d).toContain(doneToday.id);
      expect(d).not.toContain(doneOld.id);
      const p = idsOf(await get('/inbox/my?tab=pile', 'A1').expect(200));
      expect(p).toContain(pile.id);
      expect(p).not.toContain(todo.id);
      // A bad tab is refused.
      await get('/inbox/my?tab=nope', 'A1').expect(400);
    });

    it('pile: higher priority first, then the one waiting longest', async () => {
      const low = await item({ priority: 94 });
      const highNew = await item({ priority: 95 });
      const highOld = await item({ priority: 95 });
      await prisma.inboxItem.update({ where: { id: highOld.id }, data: { waitingSince: minutes(50) } });
      const rows = (await get('/inbox/my?tab=pile', 'A1').expect(200)).body.rows as Array<{ id: string }>;
      const at = (id: string) => rows.findIndex((r) => r.id === id);
      expect(at(highOld.id)).toBeGreaterThanOrEqual(0);
      expect(at(highOld.id)).toBeLessThan(at(highNew.id));
      expect(at(highNew.id)).toBeLessThan(at(low.id));
    });

    it('30 rows a page with a cursor, counts on the first page only', async () => {
      await staff('PG', 'call_agent', { teamLeadId: ids.TL, reportsToId: ids.TL });
      for (let i = 0; i < 35; i += 1) await item({ ownerStaffId: ids.PG });
      const first = (await get('/inbox/my?tab=todo', 'PG').expect(200)).body;
      expect(first.rows).toHaveLength(30);
      expect(first.nextCursor).toBe('30');
      expect(first.counts).toMatchObject({ todo: 35 });
      const second = (await get('/inbox/my?tab=todo&cursor=30', 'PG').expect(200)).body;
      expect(second.rows).toHaveLength(5);
      expect(second.nextCursor).toBeNull();
      expect(second.counts).toBeUndefined();
      const all = new Set([...first.rows, ...second.rows].map((r: { id: string }) => r.id));
      expect(all.size).toBe(35);
      await get('/inbox/my?tab=todo&cursor=abc', 'PG').expect(400);
    });

    it('scope: an agent sees only his own and the pile; a Team Lead the own team; a Manager the tree; the CEO all', async () => {
      const a1 = await item({ ownerStaffId: ids.A1, priority: 97 });
      const a3 = await item({ ownerStaffId: ids.A3, priority: 97 });
      const rowsOf = async (who: string, qs = '') => ((await get(`/inbox/my?tab=todo${qs}`, who).expect(200)).body.rows as Array<{ id: string }>).map((r) => r.id);
      const agent = await rowsOf('A2');
      expect(agent).not.toContain(a1.id);
      expect(agent).not.toContain(a3.id);
      const tl = await rowsOf('TL');
      expect(tl).toContain(a1.id);
      expect(tl).not.toContain(a3.id);
      const mg = await rowsOf('MG');
      expect(mg).toEqual(expect.arrayContaining([a1.id, a3.id]));
      expect(await rowsOf('CEO', `&staffId=${ids.A3}`)).toContain(a3.id);
      expect(await rowsOf('TL', `&staffId=${ids.A1}`)).toEqual(expect.arrayContaining([a1.id]));
      // Inbox my query:staffId: a person outside the scope is 404
      await get(`/inbox/my?tab=todo&staffId=${ids.A3}`, 'TL').expect(404);
      await get(`/inbox/my?tab=todo&staffId=${ids.A1}`, 'A2').expect(404);
    });

    it('HR, Finance and the other roles are refused (403)', async () => {
      await get('/inbox/my?tab=todo', 'HR').expect(403);
      await get('/inbox/my?tab=todo', 'FIN').expect(403);
    });

    it('keeps the number under the guarded `phone` key and carries no rupee fields', async () => {
      const mine = await item({ ownerStaffId: ids.A1, priority: 98 });
      const body = (await get('/inbox/my?tab=todo', 'A1').expect(200)).body;
      const row = (body.rows as Array<{ id: string; phone: string }>).find((r) => r.id === mine.id)!;
      expect(row.phone).toBe(mine.phone);
      expect(Object.keys(row).filter((k) => /phone|mobile|number/i.test(k))).toEqual(['phone']);
      expect(JSON.stringify(body)).not.toMatch(/amount|paise|rupee|fee|price/i);
    });
  });

  describe('GET /inbox/items/:id', () => {
    it("scope: another agent's item is 404 for an agent, another team's for a Team Lead; the pile opens for everyone", async () => {
      const a1 = await item({ ownerStaffId: ids.A1 });
      const a3 = await item({ ownerStaffId: ids.A3 });
      const pile = await item({});
      // Inbox item: another agent's item is 404 for an agent
      await get(`/inbox/items/${a1.id}`, 'A2').expect(404);
      // Inbox item: another team's item is 404 for a Team Lead
      await get(`/inbox/items/${a3.id}`, 'TL').expect(404);
      await get(`/inbox/items/${a1.id}`, 'A1').expect(200);
      await get(`/inbox/items/${a1.id}`, 'TL').expect(200);
      await get(`/inbox/items/${a3.id}`, 'MG').expect(200);
      await get(`/inbox/items/${a3.id}`, 'CEO').expect(200);
      await get(`/inbox/items/${pile.id}`, 'A2').expect(200);
      await get(`/inbox/items/${a1.id}`, 'HR').expect(403);
      await get('/inbox/items/not-an-item', 'A1').expect(404);
    });

    it('timeline: the last 50 events, oldest first (newest last), older ones with ?before=, from the existing tables', async () => {
      const d = digits();
      const chat = await prisma.whatsAppConversation.create({ data: { phone: e164(d), status: 'open', assignedStaffId: ids.A1, lastInboundAt: minutes(1), waitingSince: minutes(1) } });
      for (let i = 0; i < 52; i += 1) {
        await prisma.whatsAppMessage.create({
          data: { conversationId: chat.id, direction: i % 2 === 0 ? 'in' : 'out', kind: 'text', body: `m${i}`, status: i % 2 === 0 ? 'received' : 'sent', sentByStaffId: i % 2 === 0 ? null : ids.A1, createdAt: minutes(200 - i) },
        });
      }
      await prisma.whatsAppMessage.create({ data: { conversationId: chat.id, direction: 'out', kind: 'bot', body: 'Which work?', status: 'sent', createdAt: minutes(300) } });
      await prisma.callbackTask.create({ data: { callId: `ir-${tag}-${randomUUID()}`, phone: e164(d), status: 'pending', createdAt: minutes(400) } });
      const call = await prisma.callRecord.create({
        data: { code: `CR-IR-${tag}-${randomUUID().slice(0, 6)}`, provider: 'mock_telephony', providerCallId: `ir_${tag}_${randomUUID()}`, direction: 'outbound', providerStatus: 'completed', answered: true, durationSec: 75, staffId: ids.A1, customerPhoneHash: phoneProofHash(d), recordingStoragePath: 'rec/x', createdAt: minutes(500) },
      });
      await prisma.contactOutcome.create({ data: { phoneHash: phoneProofHash(d), channel: 'call', callRecordId: call.id, staffId: ids.A1, outcome: 'call_back', followUpAt: minutes(-60), note: 'Asked to ring after lunch', createdAt: minutes(490) } });
      const row = await prisma.inboxItem.create({ data: { phone: d, state: 'waiting_us', kind: 'job', needsReply: true, conversationId: chat.id, ownerStaffId: ids.A1, waitingSince: minutes(1) } });

      const first = (await get(`/inbox/items/${row.id}`, 'A1').expect(200)).body;
      expect(first.timeline).toHaveLength(50);
      expect(first.hasMore).toBe(true);
      const times = (first.timeline as Array<{ at: string }>).map((e) => new Date(e.at).getTime());
      expect([...times].sort((a, b) => a - b)).toEqual(times);
      expect(first.timeline[49]).toMatchObject({ kind: 'message', text: 'm51', by: 'person', staffName: 'IR A1' });
      expect(first.item.conversationId).toBe(chat.id);
      expect(first.item.windowOpen).toBe(true);
      expect(first.olderBefore).toBe(first.timeline[0].at);

      const older = (await get(`/inbox/items/${row.id}?before=${encodeURIComponent(first.olderBefore)}`, 'A1').expect(200)).body;
      const kinds = (older.timeline as Array<{ kind: string }>).map((e) => e.kind);
      expect(older.hasMore).toBe(false);
      expect(kinds).toEqual(expect.arrayContaining(['message', 'missed_ring', 'call', 'outcome']));
      // Oldest first: the call (500 min ago) comes before the outcome (490), the missed ring (400) and the bot message (300).
      expect(kinds.indexOf('call')).toBeLessThan(kinds.indexOf('outcome'));
      expect(kinds.indexOf('outcome')).toBeLessThan(kinds.indexOf('missed_ring'));
      const callEvent = (older.timeline as Array<Record<string, unknown>>).find((e) => e.kind === 'call')!;
      expect(callEvent).toMatchObject({ callRecordId: call.id, answered: true, durationSec: 75, direction: 'outbound', hasRecording: true, staffName: 'IR A1' });
      const bot = (older.timeline as Array<Record<string, unknown>>).find((e) => e.kind === 'message' && e.by === 'bot');
      expect(bot).toMatchObject({ text: 'Which work?' });
      const outcome = (older.timeline as Array<Record<string, unknown>>).find((e) => e.kind === 'outcome')!;
      expect(outcome).toMatchObject({ code: 'call_back', note: 'Asked to ring after lunch' });
      await get(`/inbox/items/${row.id}?before=nonsense`, 'A1').expect(400);
    });
  });

  describe('POST /inbox/items/:id/take', () => {
    it("takes a nobody's chat with the existing chat Take, then the item is the agent's; a second agent is told NOT_YOURS", async () => {
      const d = digits();
      const chat = await prisma.whatsAppConversation.create({ data: { phone: e164(d), status: 'open', lastInboundAt: minutes(5), waitingSince: minutes(5), openedAt: minutes(10) } });
      const row = await prisma.inboxItem.create({ data: { phone: d, state: 'new', kind: 'job', needsReply: true, conversationId: chat.id, waitingSince: minutes(5) } });
      await post(`/inbox/items/${row.id}/take`, 'A1').expect(200);
      expect((await prisma.whatsAppConversation.findUnique({ where: { id: chat.id } }))!.assignedStaffId).toBe(ids.A1);
      expect((await prisma.inboxItem.findUnique({ where: { id: row.id } }))!.ownerStaffId).toBe(ids.A1);
      // Taking his own again is fine.
      expect((await post(`/inbox/items/${row.id}/take`, 'A1').expect(200)).body).toMatchObject({ taken: true, already: true });
      // Inbox take: an item another agent holds is 409 NOT_YOURS
      const res = await post(`/inbox/items/${row.id}/take`, 'A2').expect(409);
      expect(res.body.code).toBe('NOT_YOURS');
      await post(`/inbox/items/${randomUUID()}/take`, 'A2').expect(404);
    });

    it('a stale pile row whose chat another agent just took is NOT_YOURS (and the row is brought up to date)', async () => {
      const d = digits();
      const chat = await prisma.whatsAppConversation.create({ data: { phone: e164(d), status: 'open', lastInboundAt: minutes(5), waitingSince: minutes(5), openedAt: minutes(10) } });
      const row = await prisma.inboxItem.create({ data: { phone: d, state: 'new', kind: 'job', needsReply: true, conversationId: chat.id, waitingSince: minutes(5) } });
      await prisma.whatsAppConversation.update({ where: { id: chat.id }, data: { assignedStaffId: ids.A1, assignedAt: new Date(), assignmentReason: 'taken' } });
      const res = await post(`/inbox/items/${row.id}/take`, 'A2').expect(409);
      expect(res.body.code).toBe('NOT_YOURS');
      expect((await prisma.inboxItem.findUnique({ where: { id: row.id } }))!.ownerStaffId).toBe(ids.A1);
    });

    it("takes a nobody's missed call with the existing missed-call take", async () => {
      const d = digits();
      const task = await prisma.callbackTask.create({ data: { callId: `ir-${tag}-${randomUUID()}`, phone: e164(d), status: 'pending', createdAt: minutes(20) } });
      const row = await prisma.inboxItem.create({ data: { phone: d, state: 'waiting_us', kind: 'unsure', needsCall: true, missedRings: 1, waitingSince: minutes(20) } });
      await post(`/inbox/items/${row.id}/take`, 'A2').expect(200);
      expect(await prisma.callbackTask.findUnique({ where: { id: task.id } })).toMatchObject({ assignedToStaffId: ids.A2, status: 'assigned', assignmentReason: 'taken' });
      expect((await prisma.inboxItem.findUnique({ where: { id: row.id } }))!.ownerStaffId).toBe(ids.A2);
    });

    it('an item with nothing to take is 409 NOTHING_TO_TAKE; only call agents may take (Team Lead 403)', async () => {
      const row = await item({ state: 'waiting_us' });
      const res = await post(`/inbox/items/${row.id}/take`, 'A1').expect(409);
      expect(res.body.code).toBe('NOTHING_TO_TAKE');
      await post(`/inbox/items/${row.id}/take`, 'TL').expect(403);
      await post(`/inbox/items/${randomUUID()}/take`, 'A1').expect(404);
    });
  });

  describe('POST /inbox/items/:id/presence', () => {
    it('answers who else is looking; the marker expires after 90 seconds and never gives ownership', async () => {
      const row = await item({});
      try {
        clock.at = new Date();
        expect((await post(`/inbox/items/${row.id}/presence`, 'A1').expect(200)).body).toEqual({ others: [] });
        const seen = (await post(`/inbox/items/${row.id}/presence`, 'A2').expect(200)).body.others as Array<{ name: string }>;
        expect(seen.map((o) => o.name)).toEqual(['IR A1']);
        clock.at = new Date(clock.at.getTime() + 89_000);
        expect(((await post(`/inbox/items/${row.id}/presence`, 'A2').expect(200)).body.others as unknown[]).length).toBe(1);
        clock.at = new Date(clock.at.getTime() + 2_000);
        // A1's last touch was 91 seconds ago: gone.
        expect((await post(`/inbox/items/${row.id}/presence`, 'A2').expect(200)).body).toEqual({ others: [] });
        expect((await prisma.inboxItem.findUnique({ where: { id: row.id } }))!.ownerStaffId).toBeNull();
      } finally {
        clock.at = null;
      }
    });

    it("another agent's item is 404 and HR is 403", async () => {
      const row = await item({ ownerStaffId: ids.A1 });
      // Inbox presence: another agent's item is 404 for an agent
      await post(`/inbox/items/${row.id}/presence`, 'A2').expect(404);
      await post(`/inbox/items/${row.id}/presence`, 'HR').expect(403);
    });
  });
});
