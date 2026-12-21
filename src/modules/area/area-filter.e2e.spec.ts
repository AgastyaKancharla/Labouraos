import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';

jest.setTimeout(180000);

/**
 * Owner, 21 Dec 2026: the Area filter on the job seeker and business lists. The picker shows the areas that exist in the
 * data with counts; a job seeker matches by his home area OR a preferred work area; a business by the shop's own area
 * (never a branch); "jp nagar" and "JP Nagar" are one area; the counts are only for the people the role may see.
 */
describe('Area filter on the job seeker and business lists', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const ts = Date.now();
  const tail = String(ts).slice(-6);
  const A = `Zetanagar${tail}`; // in our area list, so the picker uses its spelling
  const B = `Betapura${tail}`;
  const C = `Gammapet${tail}`;
  const staffIds: string[] = [];
  const people: Record<string, { id: string; token: string }> = {};
  const seekers: string[] = [];
  const businesses: string[] = [];
  let areaId = '';

  async function mk(key: string, role: string, extra: Record<string, unknown> = {}) {
    const staff = await prisma.staff.create({
      data: { code: `ARF-${key}-${ts}`, name: `ArF ${key}`, email: `arf_${key}_${ts}@laboura.local`, role, passwordHash: 'hash', status: 'active', ...extra },
    });
    staffIds.push(staff.id);
    const session = await prisma.staffSession.create({
      data: { staffId: staff.id, expiresAt: new Date(Date.now() + 15 * 60 * 1000), absoluteExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000), lastActivityAt: new Date() },
    });
    const payload: JwtPayload = { sub: staff.id, role, email: staff.email, code: staff.code, teamLeadId: staff.teamLeadId, sid: session.id };
    people[key] = { id: staff.id, token: jwt.sign(payload, { expiresIn: '15m' }) };
    return staff;
  }
  const get = (who: string, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${people[who].token}`);
  const phone = (n: number) => `+918${tail}${String(n).padStart(3, '0')}`.slice(0, 13);
  const count = (body: { areas: Array<{ name: string; count: number }> }, name: string) => body.areas.find((a) => a.name === name)?.count;
  const codes = (body: { rows?: Array<{ code?: string }> }) => (body.rows ?? []).map((r) => r.code).sort();

  async function seeker(key: string, n: number, owner: string | null, extra: Record<string, unknown> = {}) {
    const row = await prisma.jobSeeker.create({
      data: {
        code: `JS-ARF-${tail}-${key}`, name: `ArF Seeker ${key}`, phone: phone(n), status: 'lead', city: 'Bengaluru', phoneVerified: true,
        minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: owner, ...extra,
      },
    });
    seekers.push(row.id);
    return row.id;
  }
  async function business(key: string, n: number, owner: string | null, extra: Record<string, unknown> = {}) {
    const row = await prisma.business.create({
      data: { code: `BZ-ARF-${tail}-${key}`, name: `ArF Shop ${key}`, phone: phone(n), ownerName: 'Owner', accountAgentId: owner, verificationStatus: 'verified', ...extra },
    });
    businesses.push(row.id);
    return row.id;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);

    areaId = (await prisma.area.create({ data: { name: A, nameKey: A.toLowerCase(), active: true } })).id;
    const ceo = await mk('ceo', 'ceo');
    const mgr = await mk('mgr', 'manager', { reportsToId: ceo.id });
    const tlA = await mk('tlA', 'team_lead', { reportsToId: mgr.id, city: 'Bengaluru' });
    const tlB = await mk('tlB', 'team_lead', { reportsToId: mgr.id, city: 'Bengaluru' });
    await mk('caA', 'call_agent', { teamLeadId: tlA.id, reportsToId: tlA.id });
    await mk('caB', 'call_agent', { teamLeadId: tlB.id, reportsToId: tlB.id });
    await mk('faA', 'field_agent', { teamLeadId: tlA.id, reportsToId: tlA.id });

    // Team A: s1 lives in A (typed in lower case), s2 lives in B but prefers A, s3 lives in A and prefers A (counts once), s4 lives in C.
    await seeker('1', 1, people.caA.id, { locality: A.toLowerCase(), status: 'active' });
    await seeker('2', 2, people.caA.id, { locality: B, preferredLocalities: [A, C] });
    await seeker('3', 3, people.faA.id, { locality: A, preferredLocalities: [A] });
    await seeker('4', 4, people.caA.id, { locality: C, status: 'active' });
    // Team B: lives in A.
    await seeker('5', 5, people.caB.id, { locality: A });

    // Businesses: shop area counts; a branch in another area does not.
    const b1 = await business('1', 11, people.caA.id, { locality: A });
    await business('2', 12, people.caA.id, { locality: A.toUpperCase() });
    await business('3', 13, people.faA.id, { locality: B });
    await business('4', 14, people.caB.id, { locality: A });
    await prisma.businessBranch.create({ data: { businessId: b1, name: 'Branch', locality: C, contactPersonName: 'X', contactPersonRole: 'Manager', contactPersonPhone: phone(99) } });
  });

  afterAll(async () => {
    await prisma.businessBranch.deleteMany({ where: { businessId: { in: businesses } } });
    await prisma.business.deleteMany({ where: { id: { in: businesses } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekers } } });
    await prisma.area.deleteMany({ where: { id: areaId } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { teamLeadId: null, reportsToId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('CEO job seekers: the picker counts home OR preferred once per person, one area under any spelling', async () => {
    const res = await get('ceo', '/ceo/job-seekers/areas');
    expect(res.status).toBe(200);
    // A: s1 (home, lower case), s2 (preferred), s3 (home + preferred = once), s5 = 4. B: s2 = 1. C: s2 (preferred), s4 (home) = 2.
    expect(count(res.body, A)).toBe(4);
    expect(count(res.body, B)).toBe(1);
    expect(count(res.body, C)).toBe(2);
    expect(res.body.areas.filter((a: { name: string }) => a.name.toLowerCase() === A.toLowerCase())).toHaveLength(1);
    // Biggest first.
    const counts: number[] = res.body.areas.map((a: { count: number }) => a.count);
    expect([...counts].sort((x, y) => y - x)).toEqual(counts);
  });

  it('CEO job seekers: ?areas= picks one or several areas and works with search, status and paging', async () => {
    const one = await get('ceo', `/ceo/job-seekers?areas=${encodeURIComponent(A)}&pageSize=50`);
    expect(codes(one.body)).toEqual([1, 2, 3, 5].map((n) => `JS-ARF-${tail}-${n}`));
    expect(one.body.total).toBe(4);
    // Typed in another case it is the same area.
    const lower = await get('ceo', `/ceo/job-seekers?areas=${encodeURIComponent(A.toLowerCase())}&pageSize=50`);
    expect(lower.body.total).toBe(4);
    const two = await get('ceo', `/ceo/job-seekers?areas=${encodeURIComponent(`${B},${C}`)}&pageSize=50`);
    expect(codes(two.body)).toEqual([2, 4].map((n) => `JS-ARF-${tail}-${n}`));
    const withSearch = await get('ceo', `/ceo/job-seekers?areas=${encodeURIComponent(A)}&search=${encodeURIComponent('ArF Seeker 3')}`);
    expect(codes(withSearch.body)).toEqual([`JS-ARF-${tail}-3`]);
    const withStatus = await get('ceo', `/ceo/job-seekers?areas=${encodeURIComponent(A)}&status=active&pageSize=50`);
    expect(codes(withStatus.body)).toEqual([`JS-ARF-${tail}-1`]);
    const paged = await get('ceo', `/ceo/job-seekers?areas=${encodeURIComponent(A)}&pageSize=2&page=2`);
    expect(paged.body.total).toBe(4);
    expect(paged.body.rows).toHaveLength(2);
    // An area nobody has: nobody.
    const none = await get('ceo', `/ceo/job-seekers?areas=${encodeURIComponent(`Nowhere${tail}`)}`);
    expect(none.body.total).toBe(0);
  });

  it('CEO businesses: the shop\'s own area only (a branch does not count), one area under any spelling', async () => {
    const res = await get('ceo', '/ceo/businesses/areas');
    expect(res.status).toBe(200);
    expect(count(res.body, A)).toBe(3);
    expect(count(res.body, B)).toBe(1);
    expect(count(res.body, C)).toBeUndefined();
    const list = await get('ceo', `/ceo/businesses?areas=${encodeURIComponent(A)}&pageSize=50`);
    expect(codes(list.body)).toEqual([1, 2, 4].map((n) => `BZ-ARF-${tail}-${n}`));
    const branchArea = await get('ceo', `/ceo/businesses?areas=${encodeURIComponent(C)}`);
    expect(branchArea.body.total).toBe(0);
    const both = await get('ceo', `/ceo/businesses?areas=${encodeURIComponent(`${A},${B}`)}&pageSize=50`);
    expect(both.body.total).toBe(4);
  });

  it('Team Lead and Manager: the counts and the list cover only the people they may see', async () => {
    const tl = await get('tlA', '/team-lead/job-seekers/areas?section=team');
    expect(tl.status).toBe(200);
    expect(count(tl.body, A)).toBe(3); // s1, s2, s3 — not team B's s5
    const tlList = await get('tlA', `/team-lead/job-seekers?section=team&areas=${encodeURIComponent(A)}&pageSize=50`);
    expect(codes(tlList.body)).toEqual([1, 2, 3].map((n) => `JS-ARF-${tail}-${n}`));
    const tlBiz = await get('tlA', '/team-lead/businesses/areas?section=team');
    expect(count(tlBiz.body, A)).toBe(2); // b1, b2 — not team B's b4
    const tlBizList = await get('tlA', `/team-lead/businesses?section=team&areas=${encodeURIComponent(A)}&pageSize=50`);
    expect(codes(tlBizList.body)).toEqual([1, 2].map((n) => `BZ-ARF-${tail}-${n}`));
    const mgr = await get('mgr', '/manager/job-seekers/areas?section=team');
    expect(mgr.status).toBe(200);
    expect(count(mgr.body, A)).toBe(4); // his whole tree
    const mgrBiz = await get('mgr', `/manager/businesses?section=team&areas=${encodeURIComponent(B)}`);
    expect(codes(mgrBiz.body)).toEqual([`BZ-ARF-${tail}-3`]);
    // Roles stay closed: a Manager cannot read the Team Lead's, an agent cannot read either.
    expect((await get('mgr', '/team-lead/job-seekers/areas')).status).toBe(403);
    expect((await get('caA', '/ceo/job-seekers/areas')).status).toBe(403);
    expect((await get('caA', '/manager/businesses/areas')).status).toBe(403);
  });

  it('call agent and field agent: only their own people, and the filter works with the search', async () => {
    const ca = await get('caA', '/call-work/my/job-seekers/areas');
    expect(ca.status).toBe(200);
    expect(count(ca.body, A)).toBe(2); // s1, s2 (s3 is the field agent's, s5 team B's)
    const caList = await get('caA', `/call-work/my/job-seekers?areas=${encodeURIComponent(A)}&limit=50`);
    expect(caList.body.results.map((r: { code: string }) => r.code).sort()).toEqual([1, 2].map((n) => `JS-ARF-${tail}-${n}`));
    const caSearch = await get('caA', `/call-work/my/job-seekers?areas=${encodeURIComponent(A)}&q=${encodeURIComponent('ArF Seeker 2')}`);
    expect(caSearch.body.results).toHaveLength(1);
    const caBiz = await get('caA', '/call-work/my/businesses/areas');
    expect(count(caBiz.body, A)).toBe(2);
    const caBizList = await get('caA', `/call-work/my/businesses?areas=${encodeURIComponent(A)}`);
    expect(caBizList.body.results).toHaveLength(2);
    const fa = await get('faA', '/field-work/job-seekers/areas');
    expect(fa.status).toBe(200);
    expect(count(fa.body, A)).toBe(1);
    const faList = await get('faA', `/field-work/job-seekers?areas=${encodeURIComponent(A)}`);
    expect(faList.body.results.map((r: { code: string }) => r.code)).toEqual([`JS-ARF-${tail}-3`]);
    const faBiz = await get('faA', '/field-work/businesses/areas');
    expect(count(faBiz.body, B)).toBe(1);
    expect(count(faBiz.body, A)).toBeUndefined();
    const faBizList = await get('faA', `/field-work/businesses?areas=${encodeURIComponent(B)}`);
    expect(faBizList.body.results).toHaveLength(1);
  });

  it('the answers carry only area names and counts: no phone, no money', async () => {
    const res = await get('ceo', '/ceo/job-seekers/areas');
    for (const area of res.body.areas) expect(Object.keys(area).sort()).toEqual(['count', 'name']);
    expect(JSON.stringify(res.body)).not.toMatch(/phone|₹|paise|amount/i);
  });
});
