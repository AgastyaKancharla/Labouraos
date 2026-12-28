import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { DAY_MS, istDayKey } from '../ceo-portal/ceo-common';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { Tiles } from './job-seeker-list.types';

jest.setTimeout(180000);

/**
 * The one job seeker list (one-page rollout, 28 Dec 2026). The database is shared with other suites, so exact numbers are
 * asserted through one call agent's own people (and his Team Lead and Manager, who have only these), with a trade and an
 * area only this run uses.
 */
describe('GET /lists/job-seekers', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const ts = Date.now();
  const tail = String(ts).slice(-6);
  const TRADE = `Zlist${tail}`;
  const OTHER = `Zother${tail}`;
  const AREA = `Zarea ${tail}`;
  const CITY = `Zcity${tail}`;
  const staffIds: string[] = [];
  const people: Record<string, { id: string; token: string }> = {};
  const ids: Record<string, string> = {};
  const businessIds: string[] = [];
  const vacancyIds: string[] = [];
  const conversations: string[] = [];

  const ago = (days: number) => new Date(Date.now() - days * DAY_MS - 3000);
  const phone = (n: number) => `+917${tail}${String(n).padStart(3, '0')}`;

  async function mk(key: string, role: string, o: { reportsToId?: string; teamLeadId?: string; callLane?: string } = {}) {
    const staff = await prisma.staff.create({
      data: {
        code: `JSL-${key}-${ts}`, name: `Jsl ${key}`, email: `jsl_${key}_${ts}@laboura.local`, role, passwordHash: 'hash', status: 'active',
        reportsToId: o.reportsToId ?? null, teamLeadId: o.teamLeadId ?? null, callLane: o.callLane ?? null, city: CITY,
      },
    });
    staffIds.push(staff.id);
    const session = await prisma.staffSession.create({
      data: { staffId: staff.id, expiresAt: new Date(Date.now() + 15 * 60 * 1000), absoluteExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000), lastActivityAt: new Date() },
    });
    const payload: JwtPayload = { sub: staff.id, role, email: staff.email, code: staff.code, teamLeadId: staff.teamLeadId, sid: session.id };
    people[key] = { id: staff.id, token: jwt.sign(payload, { expiresIn: '15m' }) };
    return staff;
  }
  const get = (who: string, path = '', query: Record<string, string> = {}) =>
    request(app.getHttpServer()).get(`/lists/job-seekers${path}`).query(query).set('Authorization', `Bearer ${people[who].token}`);

  async function seeker(key: string, n: number, o: { owner?: string; daysAgo?: number; status?: string; consent?: boolean; paid?: number; startedDaysAgo?: number; trade?: string; area?: string } = {}) {
    const createdAt = ago(o.daysAgo ?? 0);
    const paidAt = o.paid ? createdAt : null;
    const row = await prisma.jobSeeker.create({
      data: {
        code: `JS-L${tail}-${key}`, name: `Jsl Seeker ${key}`, phone: phone(n), status: o.status ?? 'lead', city: CITY, phoneVerified: true,
        minSalary: 1800000, maxSalary: 2200000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        registeredByStaffId: people[o.owner ?? 'agent'].id, createdAt, locality: o.area ?? null,
        paymentReceivedAt: paidAt, guaranteeStartsAt: o.startedDaysAgo === undefined ? null : ago(o.startedDaysAgo),
      },
    });
    ids[key] = row.id;
    await prisma.jobSeekerTrade.create({ data: { jobSeekerId: row.id, trade: o.trade ?? TRADE, isPrimary: true } });
    if (o.consent) {
      for (const purpose of JOB_SEEKER_REQUIRED_CONSENT_PURPOSES) {
        await prisma.consent.create({ data: { subjectType: 'job_seeker', subjectId: row.id, purpose, granted: true, grantedAt: createdAt, noticeVersion: '1', language: 'en', method: 'sms_link' } });
      }
    }
    if (o.paid) await pay(key, 'activation', o.paid, 'succeeded');
    return row.id;
  }
  async function pay(key: string, type: string, amount: number, status: string) {
    await prisma.payment.create({
      data: {
        code: `PY-L${tail}-${key}-${type}`, type, amount, status, subjectType: 'job_seeker', subjectId: ids[key], jobSeekerId: ids[key],
        confirmedAt: status === 'succeeded' ? new Date() : null,
      },
    });
  }
  async function link(key: string, metadata: object, openedAt: Date | null = null) {
    await prisma.publicLink.create({
      data: { tokenHash: `jsl-${tail}-${key}-${Math.random()}`, purpose: 'registration', subjectType: 'job_seeker', subjectId: ids[key], expiresAt: new Date(Date.now() + DAY_MS), openedAt, metadata, createdByStaffId: people.agent.id },
    });
  }
  async function vacancy(key: string, trade: string, headcount: number) {
    const business = await prisma.business.create({
      data: { code: `BZ-L${tail}-${key}`, name: `Jsl Shop ${key}`, phone: phone(900 + businessIds.length), ownerName: 'Owner', city: CITY },
    });
    businessIds.push(business.id);
    const row = await prisma.vacancy.create({ data: { code: `VC-L${tail}-${key}`, businessId: business.id, tradeSkill: trade, headcount, status: 'open', city: CITY } });
    vacancyIds.push(row.id);
  }

  const paiseKeys = (value: unknown, out: string[] = []): string[] => {
    if (Array.isArray(value)) value.forEach((v) => paiseKeys(v, out));
    else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        // Salary wanted is job salary, not company money.
        if (k.toLowerCase().endsWith('paise') && !k.toLowerCase().startsWith('salary')) out.push(k);
        paiseKeys(v, out);
      }
    }
    return out;
  };

  /** Every tile's parts add up to its total. */
  function addUp(t: Tiles) {
    const j = t.jobSeekers;
    expect(j.paid.total + j.consentNotDone + j.paymentNotPaid.total + j.banned).toBe(j.total);
    expect(j.paid.firstPart + j.paid.fullAtOnce).toBe(j.paid.total);
    expect(t.paidNow.withVacancy + t.paidNow.withoutVacancy).toBe(t.paidNow.total);
    const p = t.promise;
    expect(p.over + p.ends0to5 + p.ends6to15 + p.ends16to30).toBe(p.running);
  }

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await mk('ceo', 'ceo');
    const manager = await mk('manager', 'manager');
    const lead = await mk('lead', 'team_lead', { reportsToId: manager.id });
    await mk('agent', 'call_agent', { teamLeadId: lead.id, reportsToId: lead.id });
    await mk('maker', 'call_agent', { teamLeadId: lead.id, reportsToId: lead.id, callLane: 'matchmaker' });
    await mk('outsider', 'call_agent');
    await mk('finance', 'finance');
    await mk('hr', 'hr');
    await mk('field', 'field_agent');

    // notsent: no link. opened: consent link opened. link99: consent done, ₹99 link sent. nolink: consent done only.
    await seeker('notsent', 1, { area: AREA, daysAgo: 10 });
    await seeker('opened', 2);
    await link('opened', { registrationOnly: true }, new Date());
    await seeker('nolink', 3, { consent: true, status: 'consented' });
    await seeker('link99', 4, { consent: true, status: 'pending_activation' });
    await link('link99', { issuedTo: 'payment_link', firstPaymentPaise: 9900 });
    // waiting: paid ₹99, a vacancy of the work, wrote to us, never called.
    await seeker('waiting', 5, { consent: true, status: 'active', paid: 9900, startedDaysAgo: 26, area: AREA });
    const chat = await prisma.whatsAppConversation.create({
      data: { phone: phone(5), subjectType: 'job_seeker', subjectId: ids.waiting, waitingSince: ago(1), lastInboundAt: ago(1), assignedStaffId: people.agent.id },
    });
    conversations.push(chat.id);
    await prisma.whatsAppMessage.create({ data: { conversationId: chat.id, direction: 'in', kind: 'text', body: `Any leads ₹${tail}`, status: 'received' } });
    // full: paid ₹499, other work (no vacancy), called and answered.
    await seeker('full', 6, { consent: true, status: 'active', paid: 49900, startedDaysAgo: 3, trade: OTHER });
    await prisma.callRecord.create({
      data: { code: `CL-L${tail}-1`, provider: 'mock', providerCallId: `jsl-${tail}-1`, direction: 'outbound', subjectType: 'job_seeker', subjectId: ids.full, staffId: people.agent.id, providerStatus: 'completed', answered: true, startedAt: ago(0) },
    });
    // gone: paid, then 3 hits.
    await seeker('gone', 7, { consent: true, status: 'deactivated', paid: 9900, startedDaysAgo: 12 });
    // banned
    await seeker('banned', 8, { status: 'banned' });
    // someone else's
    await seeker('theirs', 9, { owner: 'outsider' });
    await vacancy('a', TRADE, 3);
  });

  afterAll(async () => {
    const seekerIds = Object.values(ids);
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: conversations } } });
    await prisma.callRecord.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.publicLink.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.consent.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.payment.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.vacancy.deleteMany({ where: { id: { in: vacancyIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await app.close();
  });

  const codes = (body: { rows: Array<{ code: string }> }) => body.rows.map((r) => r.code.split('-')[2]).sort();

  it('lets in the CEO, Manager, Team Lead and call agent only', async () => {
    for (const who of ['ceo', 'manager', 'lead', 'agent']) await get(who).expect(200);
    for (const who of ['finance', 'hr', 'field']) {
      await get(who).expect(403);
      await get(who, '/summary').expect(403);
      await get(who, '/facets').expect(403);
    }
  });

  it('shows each role its own people; the matchmaker lane has none', async () => {
    const mine = ['full', 'gone', 'link99', 'nolink', 'notsent', 'opened', 'waiting'];
    expect(codes((await get('agent').expect(200)).body)).toEqual(mine);
    expect(codes((await get('lead').expect(200)).body)).toEqual(mine);
    expect(codes((await get('manager').expect(200)).body)).toEqual(mine);
    expect((await get('maker').expect(200)).body.total).toBe(0);
    expect((await get('maker', '/summary').expect(200)).body.jobSeekers.total).toBe(0);
    expect(codes((await get('outsider').expect(200)).body)).toEqual(['theirs']);
    const all = (await get('ceo', '', { q: `Jsl Seeker`, pageSize: '100', areas: AREA }).expect(200)).body;
    expect(codes(all)).toEqual(['notsent', 'waiting']);
  });

  it('places each person on a step and says what is happening', async () => {
    const body = (await get('agent', '', { sort: 'name' }).expect(200)).body;
    const row = (key: string) => body.rows.find((r: { id: string }) => r.id === ids[key]);
    expect(row('notsent').step).toBe('consent_not_sent');
    expect(row('opened').step).toBe('consent_opened');
    expect(row('nolink').step).toBe('pay_link_not_sent');
    expect(row('link99').step).toBe('pay_link_not_paid');
    expect(row('link99').now).toContain('₹99 link sent');
    expect(row('waiting')).toMatchObject({ step: 'pool_with_vacancy', attention: 'needs_us', hits: 0, maxHits: 3, phone: phone(5) });
    expect(row('waiting').now).toContain('Waiting for our reply since');
    expect(row('waiting').now).toContain('Any leads');
    expect(row('waiting').vacancies).toMatchObject({ count: 1, first: { business: 'Jsl Shop a', needs: 3 } });
    expect(row('waiting').daysLeft).toBe(4);
    expect(row('full')).toMatchObject({ step: 'pool_no_vacancy', attention: 'on_track' });
    expect(row('gone')).toMatchObject({ step: 'forfeited', statusLabel: 'Forfeited (3 hits)', daysLeft: null });
    expect(body.tabs.needs_us + body.tabs.waiting + body.tabs.on_track + body.tabs.ended).toBe(body.total);
    // A Manager's line names no price and hides an amount typed in a chat.
    const managers = (await get('manager').expect(200)).body;
    expect(JSON.stringify(managers.rows.map((r: { now: string }) => r.now))).not.toMatch(/₹\d/);
    expect(paiseKeys(managers)).toEqual([]);
  });

  it('adds up every tile, with rupees for the CEO only', async () => {
    const agent = (await get('agent', '/summary').expect(200)).body as Tiles & { trades: Array<Record<string, unknown>> };
    addUp(agent);
    expect(agent.jobSeekers).toEqual({ total: 7, paid: { total: 3, firstPart: 2, fullAtOnce: 1, balancePaid: 0 }, consentNotDone: 2, paymentNotPaid: { total: 2, linkNotSent: 1 }, banned: 0 });
    expect(agent.paidNow).toMatchObject({ total: 2, withVacancy: 1, withoutVacancy: 1 });
    expect(agent.promise).toMatchObject({ running: 2, ends0to5: 1, ends16to30: 1, refundable: 2 });
    expect(agent.trades.find((t) => t.trade === TRADE)).toMatchObject({ jobSeekers: 6, paid: 1, vacancies: 1, peopleWanted: 3, hint: 'book_now' });
    expect(agent.trades.find((t) => t.trade === OTHER)).toMatchObject({ jobSeekers: 1, paid: 1, vacancies: 0, hint: 'no_business' });
    expect(paiseKeys(agent)).toEqual([]);

    const manager = (await get('manager', '/summary').expect(200)).body as Tiles;
    addUp(manager);
    expect(manager.jobSeekers).toMatchObject({ total: 8, banned: 1 });
    expect(paiseKeys(manager)).toEqual([]);

    const lead = (await get('lead', '/summary').expect(200)).body as Tiles;
    addUp(lead);
    expect(lead.jobSeekers.banned).toBe(0);
    expect(paiseKeys(lead)).toEqual([]);

    const ceo = (await get('ceo', '/summary').expect(200)).body as Tiles;
    addUp(ceo);
    expect(ceo.promise.refundablePaise).toBeGreaterThanOrEqual(9900 + 49900);
    expect(ceo.promise.refunds).toHaveProperty('paidPaise');
  });

  it('counts by the registered day: one range drives tiles, facets and rows', async () => {
    const day = istDayKey(ago(10));
    const range = { from: day, to: day };
    expect(codes((await get('agent', '', range).expect(200)).body)).toEqual(['notsent']);
    const tiles = (await get('agent', '/summary', range).expect(200)).body as Tiles;
    addUp(tiles);
    expect(tiles.jobSeekers.total).toBe(1);
    expect((await get('agent', '/facets', range).expect(200)).body.total).toBe(1);
    await get('agent', '', { from: '2026-13-01' }).expect(400);
    await get('agent', '', { from: '2026-12-02', to: '2026-12-01' }).expect(400);
    await get('agent', '', { paid: 'maybe' }).expect(400);
  });

  it('gives facet counts that match the rows each option keeps', async () => {
    const facets = (await get('agent', '/facets').expect(200)).body;
    const sum = (list: Array<{ count: number }>) => list.reduce((s, o) => s + o.count, 0);
    expect(sum(facets.step)).toBe(facets.total);
    const checks: Array<[string, string]> = [['paid', 'paid'], ['step', 'step'], ['contact', 'contact'], ['days', 'days'], ['hits', 'hits'], ['salary', 'salary'], ['age', 'age'], ['travel', 'travel'], ['attention', 'attention'], ['trade', 'trade'], ['handledBy', 'handledBy']];
    for (const [facet, param] of checks) {
      for (const option of facets[facet] as Array<{ key: string; count: number }>) {
        const res = await get('agent', '', { [param]: option.key }).expect(200);
        expect([facet, option.key, res.body.total]).toEqual([facet, option.key, option.count]);
      }
    }
    const area = facets.areas.find((a: { name: string }) => a.name === AREA);
    expect((await get('agent', '', { areas: AREA }).expect(200)).body.total).toBe(area.count);
    // Two of one filter: either. Two filters: both.
    expect(codes((await get('agent', '', { paid: 'paid_99,paid_499' }).expect(200)).body)).toEqual(['full', 'gone', 'waiting']);
    expect(codes((await get('agent', '', { paid: 'paid_99', areas: AREA }).expect(200)).body)).toEqual(['waiting']);
    expect((await get('manager', '/facets').expect(200)).body.step.find((o: { key: string }) => o.key === 'banned').count).toBe(1);
    expect(codes((await get('manager', '', { step: 'banned' }).expect(200)).body)).toEqual(['banned']);
    expect((await get('lead', '', { step: 'banned' }).expect(200)).body.total).toBe(0);
  });

  it('refuses the download to a Team Lead and a call agent', async () => {
    await get('lead', '/export').expect(403);
    await get('agent', '/export').expect(403);
    await get('finance', '/export').expect(403);
    await get('ceo', '/export', { format: 'pdf' }).expect(400);
  });

  it("gives a Manager their own people, without money columns, and records it without the search text", async () => {
    const res = await get('manager', '/export', { format: 'csv', what: 'filtered', q: 'Jsl Seeker waiting', paid: 'paid_99' }).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('attachment');
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    const lines = res.text.trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).not.toMatch(/Amount paid|Balance paid|Refunded \(Rs\)/);
    expect(res.text).not.toContain(`₹${tail}`);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { actorId: people.manager.id, action: 'job_seeker.list_exported' } });
    expect(audit.after).toMatchObject({ rows: 1, what: 'filtered', searched: true, filters: { paid: 'paid_99' } });
    expect(JSON.stringify(await prisma.auditLog.findMany({ where: { actorId: people.manager.id } }))).not.toContain('Jsl Seeker waiting');

    const everyone = await get('manager', '/export', { paid: 'paid_99' }).expect(200);
    expect(everyone.text.trim().split('\n')).toHaveLength(1 + 8);
    expect(everyone.text).not.toContain(`JS-L${tail}-theirs`);

    const ceo = await get('ceo', '/export', { what: 'filtered', areas: AREA }).expect(200);
    expect(ceo.text.split('\n')[0]).toContain('Amount paid (Rs)');
    expect(ceo.text).toContain('99.00');
  });
});
