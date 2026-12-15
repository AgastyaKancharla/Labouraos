import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash } from 'node:crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { encryptHrValue } from '../hr/hr-pii';
import { HrLettersSeedService } from './hr-letters-seed.service';
import { SEED_POLICIES, SEED_TEMPLATES } from './letter-seed';

type Binary = { body: Buffer; headers: Record<string, string> };
const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

/** HR wave 3 against a real database: draft/approved wording, issuing letters, HR never seeing money, policy sign-off. */
describe('HR letters and policy sign-off (HR wave 3)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string; code: string; name: string }> = {};
  const extraTemplateKeys: string[] = [];
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });
  const seededKeys = SEED_TEMPLATES.map((t) => t.key);
  const policyKeys = SEED_POLICIES.map((p) => p.key);
  const PAY = { probation: { basicPaise: 1_200_000, hraPaise: 0, otherPaise: 0 }, confirmed: { basicPaise: 900_000, hraPaise: 600_000, otherPaise: 300_000 } };

  async function makeStaff(role: string, key: string, extra: { teamLeadId?: string } = {}) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `HRL-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `Hrl${key} Person${counter}`,
        email: `hrl-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Hrl-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
        joinedOn: new Date('2026-12-01T00:00:00Z'),
        teamLeadId: extra.teamLeadId ?? null,
      },
    });
    staffIds.push(staff.id);
    people[key] = { id: staff.id, code: staff.code, name: staff.name };
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    return staff;
  }

  const resetSeeded = async () => {
    await prisma.hrLetterTemplate.deleteMany({ where: { key: { in: [...seededKeys, ...extraTemplateKeys] }, version: { gt: 1 } } });
    await prisma.hrLetterTemplate.deleteMany({ where: { key: { in: extraTemplateKeys } } });
    await prisma.hrLetterTemplate.updateMany({ where: { key: { in: seededKeys } }, data: { status: 'draft', approvedByStaffId: null, approvedAt: null } });
    await prisma.hrPolicy.deleteMany({ where: { key: { in: policyKeys }, version: { gt: 1 } } });
    await prisma.hrPolicy.updateMany({ where: { key: { in: policyKeys } }, data: { status: 'draft', approvedByStaffId: null, approvedAt: null } });
  };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await resetSeeded();
    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['finance', 'finance'], ['manager', 'manager'], ['team_lead', 'team_lead']] as const) await makeStaff(role, key);
    await makeStaff('call_agent', 'agent', { teamLeadId: people.team_lead.id });
    await prisma.staffProfile.create({ data: { staffId: people.agent.id, designation: 'Call Agent', noticeDays: 30, legalName: `Hrl Legal Name ${stamp}` } });
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await resetSeeded();
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: Object.values(people).map((p) => p.code) } }] } });
    await prisma.hrJoinerRequest.deleteMany({ where: { OR: [{ staffId: { in: staffIds } }, { requestedByStaffId: { in: staffIds } }] } });
    await prisma.staffLetter.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffPolicyAcceptance.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffProfile.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const url = (key: string, tail = '') => `/hr/people/${people[key].id}${tail}`;
  const approve = (key: string, version = 1, who = 'ceo') => request(server()).put(`/hr/letter-templates/${key}/approve`).set(as(who)).send({ version });
  const relieving = { templateKey: 'relieving_letter', inputs: { last_working_day: '2026-12-31', notice_outcome: 'served', statement_issued: true, settlement_date: '2026-12-30' } };

  describe('who may call what', () => {
    it('is for HR and the CEO; approving wording is the CEO alone', async () => {
      for (const who of ['hr', 'ceo']) {
        await request(server()).get('/hr/letter-templates').set(as(who)).expect(200);
        await request(server()).get('/hr/policies').set(as(who)).expect(200);
        await request(server()).get('/hr/policies/pending-count').set(as(who)).expect(200);
        await request(server()).get(url('agent', '/letters')).set(as(who)).expect(200);
      }
      for (const who of ['finance', 'manager', 'team_lead', 'agent']) {
        await request(server()).get('/hr/letter-templates').set(as(who)).expect(403);
        await request(server()).get('/hr/policies').set(as(who)).expect(403);
        await request(server()).get('/hr/policies/pending-count').set(as(who)).expect(403);
        await request(server()).get(url('agent', '/letters')).set(as(who)).expect(403);
        await request(server()).post(url('agent', '/letters')).set(as(who)).send(relieving).expect(403);
        await request(server()).post(url('agent', '/policy-acceptances')).set(as(who)).send({ policyKeys: ['code_of_conduct'], method: 'on_screen' }).expect(403);
      }
      await request(server()).get('/hr/letter-templates').expect(401);
      await approve('relieving_letter', 1, 'hr').expect(403);
      await request(server()).put('/hr/policies/code_of_conduct/approve').set(as('hr')).send({ version: 1 }).expect(403);
      await request(server()).post('/hr/letter-templates/relieving_letter/versions').set(as('hr')).send({ body: 'x'.repeat(30) }).expect(403);
      await request(server()).post('/hr/policies/code_of_conduct/versions').set(as('hr')).send({ summary: 'x'.repeat(30) }).expect(403);
      await request(server()).post(url('agent', '/money-letters')).set(as('hr')).send({ templateKey: 'offer_letter' }).expect(403);
    });
  });

  describe('templates are data: draft first, approved by the CEO', () => {
    it('has every drafted letter and policy as a draft version 1 that nobody can use yet', async () => {
      const res = await request(server()).get('/hr/letter-templates').set(as('hr')).expect(200);
      const keys = res.body.templates.map((t: { key: string }) => t.key);
      for (const k of seededKeys) expect(keys).toContain(k);
      const relievingTemplate = res.body.templates.find((t: { key: string }) => t.key === 'relieving_letter');
      expect(relievingTemplate.issuableVersion).toBeNull();
      expect(relievingTemplate.versions[0]).toMatchObject({ version: 1, status: 'draft', approvedAt: null });
      const policies = await request(server()).get('/hr/policies').set(as('hr')).expect(200);
      expect(policies.body.policies).toHaveLength(policyKeys.length);
      expect(policies.body.policies.every((p: { latestApprovedVersion: number | null }) => p.latestApprovedVersion === null)).toBe(true);
    });

    it('cannot issue or preview a letter from a draft, even for the CEO', async () => {
      for (const who of ['hr', 'ceo']) {
        const issue = await request(server()).post(url('agent', '/letters')).set(as(who)).send(relieving).expect(409);
        expect(String(issue.body.message)).toMatch(/not been approved/);
        await request(server()).post(url('agent', '/letters/preview')).set(as(who)).send(relieving).expect(409);
        await request(server()).post(url('agent', '/letters')).set(as(who)).send({ ...relieving, templateVersion: 1 }).expect(409);
      }
      expect(await prisma.staffLetter.count({ where: { staffId: people.agent.id } })).toBe(0);
    });

    it('lets only the CEO approve, and records who and when', async () => {
      const res = await approve('relieving_letter').expect(200);
      const t = res.body.templates.find((x: { key: string }) => x.key === 'relieving_letter');
      expect(t.issuableVersion).toBe(1);
      expect(t.versions[0]).toMatchObject({ status: 'approved', approvedByName: people.ceo.name });
      const row = await prisma.hrLetterTemplate.findUnique({ where: { key_version: { key: 'relieving_letter', version: 1 } } });
      expect(row?.approvedByStaffId).toBe(people.ceo.id);
      expect(row?.approvedAt).toBeInstanceOf(Date);
      await approve('relieving_letter', 9).expect(404);
      await request(server()).put('/hr/letter-templates/relieving_letter/approve').set(as('ceo')).send({}).expect(400);
    });

    it('refuses new wording with an unknown placeholder, an unclosed block or an amount in a letter that carries no pay', async () => {
      const make = (body: string) => request(server()).post('/hr/letter-templates/relieving_letter/versions').set(as('ceo')).send({ body });
      const unknown = await make('Dear {{nickname}}, this is a long enough letter text.').expect(400);
      expect(String(unknown.body.message)).toMatch(/Unknown placeholder "nickname"/);
      await make('{{#replied}} this block is never closed and is long enough').expect(400);
      const pay = await make('You are paid {{pay_probation_basic}} each month, long enough text.').expect(400);
      expect(String(pay.body.message)).toMatch(/is pay/);
      await make('You are paid Rs 5,000 each month, long enough text here.').expect(400);
      await request(server()).post('/hr/letter-templates/relieving_letter/versions').set(as('ceo')).send({ body: 'ok text that is long enough', needsMoney: true }).expect(400);
      expect(await prisma.hrLetterTemplate.count({ where: { key: 'relieving_letter' } })).toBe(1);
    });
  });

  describe('issuing a letter that carries no pay (HR)', () => {
    it('does not stop on "designation missing": an empty designation reads as the role label', async () => {
      await prisma.staffProfile.update({ where: { staffId: people.agent.id }, data: { designation: null } });
      try {
        const preview = await request(server()).post(url('agent', '/letters/preview')).set(as('hr')).send({ templateKey: 'relieving_letter' }).expect(201);
        expect(preview.body.missing.map((m: { key: string }) => m.key)).not.toContain('designation');
      } finally {
        await prisma.staffProfile.update({ where: { staffId: people.agent.id }, data: { designation: 'Call Agent' } });
      }
    });

    it('lists the details that are missing, and uses no letter number for it', async () => {
      const before = await prisma.hrLetterCounter.findMany({ where: { id: { startsWith: 'REL-' } } });
      const preview = await request(server()).post(url('agent', '/letters/preview')).set(as('hr')).send({ templateKey: 'relieving_letter' }).expect(201);
      expect(preview.body.ok).toBe(false);
      expect(preview.body.text).toBeNull();
      expect(preview.body.missing.map((m: { key: string }) => m.key)).toEqual(expect.arrayContaining(['last_working_day', 'notice_outcome', 'payment_due_date']));
      const issue = await request(server()).post(url('agent')).set(as('hr')).send({}).expect(404);
      void issue;
      const refused = await request(server()).post(url('agent', '/letters')).set(as('hr')).send({ templateKey: 'relieving_letter' }).expect(422);
      expect(refused.body.missing.length).toBeGreaterThan(0);
      expect(await prisma.hrLetterCounter.findMany({ where: { id: { startsWith: 'REL-' } } })).toEqual(before);
      expect(await prisma.staffLetter.count({ where: { staffId: people.agent.id } })).toBe(0);
    });

    it('refuses values that are not allowed: a typed name the records own, a bad date, an unknown name', async () => {
      const bad = (inputs: Record<string, unknown>) => request(server()).post(url('agent', '/letters')).set(as('hr')).send({ templateKey: 'relieving_letter', inputs }).expect(400);
      await bad({ ...relieving.inputs, employee_name: 'Someone Else' });
      await bad({ ...relieving.inputs, last_working_day: '31-12-2026' });
      await bad({ ...relieving.inputs, nickname: 'x' });
      await bad({ ...relieving.inputs, pay_probation_basic: 'Rs 1' });
      await request(server()).post(url('agent', '/letters')).set(as('hr')).send({ ...relieving, pay: PAY }).expect(400);
    });

    it('makes a numbered letter with the exact version, text and hash, and a private PDF', async () => {
      const res = await request(server()).post(url('agent', '/letters')).set(as('hr')).send(relieving).expect(201);
      expect(res.body.refNo).toMatch(/^REL-\d{4}-\d{6}$/);
      expect(res.body).toMatchObject({ templateKey: 'relieving_letter', templateVersion: 1, kind: 'relieving', needsMoney: false, canDownload: true });
      expect(res.body.text).toContain(`Ref: ${res.body.refNo}`);
      expect(res.body.text).toContain('Hrl Legal Name');
      expect(res.body.text).toContain('serving the notice period');
      expect(res.body.text).toContain('31 December 2026');
      expect(res.body.text).not.toMatch(/\{\{|\}\}|\[|Rs\s?\d/);
      expect(res.body.sha256).toBe(createHash('sha256').update(res.body.text, 'utf8').digest('hex'));
      const row = await prisma.staffLetter.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row).toMatchObject({ templateKey: 'relieving_letter', templateVersion: 1, issuedByStaffId: people.hr.id, sha256: res.body.sha256 });
      expect(row.renderedText).toBe(res.body.text);
      expect(row.fileKey).toBe(`staff-letters/${people.agent.id}/${res.body.refNo}.pdf`);

      const file = (await request(server()).get(`/hr/letters/${res.body.id}/file`).set(as('hr')).buffer(true).parse(binary).expect(200)) as unknown as Binary;
      expect(file.headers['content-type']).toMatch(/application\/pdf/);
      expect(file.headers['cache-control']).toBe('private, no-store');
      expect(file.body.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(file.body.toString('latin1')).toContain('Hrl');
      expect(file.body.toString('latin1')).not.toMatch(/Rs \d/);
      await request(server()).get(`/hr/letters/${res.body.id}/file`).set(as('finance')).expect(403);

      const downloads = await prisma.auditLog.findMany({ where: { actorId: people.hr.id, action: 'hr.letter_downloaded', entityCode: people.agent.code } });
      expect(downloads).toHaveLength(1);
      const issued = await prisma.auditLog.findMany({ where: { actorId: people.hr.id, action: 'hr.letter_issued', entityCode: people.agent.code } });
      expect(issued).toHaveLength(1);
      // Field names and the letter number only: never the text, never a value from the letter.
      expect(JSON.stringify(issued[0])).not.toContain('Hrl Legal Name');
      expect(JSON.stringify(issued[0].changedFields)).toContain(res.body.refNo);
    });

    it('never gives two letters the same number, even when they are made at the same time', async () => {
      const made = await Promise.all(Array.from({ length: 5 }, () => request(server()).post(url('agent', '/letters')).set(as('hr')).send(relieving)));
      expect(made.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
      const refs = made.map((r) => r.body.refNo as string);
      expect(new Set(refs).size).toBe(5);
      const numbers = refs.map((r) => Number(r.slice(-6))).sort((a, b) => a - b);
      expect(numbers[4] - numbers[0]).toBe(4);
    });

    it('lets HR note that the signed copy came back, and lists the letters', async () => {
      const list = await request(server()).get(url('agent', '/letters')).set(as('hr')).expect(200);
      expect(list.body.letters.length).toBeGreaterThanOrEqual(6);
      const first = list.body.letters[0];
      expect(first.title).toBe('Relieving letter');
      expect(first.acknowledgedAt).toBeNull();
      const after = await request(server()).post(`/hr/letters/${first.id}/acknowledge`).set(as('hr')).expect(201);
      expect(after.body.letters.find((l: { id: string }) => l.id === first.id).acknowledgedAt).not.toBeNull();
    });

    it('keeps an issued letter on its own version when the wording changes', async () => {
      const before = await prisma.staffLetter.findFirstOrThrow({ where: { staffId: people.agent.id, templateKey: 'relieving_letter' }, orderBy: { issuedAt: 'asc' } });
      const next = await request(server()).post('/hr/letter-templates/relieving_letter/versions').set(as('ceo')).send({ body: 'Relieved. {{employee_name}} left on {{last_working_day}}. We wish {{employee_first_name}} well.' }).expect(201);
      const t = next.body.templates.find((x: { key: string }) => x.key === 'relieving_letter');
      expect(t.versions.map((v: { version: number; status: string }) => [v.version, v.status])).toEqual([[2, 'draft'], [1, 'approved']]);
      // The draft changes nothing: letters still come from the approved version 1.
      const stillV1 = await request(server()).post(url('agent', '/letters')).set(as('hr')).send(relieving).expect(201);
      expect(stillV1.body.templateVersion).toBe(1);
      await approve('relieving_letter', 2).expect(200);
      const v2 = await request(server()).post(url('agent', '/letters')).set(as('hr')).send({ templateKey: 'relieving_letter', inputs: { last_working_day: '2026-12-31' } }).expect(201);
      expect(v2.body.templateVersion).toBe(2);
      expect(v2.body.text).toMatch(/^Relieved\. /);
      const old = await prisma.staffLetter.findUniqueOrThrow({ where: { id: before.id } });
      expect(old.templateVersion).toBe(1);
      expect(old.renderedText).toBe(before.renderedText);
      expect(old.sha256).toBe(createHash('sha256').update(old.renderedText, 'utf8').digest('hex'));
    });

    it('refuses a template that holds an unknown placeholder even if it somehow reached the table', async () => {
      const key = `zz_test_${stamp}`;
      extraTemplateKeys.push(key);
      await prisma.hrLetterTemplate.create({ data: { key, version: 1, title: 'Broken', kind: 'warning', refPrefix: 'ZZ', needsMoney: false, body: 'Dear {{nickname}}, we write to you today.', status: 'approved', approvedByStaffId: people.ceo.id, approvedAt: new Date() } });
      const res = await request(server()).post(url('agent', '/letters')).set(as('hr')).send({ templateKey: key }).expect(422);
      expect(String(res.body.message)).toMatch(/Unknown placeholder "nickname"/);
      // A broken draft cannot be approved either.
      await prisma.hrLetterTemplate.create({ data: { key, version: 2, title: 'Broken', kind: 'warning', refPrefix: 'ZZ', needsMoney: false, body: 'Dear {{nickname}}, we write to you today.', status: 'draft' } });
      await approve(key, 2).expect(400);
    });
  });

  describe('letters that carry pay: the CEO only, and HR never sees an amount', () => {
    it('keeps HR out of making, previewing and opening them', async () => {
      await approve('offer_letter').expect(200);
      // A person with no joiner request: HR is refused, and HR can never type an amount (15 Dec 2026).
      await request(server()).post(url('agent', '/letters')).set(as('hr')).send({ templateKey: 'offer_letter', inputs: { offer_valid_until: '2027-01-05' } }).expect(409);
      await request(server()).post(url('agent', '/letters')).set(as('hr')).send({ templateKey: 'offer_letter', inputs: { offer_valid_until: '2027-01-05' }, pay: PAY }).expect(400);
      await request(server()).post(url('agent', '/letters/preview')).set(as('hr')).send({ templateKey: 'offer_letter', pay: PAY }).expect(400);
      await request(server()).post(url('agent', '/money-letters')).set(as('hr')).send({ templateKey: 'offer_letter', pay: PAY }).expect(403);
      expect(await prisma.staffLetter.count({ where: { staffId: people.agent.id, needsMoney: true } })).toBe(0);
      // HR cannot give the template a new version either (a letter with pay is the CEO's wording).
      await request(server()).post('/hr/letter-templates/offer_letter/versions').set(as('hr')).send({ body: 'x'.repeat(40) }).expect(403);
    });

    it('lets the CEO make an offer letter with pay as integer paise, and refuses pay that is not', async () => {
      const inputs = { offer_valid_until: '2027-01-05' };
      const missing = await request(server()).post(url('agent', '/money-letters')).set(as('ceo')).send({ templateKey: 'offer_letter', inputs }).expect(422);
      expect(missing.body.missing.map((m: { key: string }) => m.key)).toContain('pay_probation_basic');
      await request(server()).post(url('agent', '/money-letters')).set(as('ceo')).send({ templateKey: 'offer_letter', inputs, pay: { ...PAY, probation: { basicPaise: 12000.5 } } }).expect(400);
      await request(server()).post(url('agent', '/money-letters')).set(as('ceo')).send({ templateKey: 'offer_letter', inputs, pay: { ...PAY, confirmed: { basicPaise: 0 } } }).expect(400);
      await request(server()).post(url('agent', '/money-letters')).set(as('ceo')).send({ templateKey: 'offer_letter', inputs, pay: { probation: PAY.probation } }).expect(400);
      const res = await request(server()).post(url('agent', '/money-letters')).set(as('ceo')).send({ templateKey: 'offer_letter', inputs, pay: PAY }).expect(201);
      expect(res.body).toMatchObject({ needsMoney: true, templateVersion: 1, canDownload: true });
      expect(res.body.refNo).toMatch(/^OFFER-\d{4}-\d{6}$/);
      expect(res.body.text).toContain('Rs 12,000');
      expect(res.body.text).toContain('Rs 18,000'); // confirmed gross 9,000 + 6,000 + 3,000
      expect(res.body.text).toContain('5 January 2027');
      const pdf = (await request(server()).get(`/hr/letters/${res.body.id}/file`).set(as('ceo')).buffer(true).parse(binary).expect(200)) as unknown as Binary;
      expect(pdf.body.toString('latin1')).toContain('Rs 12,000');
    });

    it('shows HR a row with no text and no file, and no amount anywhere in what HR receives', async () => {
      const ceoList = await request(server()).get(url('agent', '/letters')).set(as('ceo')).expect(200);
      const offer = ceoList.body.letters.find((l: { needsMoney: boolean }) => l.needsMoney);
      expect(offer.text).toContain('Rs 12,000');
      const hrList = await request(server()).get(url('agent', '/letters')).set(as('hr')).expect(200);
      const hrOffer = hrList.body.letters.find((l: { id: string }) => l.id === offer.id);
      expect(hrOffer).toMatchObject({ needsMoney: true, text: null, canDownload: false, refNo: offer.refNo });
      expect(JSON.stringify(hrList.body)).not.toMatch(/Rs\s?\d|₹|paise|12,000/i);
      await request(server()).get(`/hr/letters/${offer.id}/file`).set(as('hr')).expect(403);
      // The templates HR can read hold placeholders, never an amount.
      const templates = await request(server()).get('/hr/letter-templates').set(as('hr')).expect(200);
      expect(JSON.stringify(templates.body)).not.toMatch(/Rs\s?\d|₹/);
      // HR can still note that the signed copy came back, and still sees no amount.
      const acked = await request(server()).post(`/hr/letters/${offer.id}/acknowledge`).set(as('hr')).expect(201);
      expect(JSON.stringify(acked.body)).not.toMatch(/Rs\s?\d|₹|12,000/i);
      // No audit row holds an amount either.
      const audits = await prisma.auditLog.findMany({ where: { entityCode: people.agent.code } });
      expect(JSON.stringify(audits)).not.toMatch(/Rs\s?\d|₹|12,000|paise/i);
    });

    it('needs the approved policies for the appointment letter (Annexure D) and the offer date from the offer', async () => {
      await approve('appointment_letter').expect(200);
      const noPolicies = await request(server()).post(url('agent', '/money-letters')).set(as('ceo')).send({ templateKey: 'appointment_letter', pay: PAY }).expect(422);
      expect(noPolicies.body.missing.map((m: { key: string }) => m.key)).toEqual(['policy_list']);
      for (const key of policyKeys) await request(server()).put(`/hr/policies/${key}/approve`).set(as('ceo')).send({ version: 1 }).expect(200);
      const res = await request(server()).post(url('agent', '/money-letters')).set(as('ceo')).send({ templateKey: 'appointment_letter', pay: PAY }).expect(201);
      expect(res.body.refNo).toMatch(/^APPT-\d{4}-\d{6}$/);
      expect(res.body.text).toContain('Further to our offer dated');
      expect(res.body.text).toContain('Code of conduct and discipline (version 1)');
      expect(res.body.text).toContain('30 days');
    });
  });

  describe('policy sign-off', () => {
    it('shows which required policies are signed or missing, per person', async () => {
      const res = await request(server()).get(url('agent', '/policy-acceptances')).set(as('hr')).expect(200);
      const required = SEED_POLICIES.filter((p) => p.appliesTo.includes('call_agent')).length;
      expect(res.body.requiredCount).toBe(required);
      expect(res.body.signedCount).toBe(0);
      const states = Object.fromEntries(res.body.policies.map((p: { key: string; state: string }) => [p.key, p.state]));
      expect(states.code_of_conduct).toBe('missing');
      expect(states.call_recording_monitoring).toBe('missing');
      // Field safety is not asked of a call agent at all; call recording is optional for field agents only.
      expect(states.field_safety_conduct).toBeUndefined();
      const pending = await request(server()).get('/hr/policies/pending-count').set(as('hr')).expect(200);
      expect(pending.body.people).toBeGreaterThanOrEqual(1);
      expect(pending.body.missing).toBeGreaterThanOrEqual(required);
      expect(pending.body.approvedPolicies).toBe(policyKeys.length);
    });

    it('records the acknowledgement once per version, as signed paper with the scan kept privately', async () => {
      const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< >>\nendobj\n%%EOF\n');
      const res = await request(server())
        .post(url('agent', '/policy-acceptances'))
        .set(as('hr'))
        .field('policyKeys', JSON.stringify(['code_of_conduct', 'confidentiality']))
        .field('method', 'signed_paper')
        .attach('file', pdf, { filename: 'signed.pdf', contentType: 'application/pdf' })
        .expect(201);
      expect(res.body.signedCount).toBe(2);
      const coc = res.body.policies.find((p: { key: string }) => p.key === 'code_of_conduct');
      expect(coc).toMatchObject({ state: 'signed', signedVersion: 1, method: 'signed_paper', hasScan: true, recordedByName: people.hr.name });
      const rows = await prisma.staffPolicyAcceptance.findMany({ where: { staffId: people.agent.id } });
      expect(rows).toHaveLength(2);
      expect(rows.every((r) => r.scanFileKey?.startsWith(`staff-policy-scans/${people.agent.id}/`) && r.recordedByStaffId === people.hr.id)).toBe(true);
      const scan = (await request(server()).get(url('agent', `/policy-acceptances/${coc.acceptanceId}/scan`)).set(as('hr')).buffer(true).parse(binary).expect(200)) as unknown as Binary;
      expect(scan.body.equals(pdf)).toBe(true);
      expect(scan.headers['cache-control']).toBe('private, no-store');
      await request(server()).get(url('agent', `/policy-acceptances/${coc.acceptanceId}/scan`)).set(as('finance')).expect(403);
      // Again for the same version: refused, nothing is added.
      const again = await request(server()).post(url('agent', '/policy-acceptances')).set(as('hr')).send({ policyKeys: ['code_of_conduct'], method: 'on_screen' }).expect(409);
      expect(String(again.body.message)).toMatch(/Already recorded/);
      const mixed = await request(server()).post(url('agent', '/policy-acceptances')).set(as('hr')).send({ policyKeys: ['it_device_use', 'confidentiality'], method: 'on_screen' }).expect(409);
      expect(String(mixed.body.message)).toMatch(/confidentiality/);
      expect(await prisma.staffPolicyAcceptance.count({ where: { staffId: people.agent.id } })).toBe(2);
    });

    it('refuses a draft policy, a policy that is not for the role, a bad method and a bad scan', async () => {
      const key = 'grievance';
      await prisma.hrPolicy.updateMany({ where: { key, version: 1 }, data: { status: 'draft' } });
      const draft = await request(server()).post(url('agent', '/policy-acceptances')).set(as('hr')).send({ policyKeys: [key], method: 'on_screen' }).expect(409);
      expect(String(draft.body.message)).toMatch(/draft cannot be signed/);
      await prisma.hrPolicy.updateMany({ where: { key, version: 1 }, data: { status: 'approved' } });
      await request(server()).post(url('agent', '/policy-acceptances')).set(as('hr')).send({ policyKeys: ['field_safety_conduct'], method: 'on_screen' }).expect(400);
      await request(server()).post(url('agent', '/policy-acceptances')).set(as('hr')).send({ policyKeys: [key], method: 'telepathy' }).expect(400);
      await request(server()).post(url('agent', '/policy-acceptances')).set(as('hr')).send({ policyKeys: [], method: 'on_screen' }).expect(400);
      await request(server()).post(url('agent', '/policy-acceptances')).set(as('hr')).send({ policyKeys: [key], method: 'on_screen', extra: 1 }).expect(400);
      await request(server())
        .post(url('agent', '/policy-acceptances'))
        .set(as('hr'))
        .field('policyKeys', key)
        .field('method', 'signed_paper')
        .attach('file', Buffer.from('MZ not a pdf at all'), { filename: 'x.pdf', contentType: 'application/pdf' })
        .expect(400);
      await request(server())
        .post(url('agent', '/policy-acceptances'))
        .set(as('hr'))
        .field('policyKeys', key)
        .field('method', 'on_screen')
        .attach('file', Buffer.from('%PDF-1.4 x'), { filename: 'x.pdf', contentType: 'application/pdf' })
        .expect(400);
      expect(await prisma.staffPolicyAcceptance.count({ where: { staffId: people.agent.id, policyKey: key } })).toBe(0);
    });

    it('records on screen and adds a scan later for paper', async () => {
      await request(server()).post(url('agent', '/policy-acceptances')).set(as('hr')).send({ policyKeys: 'it_device_use,leave_attendance_holidays', method: 'on_screen' }).expect(201);
      await request(server()).post(url('agent', '/policy-acceptances')).set(as('hr')).send({ policyKeys: ['grievance'], method: 'signed_paper' }).expect(201);
      const late = await request(server())
        .post(url('agent', '/policy-acceptances/scan'))
        .set(as('hr'))
        .field('policyKeys', 'grievance')
        .attach('file', Buffer.from('\xff\xd8\xff\xe0jpeg bytes'.padEnd(40, 'x'), 'latin1'), { filename: 'scan.jpg', contentType: 'image/jpeg' })
        .expect(201);
      expect(late.body.policies.find((p: { key: string }) => p.key === 'grievance').hasScan).toBe(true);
      // On-screen rows never take a scan.
      await request(server())
        .post(url('agent', '/policy-acceptances/scan'))
        .set(as('hr'))
        .attach('file', Buffer.from('%PDF-1.4 x'), { filename: 'x.pdf', contentType: 'application/pdf' })
        .expect(409);
    });

    it('asks again when a new version is approved, and counts the person as pending until they sign it', async () => {
      const before = await request(server()).get(url('agent', '/policy-acceptances')).set(as('hr')).expect(200);
      const missingBefore = before.body.requiredCount - before.body.signedCount;
      await request(server()).post('/hr/policies/code_of_conduct/versions').set(as('ceo')).send({ summary: 'New wording of the code of conduct after the lawyer.' }).expect(201);
      // A draft version changes nothing for the person yet.
      const draftOnly = await request(server()).get(url('agent', '/policy-acceptances')).set(as('hr')).expect(200);
      expect(draftOnly.body.requiredCount - draftOnly.body.signedCount).toBe(missingBefore);
      await request(server()).put('/hr/policies/code_of_conduct/approve').set(as('ceo')).send({ version: 2 }).expect(200);
      const after = await request(server()).get(url('agent', '/policy-acceptances')).set(as('hr')).expect(200);
      const coc = after.body.policies.find((p: { key: string }) => p.key === 'code_of_conduct');
      expect(coc).toMatchObject({ version: 2, state: 'older_version', signedVersion: 1 });
      expect(after.body.requiredCount - after.body.signedCount).toBe(missingBefore + 1);
      const signed = await request(server()).post(url('agent', '/policy-acceptances')).set(as('hr')).send({ policyKeys: ['code_of_conduct'], method: 'on_screen' }).expect(201);
      expect(signed.body.policies.find((p: { key: string }) => p.key === 'code_of_conduct')).toMatchObject({ state: 'signed', signedVersion: 2 });
      expect(await prisma.staffPolicyAcceptance.count({ where: { staffId: people.agent.id, policyKey: 'code_of_conduct' } })).toBe(2);
    });

    it('prints the acknowledgement form with the approved policy versions', async () => {
      await approve('policy_acknowledgement_form').expect(200);
      const res = await request(server()).post(url('agent', '/letters')).set(as('hr')).send({ templateKey: 'policy_acknowledgement_form' }).expect(201);
      expect(res.body.refNo).toMatch(/^ACK-\d{4}-\d{6}$/);
      expect(res.body.text).toContain('Code of conduct and discipline (version 2)');
      expect(res.body.text).toContain(`employee code ${people.agent.code}`);
    });
  });
  describe('the final offer and appointment letters, version 2 (lawyer-reviewed, 15 Dec 2026)', () => {
    const FIELD_PAY = { probation: { basicPaise: 2_000_000, hraPaise: 0, otherPaise: 0 }, confirmed: { basicPaise: 2_500_000, hraPaise: 0, otherPaise: 0 } };

    beforeAll(async () => {
      // The start-up seed ran before the suite reset; run it again so version 2 is there as on a real server.
      await app.get(HrLettersSeedService).seed();
      await makeStaff('field_agent', 'field', { teamLeadId: people.team_lead.id });
      await makeStaff('call_agent', 'caller', { teamLeadId: people.team_lead.id });
      await prisma.staffProfile.create({ data: { staffId: people.field.id, designation: 'Field Sales Executive', noticeDays: 30, legalName: `Hrl Field Agent ${stamp}`, addressEnc: encryptHrValue('12, 3rd Cross, JP Nagar, Bengaluru 560078') } });
      await prisma.staffProfile.create({ data: { staffId: people.caller.id, designation: 'Call Agent', noticeDays: 30, legalName: `Hrl Call Agent ${stamp}`, addressEnc: encryptHrValue('8, 1st Main, Jayanagar, Bengaluru 560041') } });
    });

    afterAll(async () => {
      await prisma.staffAllowance.deleteMany({ where: { staffId: { in: staffIds } } });
    });

    it('adds version 2 of both letters as drafts and leaves version 1 untouched', async () => {
      for (const key of ['offer_letter', 'appointment_letter']) {
        const v1 = await prisma.hrLetterTemplate.findUnique({ where: { key_version: { key, version: 1 } } });
        const v2 = await prisma.hrLetterTemplate.findUnique({ where: { key_version: { key, version: 2 } } });
        expect(v2).toMatchObject({ status: 'draft', needsMoney: true, kind: v1?.kind, refPrefix: v1?.refPrefix });
        expect(v2?.body).not.toMatch(/Shops and Commercial Establishments/);
        expect(v1?.status).toBe('approved'); // approved earlier in this suite: the seed never changes it
      }
      // Seeding again changes nothing.
      const before = await prisma.hrLetterTemplate.findMany({ where: { key: 'offer_letter' }, orderBy: { version: 'asc' } });
      await app.get(HrLettersSeedService).seed();
      expect(await prisma.hrLetterTemplate.findMany({ where: { key: 'offer_letter' }, orderBy: { version: 'asc' } })).toEqual(before);
    });

    it('once the CEO approves version 2, a field agent gets the field lines and the petrol allowance, on letterhead', async () => {
      await approve('offer_letter', 2).expect(200);
      await approve('appointment_letter', 2).expect(200);
      const inputs = { offer_valid_until: '2026-12-19' };
      // No petrol allowance typed and none set on the Salaries page: the letter is refused, never left blank.
      const missing = await request(server()).post(url('field', '/money-letters')).set(as('ceo')).send({ templateKey: 'offer_letter', inputs, pay: FIELD_PAY }).expect(422);
      expect(missing.body.missing.map((m: { key: string }) => m.key)).toEqual(['pay_petrol']);
      const offer = await request(server()).post(url('field', '/money-letters')).set(as('ceo')).send({ templateKey: 'offer_letter', inputs, pay: { ...FIELD_PAY, petrolPaise: 250_000 } }).expect(201);
      expect(offer.body).toMatchObject({ templateVersion: 2, needsMoney: true });
      expect(offer.body.text).toContain('Offer of Employment - Field Sales Executive');
      expect(offer.body.text).toContain('12, 3rd Cross, JP Nagar, Bengaluru 560078');
      expect(offer.body.text).toContain('Rs 20,000 per month (gross)');
      expect(offer.body.text).toContain('flat petrol/travel allowance of Rs 2,500 per month');
      expect(offer.body.text).toContain('a valid two-wheeler driving licence');
      expect(offer.body.text).toContain('19 December 2026');
      expect(offer.body.text).not.toMatch(/\{\{|\}\}/);
      const pdf = (await request(server()).get(`/hr/letters/${offer.body.id}/file`).set(as('ceo')).buffer(true).parse(binary).expect(200)) as unknown as Binary;
      expect(pdf.body.toString('latin1')).toContain('/Logo Do');
      expect(pdf.body.toString('latin1')).toContain('CIN: U78100KA2026PTC232414');

      // The appointment letter takes the petrol allowance the CEO set on the Salaries page when none is typed.
      await prisma.staffAllowance.create({ data: { staffId: people.field.id, kind: 'petrol', monthlyPaise: 300_000, effectiveFromMonth: '2026-01', setByStaffId: people.ceo.id } });
      const appt = await request(server()).post(url('field', '/money-letters')).set(as('ceo')).send({ templateKey: 'appointment_letter', pay: FIELD_PAY }).expect(201);
      expect(appt.body.templateVersion).toBe(2);
      expect(appt.body.text).toContain('| Petrol / travel allowance (flat, per month) | Rs 3,000');
      expect(appt.body.text).toContain("14.3 The Company's field application records your location");
      expect(appt.body.text).toContain('14.4 By accepting this letter');
      expect(appt.body.text).toMatch(/Further to our Offer Letter dated \d{1,2} \w+ \d{4}/);
    });

    it("gives a call agent the same letters without any field line", async () => {
      const pay = { probation: { basicPaise: 1_500_000 }, confirmed: { basicPaise: 1_800_000 } };
      const offer = await request(server()).post(url('caller', '/money-letters')).set(as('ceo')).send({ templateKey: 'offer_letter', inputs: { offer_valid_until: '2026-12-19' }, pay }).expect(201);
      expect(offer.body.text).toContain('8, 1st Main, Jayanagar, Bengaluru 560041');
      expect(offer.body.text).not.toMatch(/petrol|two-wheeler|areas of Bengaluru assigned/i);
      const appt = await request(server()).post(url('caller', '/money-letters')).set(as('ceo')).send({ templateKey: 'appointment_letter', pay }).expect(201);
      expect(appt.body.text).toContain('14.3 By accepting this letter');
      expect(appt.body.text).not.toMatch(/petrol|records your location|14\.4/i);
      // A field-only value cannot be forced from outside: the role decides.
      await request(server()).post(url('caller', '/money-letters')).set(as('ceo')).send({ templateKey: 'offer_letter', inputs: { offer_valid_until: '2026-12-19', field_role: true }, pay }).expect(400);
    });

    it('still keeps HR out of letters that carry pay', async () => {
      await request(server()).post(url('field', '/money-letters')).set(as('hr')).send({ templateKey: 'offer_letter', pay: FIELD_PAY }).expect(403);
      const hrList = await request(server()).get(url('field', '/letters')).set(as('hr')).expect(200);
      expect(hrList.body.letters.every((l: { text: string | null; canDownload: boolean }) => l.text === null && !l.canDownload)).toBe(true);
      expect(JSON.stringify(hrList.body)).not.toMatch(/2,500|3,000|20,000|JP Nagar/);
    });
  });
  describe('HR makes the offer and appointment letters from the joiner request (owner decision, 15 Dec 2026)', () => {
    let requestId: string;
    const mkRequest = (staffKey: string, probationPaise: number | null, confirmedPaise: number | null) =>
      prisma.hrJoinerRequest.create({
        data: { name: people[staffKey].name, role: staffKey === 'field' ? 'field_agent' : 'call_agent', joinedOn: new Date('2026-12-21T00:00:00Z'), requestedByStaffId: people.hr.id, status: 'login_created', staffId: people[staffKey].id, probationPaise, confirmedPaise, paySet: probationPaise !== null },
      });
    const inputs = { offer_valid_until: '2026-12-19' };

    it('says "Pay not set on the joiner yet" while the joiner has no pay, and makes nothing', async () => {
      requestId = (await mkRequest('caller', null, null)).id;
      const before = await prisma.staffLetter.count({ where: { staffId: people.caller.id, kind: 'offer' } });
      const res = await request(server()).post(url('caller', '/letters')).set(as('hr')).send({ templateKey: 'offer_letter', inputs }).expect(409);
      expect(res.body.message).toBe('Pay not set on the joiner yet');
      await request(server()).post(url('caller', '/letters/preview')).set(as('hr')).send({ templateKey: 'offer_letter', inputs }).expect(409);
      expect(await prisma.staffLetter.count({ where: { staffId: people.caller.id, kind: 'offer' } })).toBe(before);
    });

    it('fills the amounts from the joiner on the server; HR cannot type or change them', async () => {
      await prisma.hrJoinerRequest.update({ where: { id: requestId }, data: { probationPaise: 1_500_000, confirmedPaise: 1_800_000, paySet: true } });
      await request(server()).post(url('caller', '/letters')).set(as('hr')).send({ templateKey: 'offer_letter', inputs, pay: PAY }).expect(400);
      await request(server()).post(url('caller', '/letters')).set(as('hr')).send({ templateKey: 'offer_letter', inputs: { ...inputs, pay_probation_gross: '1' } }).expect(400);
      const preview = await request(server()).post(url('caller', '/letters/preview')).set(as('hr')).send({ templateKey: 'offer_letter', inputs }).expect(201);
      expect(preview.body.ok).toBe(true);
      expect(preview.body.text).toContain('Rs 15,000');
      const res = await request(server()).post(url('caller', '/letters')).set(as('hr')).send({ templateKey: 'offer_letter', inputs }).expect(201);
      expect(res.body).toMatchObject({ templateKey: 'offer_letter', needsMoney: true, canDownload: true });
      expect(res.body.text).toContain('Rs 15,000 per month (gross)');
      expect(res.body.text).toContain('Rs 18,000');
      const pdf = (await request(server()).get(`/hr/letters/${res.body.id}/file`).set(as('hr')).buffer(true).parse(binary).expect(200)) as unknown as Binary;
      expect(pdf.body.toString('latin1')).toContain('Rs 15,000');
      // HR reads it again in the list.
      const list = await request(server()).get(url('caller', '/letters')).set(as('hr')).expect(200);
      expect(list.body.letters.find((l: { id: string }) => l.id === res.body.id)).toMatchObject({ canDownload: true });
    });

    it('splits the pay the same way as the payslip where a letter shows the parts (basic 50%, house rent 20%, the rest other)', async () => {
      // Version 1 of the offer shows basic, house rent allowance and other; version 2 (lawyer-approved) shows only the gross.
      const v1 = await request(server()).post(url('caller', '/letters/preview')).set(as('hr')).send({ templateKey: 'offer_letter', templateVersion: 1, inputs }).expect(201);
      expect(v1.body.text).toMatch(/Basic pay \(not less than 50% of gross\) \| Rs 7,500 \| Rs 9,000/);
      expect(v1.body.text).toMatch(/House rent allowance \| Rs 3,000 \| Rs 3,600/);
      expect(v1.body.text).toMatch(/Other allowance \| Rs 4,500 \| Rs 5,400/);
    });

    it('makes the appointment letter the same way, and the audit row names HR and holds no amount', async () => {
      const res = await request(server()).post(url('caller', '/letters')).set(as('hr')).send({ templateKey: 'appointment_letter' }).expect(201);
      expect(res.body.refNo).toMatch(/^APPT-/);
      expect(res.body.text).toContain('Rs 15,000');
      const audits = await prisma.auditLog.findMany({ where: { action: 'hr.letter_issued', entityCode: people.caller.code, actorId: people.hr.id } });
      expect(audits.length).toBe(2);
      expect(audits.every((a) => a.actorId === people.hr.id)).toBe(true);
      expect(JSON.stringify(audits)).not.toMatch(/Rs\s?\d|15,000|1500000|paise/i);
    });

    it('takes the petrol allowance from the Salaries page for a field agent', async () => {
      await mkRequest('field', 2_000_000, 2_500_000);
      await prisma.staffAllowance.create({ data: { staffId: people.field.id, kind: 'petrol', monthlyPaise: 300_000, effectiveFromMonth: '2026-01', setByStaffId: people.ceo.id } });
      const res = await request(server()).post(url('field', '/letters')).set(as('hr')).send({ templateKey: 'appointment_letter' }).expect(201);
      expect(res.body.text).toContain('| Petrol / travel allowance (flat, per month) | Rs 3,000');
    });

    it('keeps every other pay letter, and the CEO\'s own record, out of HR\'s hands; the CEO is not changed', async () => {
      const key = `increment_${stamp}`;
      extraTemplateKeys.push(key);
      await prisma.hrLetterTemplate.create({ data: { key, version: 1, title: 'Increment', kind: 'extension', refPrefix: 'INC', needsMoney: true, body: 'Your new pay is {{pay_confirmed_gross}} a month, {{employee_name}}.', status: 'approved', approvedByStaffId: people.ceo.id, approvedAt: new Date() } });
      await request(server()).post(url('caller', '/letters')).set(as('hr')).send({ templateKey: key }).expect(403);
      await request(server()).post(url('caller', '/letters/preview')).set(as('hr')).send({ templateKey: key }).expect(403);
      await request(server()).post(url('caller', '/money-letters')).set(as('hr')).send({ templateKey: 'offer_letter' }).expect(403);
      await request(server()).post(url('ceo', '/letters')).set(as('hr')).send({ templateKey: 'offer_letter', inputs }).expect(404);
      const increment = await request(server()).post(url('caller', '/money-letters')).set(as('ceo')).send({ templateKey: key, pay: PAY }).expect(201);
      const hrList = await request(server()).get(url('caller', '/letters')).set(as('hr')).expect(200);
      const row = hrList.body.letters.find((l: { id: string }) => l.id === increment.body.id);
      expect(row).toMatchObject({ text: null, canDownload: false });
      await request(server()).get(`/hr/letters/${increment.body.id}/file`).set(as('hr')).expect(403);
      expect(JSON.stringify(row)).not.toMatch(/Rs\s?\d|12,000|18,000/);
    });

    it('HR cannot open a pay letter the CEO made for a person who has no joiner request', async () => {
      await prisma.staffProfile.update({ where: { staffId: people.agent.id }, data: { addressEnc: encryptHrValue('5, 2nd Main, Jayanagar, Bengaluru 560041') } });
      const ceoMade = await request(server()).post(url('agent', '/money-letters')).set(as('ceo')).send({ templateKey: 'offer_letter', inputs, pay: PAY }).expect(201);
      const hrList = await request(server()).get(url('agent', '/letters')).set(as('hr')).expect(200);
      expect(hrList.body.letters.find((l: { id: string }) => l.id === ceoMade.body.id)).toMatchObject({ text: null, canDownload: false });
      await request(server()).get(`/hr/letters/${ceoMade.body.id}/file`).set(as('hr')).expect(403);
    });
  });
});
