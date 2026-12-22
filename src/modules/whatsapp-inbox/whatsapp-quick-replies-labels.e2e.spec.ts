import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { LiveEventsService, LiveMessage } from '../../common/live/live-events.service';
import { WHATSAPP_PROVIDER } from '../../common/whatsapp/whatsapp.interface';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';
import { cleanupWhatsAppData } from './whatsapp-retention';

/** Thursday 22 April 2027, 11:00 IST. */
const DAY_11 = new Date('2027-04-22T05:30:00.000Z');
const MIN = 60_000;

class FrozenClock {
  at = DAY_11;
  now(): Date {
    return this.at;
  }
}

describe('WhatsApp quick replies and chat labels (owner, 18 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let live: LiveEventsService;
  const clock = new FrozenClock();
  const provider = new MockWhatsAppProvider();
  const stamp = String(Date.now());
  const short = stamp.slice(-6);
  const staffIds: string[] = [];
  const convIds: string[] = [];
  const quickIds: string[] = [];
  let starterOrder: Array<{ id: string; sortOrder: number }> = [];
  let n = 0;

  type S = { id: string; role: string; code: string };
  let ceo: S;
  let manager: S;
  let tl: S;
  let otherTl: S;
  let agentA: S;
  let agentB: S;
  let otherAgent: S;
  let fieldAgent: S;
  let finance: S;
  let hr: S;
  let auditor: S;

  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const api = () => request(app.getHttpServer());

  async function makeStaff(role: string, boss?: S): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `QR-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`,
        name: `Quick ${role} ${i}`,
        email: `qr-${role}-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('WhatsApp-Password-1', 4),
        role,
        status: 'active',
        teamLeadId: boss && (role === 'call_agent' || role === 'field_agent') ? boss.id : null,
        reportsToId: boss?.id ?? null,
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }

  /** A chat made straight in the database (the webhook has its own suites): open, inside the 24-hour window. */
  async function makeChat(assigned: S | null, extra: { profileName?: string; unreadCount?: number; lastMessageAt?: Date } = {}) {
    n += 1;
    const c = await prisma.whatsAppConversation.create({
      data: {
        phone: `+9177${short}${String(n).padStart(2, '0')}`,
        profileName: extra.profileName ?? `Label person ${n}`,
        status: 'open',
        assignedStaffId: assigned?.id ?? null,
        lastInboundAt: clock.now(),
        lastMessageAt: extra.lastMessageAt ?? new Date(clock.now().getTime() - n * MIN),
        unreadCount: extra.unreadCount ?? 0,
      },
    });
    convIds.push(c.id);
    return c.id;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WHATSAPP_PROVIDER)
      .useValue(provider)
      .overrideProvider(WhatsAppInboxClock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    live = app.get(LiveEventsService);
    ceo = await makeStaff('ceo');
    manager = await makeStaff('manager', ceo);
    tl = await makeStaff('team_lead', manager);
    otherTl = await makeStaff('team_lead', ceo);
    agentA = await makeStaff('call_agent', tl);
    agentB = await makeStaff('call_agent', tl);
    otherAgent = await makeStaff('call_agent', otherTl);
    fieldAgent = await makeStaff('field_agent', tl);
    finance = await makeStaff('finance', ceo);
    hr = await makeStaff('hr', ceo);
    auditor = await makeStaff('quality_auditor', ceo);
    starterOrder = await prisma.whatsAppQuickReply.findMany({ select: { id: true, sortOrder: true } });
  }, 120000);

  afterAll(async () => {
    await prisma.whatsAppQuickReply.deleteMany({ where: { id: { in: quickIds } } });
    // The migration's starter set gets its order back (the reorder test moves it).
    for (const row of starterOrder) await prisma.whatsAppQuickReply.updateMany({ where: { id: row.id }, data: { sortOrder: row.sortOrder } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  // ---------------------------------------------------------------- Quick replies

  describe('quick replies', () => {
    it('the migration seeds the starter set, switched on, Kannada first with an English line, and everyone who answers in the inbox reads it', async () => {
      for (const who of [agentA, tl, manager, ceo]) {
        const res = await api().get('/whatsapp/quick-replies').set('Authorization', bearer(who)).expect(200);
        const shortcuts = res.body.rows.map((r: { shortcut: string }) => r.shortcut);
        expect(shortcuts).toEqual(expect.arrayContaining(['video', 'paid', 'vacancy', 'call', 'link', 'staff']));
      }
      const res = await api().get('/whatsapp/quick-replies').set('Authorization', bearer(agentA)).expect(200);
      const orders = res.body.rows.map((r: { sortOrder: number }) => r.sortOrder);
      expect(orders).toEqual([...orders].sort((a, b) => a - b));
      for (const r of res.body.rows.filter((x: { shortcut: string }) => ['video', 'paid', 'vacancy', 'call', 'link', 'staff'].includes(x.shortcut))) {
        const [first, second] = r.text.split('\n');
        expect(first).toMatch(/\p{Script=Kannada}/u);
        expect(second).toMatch(/^[\x20-\x7E₹]+$/);
        expect(r.active).toBe(true);
      }
      // No amount but the ₹499 of the Master Guide in the starter texts.
      const starters = res.body.rows.filter((x: { shortcut: string }) => ['video', 'paid', 'vacancy', 'call', 'link', 'staff'].includes(x.shortcut));
      const amounts = starters.flatMap((r: { text: string }) => r.text.match(/₹\s*\d+/g) ?? []);
      expect(new Set(amounts)).toEqual(new Set(['₹499']));
      // Owner, 22 Dec 2026: the process for a business and a job seeker, and the business fee as in the signed agreement.
      const textOf = (shortcut: string) => (res.body.rows as Array<{ shortcut: string; text: string }>).find((r) => r.shortcut === shortcut)?.text ?? '';
      expect(textOf('bizprocess')).toMatch(/Laboura ID[\s\S]*vacancy[\s\S]*agreement[\s\S]*payment/);
      expect(textOf('jobprocess')).toMatch(/Laboura ID[\s\S]*consent link[\s\S]*payment link/);
      for (const part of ['first person is ₹499', 'no replacement or refund', 'within 15 days', "15% of the first month's salary", '60-day guarantee', '2 free replacements']) expect(textOf('fees')).toContain(part);
    });

    it('only the CEO and the Manager manage them: every other role is refused (403) and nothing is written', async () => {
      const someId = starterOrder[0]!.id;
      for (const who of [agentA, tl, fieldAgent, finance, hr, auditor]) {
        await api().get('/whatsapp/quick-replies/all').set('Authorization', bearer(who)).expect(403);
        await api().post('/whatsapp/quick-replies').set('Authorization', bearer(who)).send({ shortcut: `deny${short}`, title: 'No', text: 'No' }).expect(403);
        await api().patch(`/whatsapp/quick-replies/${someId}`).set('Authorization', bearer(who)).send({ active: false }).expect(403);
        await api().post('/whatsapp/quick-replies/order').set('Authorization', bearer(who)).send({ ids: [someId] }).expect(403);
      }
      // Field agents, Finance, HR and the Quality Auditor don't answer in the inbox, so they don't read them either.
      for (const who of [fieldAgent, finance, hr, auditor]) await api().get('/whatsapp/quick-replies').set('Authorization', bearer(who)).expect(403);
      await api().get('/whatsapp/quick-replies').expect(401);
      expect(await prisma.whatsAppQuickReply.count({ where: { shortcut: `deny${short}` } })).toBe(0);
      expect(await prisma.whatsAppQuickReply.count({ where: { id: someId, active: false } })).toBe(0);
    });

    it('the CEO adds one in Kannada (shortcut cleaned to lower case), it goes last and the audit log keeps its values', async () => {
      const text = 'ನಮಸ್ಕಾರ! ನಾಳೆ ಕರೆ ಮಾಡುತ್ತೇವೆ.\nHello! We will call you tomorrow.';
      const res = await api().post('/whatsapp/quick-replies').set('Authorization', bearer(ceo)).send({ shortcut: ` /Tmrw-${short} `, title: '  Call   tomorrow ', text }).expect(201);
      quickIds.push(res.body.id);
      expect(res.body).toMatchObject({ shortcut: `tmrw-${short}`, title: 'Call tomorrow', text, active: true });
      const max = await prisma.whatsAppQuickReply.aggregate({ _max: { sortOrder: true } });
      expect(res.body.sortOrder).toBe(max._max.sortOrder);
      const row = await prisma.whatsAppQuickReply.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row).toMatchObject({ createdByStaffId: ceo.id, updatedByStaffId: ceo.id });
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'whatsapp.quick_reply_created', entityCode: res.body.id } });
      expect(audit).toMatchObject({ actorId: ceo.id, entityType: 'whatsapp_quick_reply', before: null });
      expect(audit.after).toMatchObject({ shortcut: `tmrw-${short}`, title: 'Call tomorrow', text, active: true });
    });

    it('checks what it is given: shortcut, name, words (1000 characters at most), active, and a shortcut in use (409)', async () => {
      const post = (body: Record<string, unknown>) => api().post('/whatsapp/quick-replies').set('Authorization', bearer(manager)).send(body);
      await post({ shortcut: 'two words', title: 'A', text: 'A' }).expect(400);
      await post({ shortcut: 'naïve', title: 'A', text: 'A' }).expect(400);
      await post({ shortcut: '-dash', title: 'A', text: 'A' }).expect(400);
      await post({ shortcut: 'x'.repeat(31), title: 'A', text: 'A' }).expect(400);
      await post({ shortcut: `ok${short}`, title: '   ', text: 'A' }).expect(400);
      await post({ shortcut: `ok${short}`, title: 'x'.repeat(61), text: 'A' }).expect(400);
      await post({ shortcut: `ok${short}`, title: 'A', text: '  ' }).expect(400);
      await post({ shortcut: `ok${short}`, title: 'A', text: 'ಕ'.repeat(1001) }).expect(400);
      await post({ shortcut: `ok${short}`, title: 'A', text: 'A', active: 'yes' }).expect(400);
      const taken = await post({ shortcut: 'VIDEO', title: 'Again', text: 'Again' }).expect(409);
      expect(taken.body.code).toBe('SHORTCUT_TAKEN');
      // 1000 Kannada letters is fine (counted as letters, not bytes); a Manager may add too.
      const ok = await post({ shortcut: `long${short}`, title: 'Long', text: 'ಕ'.repeat(1000), active: false }).expect(201);
      quickIds.push(ok.body.id);
      expect(ok.body.active).toBe(false);
    });

    it('editing keeps the before and after values; switching off hides it from the composer but keeps it on the management list', async () => {
      const id = quickIds[0]!;
      const edited = await api().patch(`/whatsapp/quick-replies/${id}`).set('Authorization', bearer(manager)).send({ text: 'ನಾಳೆ ಕರೆ.\nWe call tomorrow.' }).expect(200);
      expect(edited.body.text).toBe('ನಾಳೆ ಕರೆ.\nWe call tomorrow.');
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'whatsapp.quick_reply_updated', entityCode: id } });
      expect(audit).toMatchObject({ actorId: manager.id, changedFields: ['text'] });
      expect(audit.before).toMatchObject({ text: 'ನಮಸ್ಕಾರ! ನಾಳೆ ಕರೆ ಮಾಡುತ್ತೇವೆ.\nHello! We will call you tomorrow.' });
      expect(audit.after).toMatchObject({ text: 'ನಾಳೆ ಕರೆ.\nWe call tomorrow.' });
      expect((await prisma.whatsAppQuickReply.findUniqueOrThrow({ where: { id } })).updatedByStaffId).toBe(manager.id);

      // The same values again change nothing and write no audit row.
      await api().patch(`/whatsapp/quick-replies/${id}`).set('Authorization', bearer(manager)).send({ text: 'ನಾಳೆ ಕರೆ.\nWe call tomorrow.' }).expect(200);
      expect(await prisma.auditLog.count({ where: { entityCode: id, action: { startsWith: 'whatsapp.quick_reply_' } } })).toBe(2);

      await api().patch(`/whatsapp/quick-replies/${id}`).set('Authorization', bearer(ceo)).send({ active: false }).expect(200);
      expect(await prisma.auditLog.count({ where: { action: 'whatsapp.quick_reply_switched_off', entityCode: id } })).toBe(1);
      const composer = await api().get('/whatsapp/quick-replies').set('Authorization', bearer(agentA)).expect(200);
      expect(composer.body.rows.map((r: { id: string }) => r.id)).not.toContain(id);
      const all = await api().get('/whatsapp/quick-replies/all').set('Authorization', bearer(manager)).expect(200);
      expect(all.body.rows.find((r: { id: string }) => r.id === id)).toMatchObject({ active: false });

      await api().patch(`/whatsapp/quick-replies/${id}`).set('Authorization', bearer(ceo)).send({ active: true, shortcut: 'paid' }).expect(409);
      await api().patch(`/whatsapp/quick-replies/${id}`).set('Authorization', bearer(ceo)).send({ title: '' }).expect(400);
      await api().patch('/whatsapp/quick-replies/no-such-id').set('Authorization', bearer(ceo)).send({ active: true }).expect(404);
      await api().patch(`/whatsapp/quick-replies/${id}`).set('Authorization', bearer(ceo)).send({ active: true }).expect(200);
      expect(await prisma.auditLog.count({ where: { action: 'whatsapp.quick_reply_switched_on', entityCode: id } })).toBe(1);
    });

    it('reorders the whole list (switched-off ones too), audited; a list that changed meanwhile is 409, a repeated id 400', async () => {
      const all = await api().get('/whatsapp/quick-replies/all').set('Authorization', bearer(ceo)).expect(200);
      const ids: string[] = all.body.rows.map((r: { id: string }) => r.id);
      const mine = quickIds[0]!;
      const wanted = [mine, ...ids.filter((id) => id !== mine)];
      const res = await api().post('/whatsapp/quick-replies/order').set('Authorization', bearer(ceo)).send({ ids: wanted }).expect(200);
      expect(res.body.rows.map((r: { id: string }) => r.id)).toEqual(wanted);
      expect(res.body.rows.map((r: { sortOrder: number }) => r.sortOrder)).toEqual(wanted.map((_, i) => i + 1));
      const composer = await api().get('/whatsapp/quick-replies').set('Authorization', bearer(agentA)).expect(200);
      expect(composer.body.rows[0].id).toBe(mine);
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'whatsapp.quick_replies_reordered', actorId: ceo.id } });
      expect((audit.after as { order: string[] }).order[0]).toBe(`tmrw-${short}`);
      expect((audit.before as { order: string[] }).order).not.toEqual((audit.after as { order: string[] }).order);

      const missing = await api().post('/whatsapp/quick-replies/order').set('Authorization', bearer(manager)).send({ ids: wanted.slice(1) }).expect(409);
      expect(missing.body.code).toBe('LIST_CHANGED');
      await api().post('/whatsapp/quick-replies/order').set('Authorization', bearer(manager)).send({ ids: [...wanted.slice(1), 'not-a-quick-reply'] }).expect(409);
      await api().post('/whatsapp/quick-replies/order').set('Authorization', bearer(manager)).send({ ids: [wanted[0], ...wanted.slice(0, -1)] }).expect(400);
      await api().post('/whatsapp/quick-replies/order').set('Authorization', bearer(manager)).send({ ids: 'all' }).expect(400);
      await api().post('/whatsapp/quick-replies/order').set('Authorization', bearer(manager)).send({ ids: [] }).expect(400);
    });
  });

  // ---------------------------------------------------------------- Labels

  describe('chat labels Paid / Vacancy / Future', () => {
    const chats: { a?: string; a2?: string; unassigned?: string; other?: string } = {};

    beforeAll(async () => {
      chats.a = await makeChat(agentA, { profileName: `Ravi Labelled ${short}`, unreadCount: 2 });
      chats.a2 = await makeChat(agentA, { profileName: `Suma Plain ${short}` });
      chats.unassigned = await makeChat(null);
      chats.other = await makeChat(otherAgent);
    });

    it('the assigned agent puts a label on: audited with before and after, a live update to that agent, and a repeat writes nothing', async () => {
      const events: LiveMessage[] = [];
      const sub = live.streamFor(agentA.id).subscribe((e) => events.push(e));
      const res = await api().post(`/whatsapp/conversations/${chats.a}/labels`).set('Authorization', bearer(agentA)).send({ label: 'paid', on: true }).expect(200);
      expect(res.body).toEqual({ labels: ['paid'] });
      await api().post(`/whatsapp/conversations/${chats.a}/labels`).set('Authorization', bearer(agentA)).send({ label: 'Paid', on: true }).expect(200);
      sub.unsubscribe();
      expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: chats.a } })).labels).toEqual(['paid']);
      const audits = await prisma.auditLog.findMany({ where: { entityCode: chats.a, action: { startsWith: 'whatsapp.conversation_label' } } });
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({ actorId: agentA.id, action: 'whatsapp.conversation_label_added', entityType: 'whatsapp_conversation', before: { labels: [] }, after: { labels: ['paid'] } });
      expect(events.filter((e) => e.type === 'whatsapp_update').map((e) => e.data.conversationId)).toEqual([chats.a]);
    });

    it('seniors in scope may label it too (the agent hears it live); labels come back in the fixed order', async () => {
      const events: LiveMessage[] = [];
      const sub = live.streamFor(agentA.id).subscribe((e) => events.push(e));
      const mine: LiveMessage[] = [];
      const own = live.streamFor(tl.id).subscribe((e) => mine.push(e));
      await api().post(`/whatsapp/conversations/${chats.a}/labels`).set('Authorization', bearer(tl)).send({ label: 'future', on: true }).expect(200);
      await api().post(`/whatsapp/conversations/${chats.a}/labels`).set('Authorization', bearer(manager)).send({ label: 'vacancy', on: true }).expect(200);
      const res = await api().post(`/whatsapp/conversations/${chats.a}/labels`).set('Authorization', bearer(ceo)).send({ label: 'future', on: false }).expect(200);
      sub.unsubscribe();
      own.unsubscribe();
      expect(res.body).toEqual({ labels: ['paid', 'vacancy'] });
      expect(events.filter((e) => e.type === 'whatsapp_update')).toHaveLength(3);
      expect(mine.filter((e) => e.type === 'whatsapp_update')).toHaveLength(1);
      const removed = await prisma.auditLog.findFirstOrThrow({ where: { entityCode: chats.a, action: 'whatsapp.conversation_label_removed' } });
      expect(removed).toMatchObject({ actorId: ceo.id, before: { labels: ['paid', 'vacancy', 'future'] }, after: { labels: ['paid', 'vacancy'] } });
      // Taking off a label that is not there writes nothing.
      await api().post(`/whatsapp/conversations/${chats.a}/labels`).set('Authorization', bearer(ceo)).send({ label: 'future', on: false }).expect(200);
      expect(await prisma.auditLog.count({ where: { entityCode: chats.a, action: 'whatsapp.conversation_label_removed' } })).toBe(1);
    });

    it('refuses anyone who may not act on the chat, and anything outside the fixed set', async () => {
      // WhatsApp labels: another agent's conversation is 404
      await api().post(`/whatsapp/conversations/${chats.other}/labels`).set('Authorization', bearer(agentA)).send({ label: 'paid', on: true }).expect(404);
      await api().post(`/whatsapp/conversations/${chats.a}/labels`).set('Authorization', bearer(agentB)).send({ label: 'paid', on: true }).expect(404);
      // Another team's Team Lead does not see it either.
      await api().post(`/whatsapp/conversations/${chats.a}/labels`).set('Authorization', bearer(otherTl)).send({ label: 'paid', on: true }).expect(404);
      // An agent sees an unassigned chat (to take it) but does not act on it until it is theirs.
      const notYours = await api().post(`/whatsapp/conversations/${chats.unassigned}/labels`).set('Authorization', bearer(agentA)).send({ label: 'paid', on: true }).expect(403);
      expect(notYours.body.code).toBe('NOT_YOURS');
      for (const who of [fieldAgent, finance, hr, auditor]) {
        await api().post(`/whatsapp/conversations/${chats.a}/labels`).set('Authorization', bearer(who)).send({ label: 'paid', on: true }).expect(403);
      }
      await api().post(`/whatsapp/conversations/${chats.a}/labels`).set('Authorization', bearer(agentA)).send({ label: 'vip', on: true }).expect(400);
      await api().post(`/whatsapp/conversations/${chats.a}/labels`).set('Authorization', bearer(agentA)).send({ label: 'paid' }).expect(400);
      await api().post(`/whatsapp/conversations/${chats.a}/labels`).set('Authorization', bearer(agentA)).send({ label: ['paid'], on: true }).expect(400);
      expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: chats.unassigned } })).labels).toEqual([]);
      expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: chats.other } })).labels).toEqual([]);
    });

    it('the list shows the labels and filters on ?label=, together with the chips, the search and the paging', async () => {
      await api().post(`/whatsapp/conversations/${chats.other}/labels`).set('Authorization', bearer(otherAgent)).send({ label: 'paid', on: true }).expect(200);
      const list = await api().get('/whatsapp/conversations').set('Authorization', bearer(agentA)).expect(200);
      const rowA = list.body.rows.find((r: { id: string }) => r.id === chats.a);
      expect(rowA.labels).toEqual(['paid', 'vacancy']);
      expect(list.body.rows.find((r: { id: string }) => r.id === chats.a2).labels).toEqual([]);

      const paid = await api().get('/whatsapp/conversations').query({ label: 'paid' }).set('Authorization', bearer(agentA)).expect(200);
      expect(paid.body.rows.map((r: { id: string }) => r.id)).toContain(chats.a);
      // Another agent's paid chat stays out of this agent's list (visibility first).
      expect(paid.body.rows.map((r: { id: string }) => r.id)).not.toContain(chats.other);
      expect(paid.body.rows.map((r: { id: string }) => r.id)).not.toContain(chats.a2);
      expect(paid.body.rows.every((r: { labels: string[] }) => r.labels.includes('paid'))).toBe(true);

      const future = await api().get('/whatsapp/conversations').query({ label: 'future' }).set('Authorization', bearer(agentA)).expect(200);
      expect(future.body.rows.map((r: { id: string }) => r.id)).not.toContain(chats.a);
      const unreadPaid = await api().get('/whatsapp/conversations').query({ label: 'paid', filter: 'unread' }).set('Authorization', bearer(agentA)).expect(200);
      expect(unreadPaid.body.rows.map((r: { id: string }) => r.id)).toContain(chats.a);
      const searched = await api().get('/whatsapp/conversations').query({ label: 'vacancy', q: `Ravi Labelled ${short}` }).set('Authorization', bearer(agentA)).expect(200);
      expect(searched.body.rows.map((r: { id: string }) => r.id)).toEqual([chats.a]);
      const searchedOther = await api().get('/whatsapp/conversations').query({ label: 'vacancy', q: `Suma Plain ${short}` }).set('Authorization', bearer(agentA)).expect(200);
      expect(searchedOther.body.rows).toEqual([]);

      // The CEO sees both paid chats; paging one at a time walks them all once.
      const ceoPaid = await api().get('/whatsapp/conversations').query({ label: 'paid', limit: 100 }).set('Authorization', bearer(ceo)).expect(200);
      expect(ceoPaid.body.rows.map((r: { id: string }) => r.id)).toEqual(expect.arrayContaining([chats.a, chats.other]));
      const paged: string[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 200; i += 1) {
        const page: request.Response = await api().get('/whatsapp/conversations').query({ label: 'paid', limit: 1, ...(cursor ? { cursor } : {}) }).set('Authorization', bearer(ceo)).expect(200);
        paged.push(...page.body.rows.map((r: { id: string }) => r.id));
        cursor = page.body.nextCursor;
        if (!cursor) break;
      }
      expect(paged).toEqual(ceoPaid.body.rows.map((r: { id: string }) => r.id));

      await api().get('/whatsapp/conversations').query({ label: 'vip' }).set('Authorization', bearer(agentA)).expect(400);
    });

    it('22 Dec 2026: a business chat carries its vacancies that are not closed, with the pay; another chat carries none', async () => {
      const id = await makeChat(agentA);
      expect((await api().get(`/whatsapp/conversations/${id}`).set('Authorization', bearer(agentA)).expect(200)).body.vacancies).toBeNull();
      const business = await prisma.business.create({ data: { code: `BZ-V${short}${Date.now() % 1000}`, name: 'Vacancy Cafe', phone: `+9166${short}99`, locality: 'JP Nagar', city: 'Bengaluru' } });
      try {
        const make = (n: number, status: string) => prisma.vacancy.create({ data: { code: `VC-V${short}${n}${Date.now() % 1000}`, businessId: business.id, tradeSkill: `Cook ${n}`, headcount: n, salaryMinPaise: 2500000, salaryMaxPaise: 3500000, salaryPeriod: 'monthly', status } });
        await make(1, 'open');
        await make(2, 'closed');
        await prisma.whatsAppConversation.update({ where: { id }, data: { subjectType: 'business', subjectId: business.id } });
        const res = await api().get(`/whatsapp/conversations/${id}`).set('Authorization', bearer(agentA)).expect(200);
        expect(res.body.vacancies).toEqual([expect.objectContaining({ tradeSkill: 'Cook 1', headcount: 1, salaryMinPaise: 2500000, salaryMaxPaise: 3500000, salaryPeriod: 'monthly', status: 'open' })]);
      } finally {
        await prisma.whatsAppConversation.update({ where: { id }, data: { subjectType: null, subjectId: null } });
        await prisma.vacancy.deleteMany({ where: { businessId: business.id } });
        await prisma.business.delete({ where: { id: business.id } });
      }
    });

    it('the chat shows its labels and who may change them', async () => {
      const mine = await api().get(`/whatsapp/conversations/${chats.a}`).set('Authorization', bearer(agentA)).expect(200);
      expect(mine.body).toMatchObject({ labels: ['paid', 'vacancy'], canLabel: true });
      const toTake = await api().get(`/whatsapp/conversations/${chats.unassigned}`).set('Authorization', bearer(agentA)).expect(200);
      expect(toTake.body).toMatchObject({ labels: [], canLabel: false });
      const senior = await api().get(`/whatsapp/conversations/${chats.unassigned}`).set('Authorization', bearer(tl)).expect(200);
      expect(senior.body.canLabel).toBe(true);
    });

    it('closing keeps the labels (closed list filters on them, and they can still change); anonymisation clears them', async () => {
      await api().post(`/whatsapp/conversations/${chats.a}/outcome`).set('Authorization', bearer(agentA)).send({ outcome: 'answered_question' }).expect(200);
      expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: chats.a } })).labels).toEqual(['paid', 'vacancy']);
      const closed = await api().get('/whatsapp/conversations').query({ status: 'closed', label: 'vacancy' }).set('Authorization', bearer(agentA)).expect(200);
      expect(closed.body.rows.map((r: { id: string }) => r.id)).toContain(chats.a);
      await api().post(`/whatsapp/conversations/${chats.a}/labels`).set('Authorization', bearer(agentA)).send({ label: 'future', on: true }).expect(200);
      expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: chats.a } })).labels).toEqual(['paid', 'vacancy', 'future']);

      // A new lead silent for 23 months is anonymised with its labels.
      const old = new Date(clock.now().getTime() - 800 * 24 * 60 * MIN);
      await prisma.whatsAppConversation.update({ where: { id: chats.a2 }, data: { labels: ['future'], lastInboundAt: old, lastMessageAt: old } });
      await cleanupWhatsAppData(prisma, clock.now(), false, async () => new Set());
      const gone = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: chats.a2 } });
      expect(gone.phone.startsWith('anon:')).toBe(true);
      expect(gone.labels).toEqual([]);
    });
  });
});
