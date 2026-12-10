import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { HR_RETENTION_AUDIT_ACTION, HrRetentionService } from './hr-retention.service';
import { HR_REPORT_DOWNLOAD_ACTION, HrReportsSummary } from './hr-reports.service';

/** HR reports and the HR retention sweep against a real database: who may call, the numbers (as changes from a baseline), the CSV and the rule. */
describe('HR reports and HR retention (plan PRs 27 and 28)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string; code: string }> = {};
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });
  const MONTH = '2026-03';
  const NOW = new Date('2026-12-10T10:00:00Z');

  async function makeStaff(role: string, key: string, extra: { joinedOn?: string; status?: string; deactivatedAt?: string; isOwnerAccount?: boolean } = {}) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `HRR-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `HRR ${key} ${stamp}`,
        email: `hrr-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Hrr-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: extra.status ?? 'active',
        joinedOn: extra.joinedOn ? new Date(`${extra.joinedOn}T00:00:00Z`) : new Date('2026-01-01T00:00:00Z'),
        deactivatedAt: extra.deactivatedAt ? new Date(extra.deactivatedAt) : null,
        isOwnerAccount: extra.isOwnerAccount ?? false,
      },
    });
    staffIds.push(staff.id);
    people[key] = { id: staff.id, code: staff.code };
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    return staff;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['finance', 'finance'], ['manager', 'manager'], ['team_lead', 'team_lead'], ['call_agent', 'agent'], ['field_agent', 'field']] as const) {
      await makeStaff(role, key);
    }
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: Object.values(people).map((p) => p.code) } }] } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.leaveRequest.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffAwayPeriod.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffDocument.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const routes = ['/hr/reports/summary', '/hr/reports/headcount', '/hr/reports/movement', '/hr/reports/absenteeism', '/hr/reports/leave', '/hr/reports/documents', '/hr/reports/tenure', '/hr/reports/csv/movement'];

  describe('who may open the reports', () => {
    it('is for HR and the CEO only; every other role gets 403 on every route, and no token is a 401', async () => {
      for (const route of routes) {
        await request(server()).get(route).set(as('hr')).expect(200);
        await request(server()).get(route).set(as('ceo')).expect(200);
        for (const key of ['finance', 'manager', 'team_lead', 'agent', 'field']) {
          await request(server()).get(route).set(as(key)).expect(403);
        }
        await request(server()).get(route).expect(401);
      }
    });

    it('has no way to change anything: other methods are not routes', async () => {
      for (const method of ['post', 'put', 'patch', 'delete'] as const) {
        const res = await request(server())[method]('/hr/reports/summary').set(as('hr'));
        expect([404, 405]).toContain(res.status);
      }
    });
  });

  describe('the month and the report name are checked', () => {
    it('refuses a month that is not yyyy-mm, a month in the future and one before 2020; an unknown report is 404', async () => {
      for (const month of ['2026-13', 'december', '2026-3', '2019-12', '2099-01']) {
        await request(server()).get('/hr/reports/summary').query({ month }).set(as('hr')).expect(400);
      }
      await request(server()).get('/hr/reports/csv/salaries').set(as('hr')).expect(404);
      await request(server()).get('/hr/reports/csv/movement').query({ month: '2099-01' }).set(as('hr')).expect(400);
    });
  });

  describe('the numbers (changes from a baseline taken before the test people are added)', () => {
    let before: HrReportsSummary;
    let after: HrReportsSummary;
    const get = async (): Promise<HrReportsSummary> => (await request(server()).get('/hr/reports/summary').query({ month: MONTH }).set(as('hr')).expect(200)).body;
    const march = (s: HrReportsSummary) => s.movement.months.find((m) => m.month === MONTH)!;
    const role = <T extends { role: string }>(rows: T[], name: string): T | undefined => rows.find((r) => r.role === name);

    beforeAll(async () => {
      before = await get();
      const joiner = await makeStaff('call_agent', 'joiner', { joinedOn: '2026-03-05' });
      const worker = await makeStaff('call_agent', 'worker', { joinedOn: '2026-01-01' });
      const owner = await makeStaff('call_agent', 'owner', { joinedOn: '2026-01-01', isOwnerAccount: true });
      const leaver = await makeStaff('field_agent', 'leaver', { joinedOn: '2026-01-10', status: 'deactivated', deactivatedAt: '2026-03-15T06:00:00Z' });
      await prisma.staffAwayPeriod.create({ data: { staffId: leaver.id, leftAt: new Date('2026-03-15T06:00:00Z') } });
      const day = (d: number) => new Date(`2026-03-${String(d).padStart(2, '0')}T00:00:00Z`);
      for (const [d, dayType] of [[2, 'full'], [3, 'full'], [4, 'full'], [5, 'absent'], [6, 'absent'], [8, 'off']] as const) {
        await prisma.attendanceDay.create({ data: { staffId: worker.id, date: day(d), dayType } });
      }
      for (let d = 2; d <= 6; d += 1) await prisma.attendanceDay.create({ data: { staffId: owner.id, date: day(d), dayType: 'absent' } });
      await prisma.leaveRequest.create({
        data: { staffId: worker.id, kind: 'casual', fromDate: day(10), toDate: day(11), days: 2, reason: 'Family function', status: 'approved', routedToRole: 'team_lead', routeReason: 'team_lead', paidDays: 2, unpaidDays: 0 },
      });
      await prisma.leaveRequest.create({
        data: { staffId: worker.id, kind: 'emergency', fromDate: day(20), toDate: day(20), days: 1, reason: 'Unwell', status: 'rejected', routedToRole: 'team_lead', routeReason: 'team_lead' },
      });
      void joiner;
      after = await get();
    });

    it('headcount by role and status moves by the people added; the CEO is not in it', () => {
      const delta = (pick: (s: HrReportsSummary) => number) => pick(after) - pick(before);
      expect(delta((s) => role(s.headcount.rows, 'call_agent')?.active ?? 0)).toBe(3);
      expect(delta((s) => role(s.headcount.rows, 'field_agent')?.deactivated ?? 0)).toBe(1);
      expect(after.headcount.rows.some((r) => r.role === 'ceo')).toBe(false);
    });

    it('joiners, leavers, headcount and attrition for the month', () => {
      const b = march(before);
      const a = march(after);
      expect(a.joiners - b.joiners).toBe(1);
      expect(a.leavers - b.leavers).toBe(1);
      // Two people (worker and owner account) were already on the books on 28 Feb, the leaver too; the joiner came on 5 Mar.
      expect(a.headcountStart - b.headcountStart).toBe(3);
      expect(a.headcountEnd - b.headcountEnd).toBe(3);
      expect(a.attritionPercent).toBeCloseTo((a.leavers / a.averageHeadcount) * 100, 1);
      expect(after.movement.months).toHaveLength(12);
      expect(after.movement.months.at(-1)?.month).toBe(MONTH);
      expect(role(after.movement.byRole, 'field_agent')!.leavers - (role(before.movement.byRole, 'field_agent')?.leavers ?? 0)).toBe(1);
    });

    it('absenteeism counts the worker\'s 5 scheduled days (3 present, 2 absent), skips the weekly off and leaves the owner account out', () => {
      const a = role(after.absenteeism.byRole, 'call_agent')!;
      const b = role(before.absenteeism.byRole, 'call_agent');
      expect(a.workingDays - (b?.workingDays ?? 0)).toBe(5);
      expect(a.absentDays - (b?.absentDays ?? 0)).toBe(2);
      expect(a.people - (b?.people ?? 0)).toBe(1);
    });

    it('leave taken counts only approved requests, by type, in the month they start', () => {
      const casual = (s: HrReportsSummary) => s.leave.byKind.find((k) => k.kind === 'casual');
      const emergency = (s: HrReportsSummary) => s.leave.byKind.find((k) => k.kind === 'emergency');
      expect((casual(after)?.requests ?? 0) - (casual(before)?.requests ?? 0)).toBe(1);
      expect((casual(after)?.days ?? 0) - (casual(before)?.days ?? 0)).toBe(2);
      expect((casual(after)?.paidDays ?? 0) - (casual(before)?.paidDays ?? 0)).toBe(2);
      expect((emergency(after)?.requests ?? 0) - (emergency(before)?.requests ?? 0)).toBe(0);
    });

    it('documents missing counts the three new working call agents as incomplete (nothing received yet)', () => {
      expect(after.documents.people - before.documents.people).toBe(3);
      expect(after.documents.incomplete - before.documents.incomplete).toBe(3);
      expect(after.documents.missingItems).toBeGreaterThan(before.documents.missingItems);
    });

    it('tenure bands are as of the month end: the three working people are under 3 months, the leaver is gone', () => {
      expect(after.tenure.asOf).toBe('2026-03-31');
      const under = (s: HrReportsSummary) => s.tenure.bands.find((b) => b.band === 'under_3_months')!.total;
      expect(under(after) - under(before)).toBe(3);
    });

    it('holds counts and percentages only: no name, code, phone, salary, money or customer field', () => {
      const text = JSON.stringify(after);
      for (const p of Object.values(people)) {
        expect(text).not.toContain(p.code);
        expect(text).not.toContain(p.id);
      }
      expect(text).not.toMatch(/HRR |@laboura|phone|salary|paise|rupee|amount|jobSeeker|business/i);
    });
  });

  describe('the CSV download', () => {
    it('is a no-store attachment with a header and one row per month, and it leaves an audit row with counts only', async () => {
      const res = await request(server()).get('/hr/reports/csv/movement').query({ month: MONTH }).set(as('hr')).expect(200);
      expect(res.headers['content-type']).toMatch(/^text\/csv/);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['content-disposition']).toBe(`attachment; filename="hr-movement-${MONTH}.csv"`);
      const lines = res.text.trim().split('\n');
      expect(lines[0]).toBe('Month,Joiners,Leavers,Headcount at start,Headcount at end,Average headcount,Attrition %');
      expect(lines).toHaveLength(13);
      expect(lines.at(-1)?.startsWith(`${MONTH},`)).toBe(true);
      expect(res.text).not.toMatch(/HRR |@laboura|phone|salary/i);
      // The audit row is written before the answer is sent.
      const all = await prisma.auditLog.findMany({ where: { actorId: people.hr.id, action: HR_REPORT_DOWNLOAD_ACTION, entityCode: 'movement' } });
      const rows = all.filter((r) => (r.after as { month?: string } | null)?.month === MONTH);
      expect(rows).toHaveLength(1);
      expect(rows[0].after).toEqual({ month: MONTH, rows: 12 });
      expect(JSON.stringify(rows[0])).not.toContain(people.hr.code);
    });

    it('every other report has a table too, and the CEO may download as well', async () => {
      for (const report of ['headcount', 'absenteeism', 'leave', 'documents', 'documents-items', 'tenure']) {
        const res = await request(server()).get(`/hr/reports/csv/${report}`).query({ month: MONTH }).set(as('ceo')).expect(200);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.text.split('\n')[0].length).toBeGreaterThan(5);
      }
      const reports = ['headcount', 'absenteeism', 'leave', 'documents', 'documents-items', 'tenure'];
      expect(await prisma.auditLog.count({ where: { actorId: people.ceo.id, action: HR_REPORT_DOWNLOAD_ACTION, entityCode: { in: reports } } })).toBe(6);
    });

    it('refuses the download to every other role before any file is made', async () => {
      for (const key of ['finance', 'manager', 'team_lead', 'agent', 'field']) {
        await request(server()).get('/hr/reports/csv/headcount').set(as(key)).expect(403);
        expect(await prisma.auditLog.count({ where: { actorId: people[key].id, action: HR_REPORT_DOWNLOAD_ACTION } })).toBe(0);
      }
    });
  });

  describe('the HR retention sweep on a real database (now = 10 Dec 2026, so the cutoff is 10 Jun 2026)', () => {
    const kept = ['bank_proof', 'offer_letter'];
    let sweep: HrRetentionService;
    let baseline: Awaited<ReturnType<HrRetentionService['sweep']>>;
    const rowsOf = (key: string) => prisma.staffDocument.findMany({ where: { staffId: people[key].id }, orderBy: { kind: 'asc' } });

    beforeAll(async () => {
      sweep = app.get(HrRetentionService);
      baseline = await sweep.sweep(NOW, { dryRun: true });
      const left = await makeStaff('call_agent', 'leftLongAgo', { status: 'deactivated', deactivatedAt: '2026-05-01T06:00:00Z' });
      const leftRecently = await makeStaff('call_agent', 'leftRecently', { status: 'deactivated', deactivatedAt: '2026-09-01T06:00:00Z' });
      const working = await makeStaff('call_agent', 'stillWorking');
      const checker = people.hr.id;
      const doc = (staffId: string, kind: string, note: string | null, expiresOn: Date | null) =>
        prisma.staffDocument.create({ data: { staffId, kind, status: 'verified', note, expiresOn, checkedByStaffId: checker } });
      await doc(left.id, 'id_proof', 'Voter ID seen', null);
      await doc(left.id, 'address_proof', 'Rent agreement', null);
      await doc(left.id, 'driving_licence', null, new Date('2027-05-01T00:00:00Z'));
      await doc(left.id, 'police_verification', null, null);
      for (const kind of kept) await doc(left.id, kind, 'Keep this note', new Date('2027-01-01T00:00:00Z'));
      await doc(leftRecently.id, 'id_proof', 'Voter ID seen', null);
      await doc(working.id, 'driving_licence', null, new Date('2027-05-01T00:00:00Z'));
    });

    it('a dry run counts the person who left long ago (3 rows) and changes nothing', async () => {
      const result = await sweep.sweep(NOW, { dryRun: true });
      expect(result.peopleDue - baseline.peopleDue).toBe(1);
      expect(result.documentRowsDue - baseline.documentRowsDue).toBe(3);
      expect(result.documentRowsCleared).toBe(0);
      const rows = await rowsOf('leftLongAgo');
      expect(rows.find((r) => r.kind === 'id_proof')?.note).toBe('Voter ID seen');
      expect(rows.find((r) => r.kind === 'driving_licence')?.expiresOn).not.toBeNull();
    });

    it('a live run clears the note and expiry of those rows only, keeps every row, its kind and status, and leaves the others alone', async () => {
      const result = await sweep.sweep(NOW, { dryRun: false });
      expect(result.dryRun).toBe(false);
      expect(result.documentRowsCleared).toBeGreaterThanOrEqual(3);
      const rows = await rowsOf('leftLongAgo');
      expect(rows.map((r) => r.kind)).toEqual(['address_proof', 'bank_proof', 'driving_licence', 'id_proof', 'offer_letter', 'police_verification']);
      for (const kind of ['id_proof', 'address_proof', 'driving_licence', 'police_verification']) {
        const row = rows.find((r) => r.kind === kind)!;
        expect([kind, row.note, row.expiresOn, row.status]).toEqual([kind, null, null, 'verified']);
      }
      for (const kind of kept) {
        const row = rows.find((r) => r.kind === kind)!;
        expect([kind, row.note]).toEqual([kind, 'Keep this note']);
        expect(row.expiresOn).not.toBeNull();
      }
      expect((await rowsOf('leftRecently'))[0].note).toBe('Voter ID seen');
      expect((await rowsOf('stillWorking'))[0].expiresOn).not.toBeNull();
    });

    it('a second run finds nothing more for them, and every run is audited with counts only', async () => {
      const again = await sweep.sweep(NOW, { dryRun: false });
      expect(again.documentRowsDue).toBe(0);
      const audits = await prisma.auditLog.findMany({ where: { action: HR_RETENTION_AUDIT_ACTION, actorId: 'system' }, orderBy: { createdAt: 'asc' } });
      expect(audits.length).toBeGreaterThanOrEqual(4);
      const last = audits.at(-1)!;
      expect(last.after).toMatchObject({ dryRun: false, documentRowsDue: 0, documentRowsCleared: 0, filesWired: 0 });
      for (const a of audits) {
        expect(JSON.stringify(a)).not.toMatch(/Voter|Rent|HRR|@laboura/);
        expect(Object.keys(a.after as object).sort()).toEqual(['documentRowsCleared', 'documentRowsDue', 'dryRun', 'failed', 'filesRemoved', 'filesWired', 'peopleDue']);
      }
      await prisma.auditLog.deleteMany({ where: { action: HR_RETENTION_AUDIT_ACTION, actorId: 'system', createdAt: { gte: audits[0].createdAt } } });
    });
  });
});
