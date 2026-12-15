import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { REVEAL_LIMIT_PER_HOUR } from './hr-people.service';

/** Pre-joining details (15 Dec 2026, plan A2 and A3) against a real database. */
describe('HR pre-joining profile fields and statutory papers', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const ids: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string; code: string }> = {};
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });
  const url = (key: string, tail = '') => `/hr/people/${people[key].id}${tail}`;

  async function make(role: string, key: string) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `PJ-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `PJ ${key} ${stamp}`,
        email: `pj-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Pj-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
        joinedOn: new Date('2026-12-01T00:00:00Z'),
      },
    });
    ids.push(staff.id);
    people[key] = { id: staff.id, code: staff.code };
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['finance', 'finance'], ['call_agent', 'agent'], ['call_agent', 'other']] as const) await make(role, key);
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityCode: { in: Object.values(people).map((p) => p.code) } }] } });
    await prisma.staffDocument.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.staffProfile.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.staff.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  const nominees = [
    { name: 'Lakshmi Devi', relation: 'mother', dateOfBirth: '1968-04-02', sharePercent: 60 },
    { name: 'Ravi Kumar', relation: 'brother', dateOfBirth: '1995-09-11', sharePercent: 40 },
  ];

  it('saves the plain fields and shows them; the personal ones come back only as "set" with a masked email', async () => {
    await request(server()).put(url('agent', '/profile')).set(as('hr')).send({ address: '12 MG Road, Bengaluru 560001' }).expect(200);
    const res = await request(server())
      .put(url('agent', '/profile'))
      .set(as('hr'))
      .send({ gender: 'female', educationLevel: 'graduate', educationYear: 2019, taxRegime: 'new', previousUan: '100123456789', fatherSpouseName: 'Mohan Das', personalEmail: 'Asha.Rao@Example.com', permanentAddress: '4 Temple Street, Mysuru 570001' })
      .expect(200);
    const p = res.body.profile;
    expect(p).toMatchObject({ gender: 'female', educationLevel: 'graduate', educationYear: 2019, taxRegime: 'new', previousUan: '100123456789', fatherSpouseName: { set: true }, personalEmail: { set: true, masked: 'a***@example.com' }, permanentAddress: { set: true, sameAsCurrent: false } });
    const text = JSON.stringify(res.body);
    for (const secret of ['Mohan Das', 'asha.rao@example.com', 'Asha.Rao', 'Temple Street']) expect(text).not.toContain(secret);
  });

  it('keeps the personal values encrypted in the database, not as typed', async () => {
    const row = await prisma.staffProfile.findUniqueOrThrow({ where: { staffId: people.agent.id } });
    for (const col of [row.fatherSpouseNameEnc, row.personalEmailEnc, row.permanentAddressEnc]) {
      expect(col).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
    }
    const dump = JSON.stringify(row);
    for (const secret of ['Mohan Das', 'asha.rao@example.com', 'Temple Street']) expect(dump).not.toContain(secret);
  });

  it('opens each personal value only through the audited "Show", by HR or the CEO', async () => {
    const shown = async (field: string, who = 'hr') => (await request(server()).post(url('agent', '/reveal')).set(as(who)).send({ field }).expect(201)).body;
    expect((await shown('fatherSpouse')).fatherSpouseName).toBe('Mohan Das');
    expect((await shown('personalEmail', 'ceo')).personalEmail).toBe('asha.rao@example.com');
    expect((await shown('permanentAddress')).permanentAddress).toBe('4 Temple Street, Mysuru 570001');
    const audits = await prisma.auditLog.findMany({ where: { actorId: people.hr.id, action: 'hr.profile_revealed', entityCode: people.agent.code } });
    expect(audits.map((a) => a.changedFields).flat()).toEqual(expect.arrayContaining(['fatherSpouse', 'permanentAddress']));
    expect(JSON.stringify(audits)).not.toMatch(/Mohan|Temple|asha/i);
    await request(server()).post(url('agent', '/reveal')).set(as('finance')).send({ field: 'fatherSpouse' }).expect(403);
  });

  it('shares of PF and gratuity nominees must add up to 100; up to 3; a list can be cleared', async () => {
    const put = (body: Record<string, unknown>, who = 'hr') => request(server()).put(url('agent', '/profile')).set(as(who)).send(body);
    await put({ pfNominees: [{ ...nominees[0], sharePercent: 60 }, { ...nominees[1], sharePercent: 30 }] }).expect(400);
    await put({ pfNominees: [{ ...nominees[0], sharePercent: 101 }] }).expect(400);
    await put({ pfNominees: [1, 2, 3, 4].map((n) => ({ name: `Nominee ${n}`, relation: 'other', dateOfBirth: '1990-01-01', sharePercent: 25 })) }).expect(400);
    await put({ pfNominees: [{ ...nominees[0], relation: 'cousin' }] }).expect(400);
    const ok = await put({ pfNominees: nominees, gratuityNominees: [{ ...nominees[0], sharePercent: 100 }] }).expect(200);
    expect(ok.body.profile.pfNominees).toEqual({ set: true, count: 2 });
    expect(ok.body.profile.gratuityNominees).toEqual({ set: true, count: 1 });
    expect(JSON.stringify(ok.body)).not.toContain('Lakshmi');
    const shown = await request(server()).post(url('agent', '/reveal')).set(as('hr')).send({ field: 'pfNominees' }).expect(201);
    expect(shown.body.rows).toEqual(nominees);
    const raw = await prisma.staffProfile.findUniqueOrThrow({ where: { staffId: people.agent.id } });
    expect(JSON.stringify(raw)).not.toContain('Lakshmi');
    const cleared = await put({ gratuityNominees: [] }).expect(200);
    expect(cleared.body.profile.gratuityNominees).toEqual({ set: false, count: 0 });
  });

  it('keeps ESI family details encrypted too, and refuses a bad date or an Aadhaar-shaped number in any text', async () => {
    const put = (body: Record<string, unknown>) => request(server()).put(url('agent', '/profile')).set(as('hr')).send(body);
    const ok = await put({ esiFamily: [{ name: 'Meena Rao', relation: 'spouse', dateOfBirth: '1996-02-14' }] }).expect(200);
    expect(ok.body.profile.esiFamily).toEqual({ set: true, count: 1 });
    expect(JSON.stringify(await prisma.staffProfile.findUniqueOrThrow({ where: { staffId: people.agent.id } }))).not.toContain('Meena');
    await put({ esiFamily: [{ name: 'Meena Rao', relation: 'spouse', dateOfBirth: '2999-02-14' }] }).expect(400);
    await put({ esiFamily: [{ name: 'Meena Rao', relation: 'spouse', dateOfBirth: '1996-02-14', extra: 'x' }] }).expect(400);
    await put({ fatherSpouseName: 'Mohan 1234 5678 9012' }).expect(400);
    await put({ permanentAddress: 'House 2345 6789 0123 Mysuru' }).expect(400);
    await put({ previousUan: '234567890123' }).expect(400);
    await put({ gender: 'x' }).expect(400);
    await put({ educationYear: 1900 }).expect(400);
    await put({ taxRegime: 'both' }).expect(400);
    await put({ personalEmail: 'not-an-email' }).expect(400);
  });

  it('has no field for Aadhaar, religion, caste, marital status or health', async () => {
    for (const key of ['aadhaar', 'aadhaarNumber', 'religion', 'caste', 'maritalStatus', 'health', 'bloodGroup']) {
      await request(server()).put(url('agent', '/profile')).set(as('hr')).send({ [key]: 'x' }).expect(400);
    }
    const columns = (await prisma.$queryRaw<{ column_name: string }[]>`SELECT column_name FROM information_schema.columns WHERE table_name = 'StaffProfile'`).map((c) => c.column_name.toLowerCase());
    expect(columns.filter((c) => /aadhaar|aadhar|religion|caste|marital|health|blood/.test(c))).toEqual([]);
  });

  it('"Same as current" copies the current address into the permanent one', async () => {
    const res = await request(server()).put(url('other', '/profile')).set(as('hr')).send({ permanentSameAsCurrent: true }).expect(400);
    expect(JSON.stringify(res.body)).toMatch(/current address first/);
    await request(server()).put(url('other', '/profile')).set(as('hr')).send({ address: '77 Lake View Road, Bengaluru' }).expect(200);
    const ok = await request(server()).put(url('other', '/profile')).set(as('hr')).send({ permanentSameAsCurrent: true }).expect(200);
    expect(ok.body.profile.permanentAddress).toEqual({ set: true, sameAsCurrent: true });
    const shown = await request(server()).post(url('other', '/reveal')).set(as('ceo')).send({ field: 'permanentAddress' }).expect(201);
    expect(shown.body.permanentAddress).toBe('77 Lake View Road, Bengaluru');
  });

  it('the last monthly pay of an earlier job is the CEO\'s: HR cannot enter it and never sees it; the CEO does', async () => {
    const job = { company: 'Acme Staffing', role: 'Telecaller', from: '2022-01-10', to: '2024-03-31' };
    await request(server()).put(url('agent', '/profile')).set(as('hr')).send({ previousJobs: [{ ...job, lastMonthlyPayPaise: 2200000 }] }).expect(400);
    const hrSaved = await request(server()).put(url('agent', '/profile')).set(as('hr')).send({ previousJobs: [job] }).expect(200);
    expect(hrSaved.body.profile.previousJobs).toEqual([job]);
    const ceoSaved = await request(server()).put(url('agent', '/profile')).set(as('ceo')).send({ previousJobs: [{ ...job, lastMonthlyPayPaise: 2200000 }] }).expect(200);
    expect(ceoSaved.body.profile.previousJobs).toEqual([{ ...job, lastMonthlyPayPaise: 2200000 }]);
    const ceoSees = await request(server()).get(url('agent')).set(as('ceo')).expect(200);
    expect(ceoSees.body.profile.previousJobs[0].lastMonthlyPayPaise).toBe(2200000);
    const hrSees = await request(server()).get(url('agent')).set(as('hr')).expect(200);
    expect(JSON.stringify(hrSees.body)).not.toMatch(/2200000|lastMonthlyPay/);
    // HR edits the list again: the stored pay is kept for the same company, never shown to HR.
    const hrEdit = await request(server()).put(url('agent', '/profile')).set(as('hr')).send({ previousJobs: [{ ...job, role: 'Senior telecaller' }] }).expect(200);
    expect(JSON.stringify(hrEdit.body)).not.toMatch(/2200000/);
    const after = await request(server()).get(url('agent')).set(as('ceo')).expect(200);
    expect(after.body.profile.previousJobs[0]).toMatchObject({ role: 'Senior telecaller', lastMonthlyPayPaise: 2200000 });
    await request(server()).put(url('agent', '/profile')).set(as('ceo')).send({ previousJobs: [{ ...job, to: '2021-01-01' }] }).expect(400);
  });

  it('the reveal limit counts the new fields too', async () => {
    const used = await prisma.auditLog.count({ where: { actorId: people.hr.id, action: 'hr.profile_revealed', createdAt: { gte: new Date(Date.now() - 3600_000) } } });
    for (let i = used; i < REVEAL_LIMIT_PER_HOUR; i += 1) await request(server()).post(url('agent', '/reveal')).set(as('hr')).send({ field: 'personalEmail' }).expect(201);
    await request(server()).post(url('agent', '/reveal')).set(as('hr')).send({ field: 'personalEmail' }).expect(429);
    await request(server()).post(url('agent', '/reveal')).set(as('hr')).send({ field: 'esiFamily' }).expect(429);
  });

  it('accepts the new PF, ESI, gratuity and Form 16 papers for every role, none of them required yet (PF from 20 staff)', async () => {
    const before = (await request(server()).get(url('other')).set(as('hr')).expect(200)).body.joiningFile;
    const keys = before.items.map((i: { key: string }) => i.key);
    expect(keys).toEqual(expect.arrayContaining(['pf_form_11', 'pf_form_2', 'esi_declaration', 'gratuity_form_f', 'previous_form_16']));
    expect(before.items.find((i: { key: string }) => i.key === 'pf_form_11')).toMatchObject({ group: 'statutory', required: false, hint: 'Cover the Aadhaar number before scanning', label: 'PF Form 11 (Aadhaar masked; once PF applies, from 20 staff)' });
    await request(server()).put(url('other', '/documents/pf_form_11')).set(as('hr')).send({ status: 'received' }).expect(200);
    await request(server()).put(url('other', '/documents/pf_form_2')).set(as('hr')).send({ status: 'rejected', note: 'Aadhaar not masked' }).expect(200);
    await request(server()).put(url('other', '/documents/esi_declaration')).set(as('hr')).send({ status: 'not_needed', note: 'Salary above the ESI limit' }).expect(200);
    const after = (await request(server()).get(url('other')).set(as('hr')).expect(200)).body.joiningFile;
    // "If it applies" papers never move the required count (owner, 15 Dec 2026: PF only from 20 staff).
    expect(after.requiredDone).toBe(before.requiredDone);
    expect(after.items.find((i: { key: string }) => i.key === 'pf_form_2')).toMatchObject({ state: 'rejected', note: 'Aadhaar not masked' });
  });
});
