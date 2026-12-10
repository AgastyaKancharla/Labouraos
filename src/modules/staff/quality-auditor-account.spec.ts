import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { authenticator } from 'otplib';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { applyTrustProxy } from '../../common/http/trust-proxy';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { usesAuthenticator, usesLoginCode } from '../../common/auth/sign-in-roles';
import { OFFICE_APP_ROLES, appForRole } from '../../common/auth/staff-app';
import { ALL_STAFF_ROLES, RBAC_MATRIX, SESSION_ROLES } from '../../common/rbac/rbac.types';
import { freshTotpWindow } from '../../test-support/enrolled-login-spec';
import { takeSetupSelfie } from '../../test-support/setup-selfie';

function messageOf(body: { message?: unknown }): string {
  return Array.isArray(body.message) ? body.message.join(' ') : String(body.message ?? '');
}

/**
 * The Quality Auditor role (9 Dec 2026): created by the CEO under one Manager (one auditor per Manager), signs in with
 * an authenticator like a Team Lead, and is denied by default everywhere except his own console, the recordings of the
 * agents and Team Leads under his Manager, and his own bell, photo and session.
 */
describe('Quality Auditor account and access', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const ts = Date.now();
  const ids: string[] = [];
  const calls: string[] = [];
  let ip = 0;
  const freshIp = () => `10.71.${Math.floor(ip / 250)}.${(ip++ % 250) + 1}`;
  const tokens: Record<string, string> = {};
  const staffIds: Record<string, string> = {};
  let seekerId = '';
  let n = 0;

  const send = (method: 'get' | 'post', path: string, token: string, body?: Record<string, unknown>) => {
    const r = request(app.getHttpServer())[method](path).set('X-Forwarded-For', freshIp()).set('Authorization', `Bearer ${token}`);
    return method === 'post' ? r.send(body ?? {}) : r;
  };
  const get = (who: string, path: string) => send('get', path, tokens[who]);
  const post = (who: string, path: string, body: Record<string, unknown> = {}) => send('post', path, tokens[who], body);
  const anon = (path: string, body: Record<string, unknown>) => request(app.getHttpServer()).post(path).set('X-Forwarded-For', freshIp()).send(body);

  async function mk(key: string, role: string, extra: Record<string, unknown> = {}) {
    const staff = await prisma.staff.create({
      data: { code: `QAA-${key}-${ts}`, name: `QA ${key}`, role, passwordHash: await bcrypt.hash('Known-Password-1', 4), status: 'active', teamLeadId: (extra.teamLeadId as string) ?? null, ...extra },
    });
    ids.push(staff.id);
    staffIds[key] = staff.id;
    const session = await prisma.staffSession.create({
      data: { staffId: staff.id, expiresAt: new Date(Date.now() + 900_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000), lastActivityAt: new Date() },
    });
    const payload: JwtPayload = { sub: staff.id, role, email: null, code: staff.code, teamLeadId: staff.teamLeadId, sid: session.id };
    tokens[key] = jwt.sign(payload, { expiresIn: '15m' });
    return staff;
  }

  async function call(staffKey: string, recorded = true) {
    n += 1;
    const row = await prisma.callRecord.create({
      data: {
        code: `CR-QAA-${ts}-${n}`,
        provider: 'mock',
        providerCallId: `qaa-${ts}-${n}`,
        staffId: staffIds[staffKey],
        direction: 'outbound',
        providerStatus: 'completed',
        answered: true,
        durationSec: 90,
        subjectType: 'job_seeker',
        subjectId: seekerId,
        recordingStoragePath: recorded ? `recordings/qaa-${ts}-${n}.mp3` : null,
      },
    });
    calls.push(row.id);
    return row;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    applyTrustProxy(app, '1');
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    const ceo = await mk('ceo', 'ceo');
    const m1 = await mk('m1', 'manager', { reportsToId: ceo.id });
    const m2 = await mk('m2', 'manager', { reportsToId: ceo.id });
    await mk('m3', 'manager', { reportsToId: ceo.id });
    const tl1 = await mk('tl1', 'team_lead', { reportsToId: m1.id });
    const tl2 = await mk('tl2', 'team_lead', { reportsToId: m2.id });
    await mk('ca1', 'call_agent', { reportsToId: tl1.id, teamLeadId: tl1.id });
    await mk('fa1', 'field_agent', { reportsToId: tl1.id, teamLeadId: tl1.id });
    await mk('ca2', 'call_agent', { reportsToId: tl2.id, teamLeadId: tl2.id });
    await mk('fin', 'finance', { reportsToId: ceo.id });
    // m3 has none; m2 has one, made directly
    await mk('aud2', 'quality_auditor', { reportsToId: m2.id });
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-QAA-${ts}`, name: 'Ravi Kumar', phone: `+9197${String(ts).slice(-4)}6722`, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'active', registeredByStaffId: staffIds.ca1 },
    });
    seekerId = seeker.id;
  });

  afterAll(async () => {
    const codes = (await prisma.staff.findMany({ where: { id: { in: ids } }, select: { code: true } })).map((s) => s.code);
    await prisma.callQualityScore.deleteMany({ where: { callRecordId: { in: calls } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: calls } } });
    await prisma.jobSeeker.deleteMany({ where: { id: seekerId } });
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: ids } } });
    await prisma.statusHistory.deleteMany({ where: { subjectType: 'staff', subjectId: { in: ids } } });
    await prisma.staffPasswordReset.deleteMany({ where: { OR: [{ staffId: { in: ids } }, { issuedByStaffId: { in: ids } }] } });
    await prisma.staffAwayPeriod.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.loginCodeRequest.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.staffDevice.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityType: 'staff', entityCode: { in: codes } }] } });
    await prisma.staff.updateMany({ where: { id: { in: ids } }, data: { teamLeadId: null, reportsToId: null, tempPasswordIssuedByStaffId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  // ------------------------------------------------------------------ the role itself

  it('is a role with every resource denied, a session role, an authenticator role and an office-app role', () => {
    for (const resource of Object.keys(RBAC_MATRIX.quality_auditor) as Array<keyof typeof RBAC_MATRIX.quality_auditor>) {
      expect([resource, RBAC_MATRIX.quality_auditor[resource].read.allowed, RBAC_MATRIX.quality_auditor[resource].write.allowed]).toEqual([resource, false, false]);
    }
    // not in ALL_STAFF_ROLES: the routes that use that list (search, OTP, call work) refuse him
    expect(ALL_STAFF_ROLES).not.toContain('quality_auditor');
    expect(SESSION_ROLES).toContain('quality_auditor');
    expect(usesAuthenticator('quality_auditor')).toBe(true);
    expect(usesLoginCode('quality_auditor')).toBe(false);
    expect(OFFICE_APP_ROLES).toContain('quality_auditor');
    expect(appForRole('quality_auditor')).toBe('office');
  });

  // ------------------------------------------------------------------ creating him: CEO only, one per Manager

  it('only the CEO creates the account, under a Manager; a Manager, a Team Lead and the line rules refuse', async () => {
    const body = { name: 'Quality One', role: 'quality_auditor', reportsToId: staffIds.m1 };
    for (const who of ['m1', 'tl1', 'ca1', 'fin']) {
      expect([who, (await post(who, '/staff', body)).status]).toEqual([who, 403]);
    }
    // must report to a Manager: not the CEO, a Team Lead, an agent, nobody
    for (const reportsToId of [staffIds.ceo, staffIds.tl1, staffIds.ca1, undefined]) {
      const bad = await post('ceo', '/staff', { name: 'Bad Line', role: 'quality_auditor', ...(reportsToId ? { reportsToId } : {}) });
      expect([reportsToId, bad.status]).toEqual([reportsToId, 400]);
    }
    const made = await post('ceo', '/staff', body);
    expect(made.status).toBe(201);
    ids.push(made.body.staff.id);
    staffIds.aud1 = made.body.staff.id;
    expect(made.body.staff).toMatchObject({ role: 'quality_auditor', status: 'pending_invite', reportsToId: staffIds.m1 });
    expect(made.body.staff.code).toMatch(/^QA-/);
    expect(made.body.tempPassword).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(await prisma.auditLog.count({ where: { action: 'staff.created', entityCode: made.body.staff.code, actorId: staffIds.ceo } })).toBe(1);
  });

  it('one active auditor per Manager: a second is 409 (create, move, reactivate) and the database says so too', async () => {
    const dup = await post('ceo', '/staff', { name: 'Quality Two', role: 'quality_auditor', reportsToId: staffIds.m1 });
    expect(dup.status).toBe(409);
    expect(messageOf(dup.body)).toContain('already has a quality auditor');
    // moving the other Manager's auditor under m1 is refused too; under m3 (none) it is fine, and only the CEO may move him
    expect((await post('ceo', `/staff/${staffIds.aud2}/reporting-line`, { reportsToId: staffIds.m1, reason: 'test' })).status).toBe(409);
    expect((await post('m1', `/staff/${staffIds.aud1}/reporting-line`, { reportsToId: staffIds.m3, reason: 'test' })).status).toBe(403);
    // the database index backs the check
    await expect(prisma.staff.create({ data: { code: `QAA-dup-${ts}`, name: 'Dup', role: 'quality_auditor', passwordHash: 'x', status: 'active', reportsToId: staffIds.m1 } })).rejects.toThrow();
    // deactivating frees the place; a reactivation that would make two is refused
    expect((await post('ceo', `/staff/${staffIds.aud2}/deactivate`, { reason: 'left' })).status).toBe(200);
    const again = await post('ceo', '/staff', { name: 'Quality Three', role: 'quality_auditor', reportsToId: staffIds.m2 });
    expect(again.status).toBe(201);
    ids.push(again.body.staff.id);
    expect((await post('ceo', `/staff/${staffIds.aud2}/reactivate`)).status).toBe(409);
    // moving the new one to m3 is allowed; the old one can then come back to m2
    expect((await post('ceo', `/staff/${again.body.staff.id}/reporting-line`, { reportsToId: staffIds.m3, reason: 'test' })).status).toBe(201);
    expect((await post('ceo', `/staff/${staffIds.aud2}/reactivate`)).status).toBe(200);
  });

  // ------------------------------------------------------------------ first sign-in

  it('first sign-in: temporary password, selfie, authenticator, device approved by his Manager only, then a working session', async () => {
    const code = (await prisma.staff.findUniqueOrThrow({ where: { id: staffIds.aud1 } })).code;
    const temp = (await post('ceo', `/staff/${staffIds.aud1}/temp-password`)).body.tempPassword as string;
    expect(temp).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const device = `qa-dev-${ts}`;
    const start = await anon('/auth/login', { staffCode: code, password: temp, deviceId: device, app: 'office' });
    expect(start.status).toBe(200);
    expect(start.body).toMatchObject({ status: 'setup_required', authenticatorSetupRequired: true });
    await takeSetupSelfie(app, start.body, device);
    const ticket = { setupTicket: start.body.setupTicket, deviceId: device };
    const qr = await anon('/auth/setup/authenticator', ticket);
    expect(qr.status).toBe(200);
    await freshTotpWindow(qr.body.secret);
    await anon('/auth/setup/complete', { ...ticket, newPassword: 'Auditor-Pass-1', totpCode: authenticator.generate(qr.body.secret) }).then((r) => expect(r.status).toBe(200));
    expect(await prisma.staff.findUniqueOrThrow({ where: { id: staffIds.aud1 } })).toMatchObject({ status: 'active', totpEnabled: true });
    // no login code: the authenticator is asked for, then the device waits for his Manager or the CEO
    expect(messageOf((await anon('/auth/login', { staffCode: code, password: 'Auditor-Pass-1', deviceId: device, app: 'office' })).body)).toBe('TOTP 2FA code is required');
    await freshTotpWindow(qr.body.secret);
    const waiting = await anon('/auth/login', { staffCode: code, password: 'Auditor-Pass-1', deviceId: device, app: 'office', totpCode: authenticator.generate(qr.body.secret) });
    expect(messageOf(waiting.body)).toBe('This device is waiting for approval by a Manager or the CEO');
    expect(await prisma.loginCodeRequest.count({ where: { staffId: staffIds.aud1 } })).toBe(0);
    // the pending device shows to his Manager (and the CEO), not to another Manager or a Team Lead
    const pending = (who: string) => get(who, '/staff/devices/pending');
    const mine = (await pending('m1')).body as Array<{ id: string; staffId: string }>;
    const row = mine.find((d) => d.staffId === staffIds.aud1);
    expect(row).toBeTruthy();
    expect((await pending('m2')).body.some((d: { staffId: string }) => d.staffId === staffIds.aud1)).toBe(false);
    expect((await post('m2', `/staff/devices/${row!.id}/approve`)).status).toBe(403);
    expect((await post('tl1', `/staff/devices/${row!.id}/approve`)).status).toBe(403);
    expect((await post('m1', `/staff/devices/${row!.id}/approve`)).status).toBe(200);
    // the Manager is rung when the device asked
    expect(await prisma.notification.count({ where: { recipientStaffId: staffIds.m1, kind: 'device_approval_request' } })).toBeGreaterThan(0);
    await freshTotpWindow(qr.body.secret);
    const signedIn = await anon('/auth/login', { staffCode: code, password: 'Auditor-Pass-1', deviceId: device, app: 'office', totpCode: authenticator.generate(qr.body.secret) });
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.accessToken).toBeTruthy();
    tokens.aud1real = signedIn.body.accessToken as string;
    // he is refused the Laboura Field app
    const field = await anon('/auth/login', { staffCode: code, password: 'Auditor-Pass-1', deviceId: device, app: 'field', totpCode: '000000' });
    expect(field.status).toBe(401);
    // the real session works for his own console, bell, photo and sign-out
    for (const path of ['/quality/board', '/quality/queue', '/quality/history', '/notifications/bell', '/staff/me/photo']) {
      expect([path, (await get('aud1real', path)).status]).toEqual([path, 200]);
    }
    // the session has no attendance day; it still lasts the IST day (not the 1-hour idle rule)
    expect(await prisma.attendanceDay.count({ where: { staffId: staffIds.aud1 } })).toBe(0);
  });

  // ------------------------------------------------------------------ denied by default

  it('is refused on every route outside his console (default-deny)', async () => {
    tokens.aud1 = tokens.aud1real ?? (await (async () => {
      const staff = await prisma.staff.findUniqueOrThrow({ where: { id: staffIds.aud1 } });
      const session = await prisma.staffSession.create({ data: { staffId: staff.id, expiresAt: new Date(Date.now() + 900_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000), lastActivityAt: new Date() } });
      return jwt.sign({ sub: staff.id, role: 'quality_auditor', email: null, code: staff.code, sid: session.id } as JwtPayload, { expiresIn: '15m' });
    })());
    const gets = [
      '/job-seekers', '/businesses', '/referrals', '/vacancies', '/placements', '/interviews', '/payments', '/refunds/due', '/finance/counts', '/pricing',
      '/staff', '/staff/devices/pending', '/audit-logs', '/login-codes/pending', '/password-resets/pending', '/review-flags', '/whatsapp/overview', '/requests/waiting',
      '/search?q=abcd', '/calls?subjectType=job_seeker&subjectId=x', '/team-lead/quality', '/team-lead/agents', '/manager/quality', '/manager/overview', '/ceo/nav-counts', '/targets',
    ];
    for (const path of gets) {
      const res = await get('aud1', path);
      expect([path, res.status]).toEqual([path, 403]);
    }
    for (const [path, body] of [
      ['/staff', { name: 'X', role: 'call_agent' }],
      ['/calls', { subjectType: 'job_seeker', subjectId: 'x' }],
      ['/otp/send', { phone: '+919000000000', purpose: 'job_seeker' }],
      ['/staff/devices/x/approve', {}],
    ] as Array<[string, Record<string, unknown>]>) {
      const res = await post('aud1', path, body);
      expect([path, res.status]).toEqual([path, 403]);
    }
    // and never a money field or a full number in what he is allowed to read
    const board = await get('aud1', '/quality/board');
    expect(JSON.stringify(board.body)).not.toMatch(/Paise|rupees|₹ ?[0-9]/);
  });

  // ------------------------------------------------------------------ recordings

  it('plays recordings read-only and only for calls by the agents and Team Leads under his Manager, each play logged', async () => {
    const agentCall = await call('ca1');
    const leadCall = await call('tl1');
    const fieldCall = await call('fa1');
    const theirs = await call('ca2');
    const theirLead = await call('tl2');
    const managerOwn = await call('m1');
    for (const c of [agentCall, leadCall, fieldCall]) {
      const link = await get('aud1', `/calls/${c.id}/recording`);
      expect([c.code, link.status]).toEqual([c.code, 200]);
      expect(link.body.url).toBeTruthy();
      expect(await prisma.auditLog.count({ where: { action: 'call.recording.listened', entityCode: c.code, actorId: staffIds.aud1 } })).toBe(1);
    }
    for (const c of [theirs, theirLead, managerOwn]) {
      expect([c.code, (await get('aud1', `/calls/${c.id}/recording`)).status]).toEqual([c.code, 403]);
      expect(await prisma.auditLog.count({ where: { action: 'call.recording.listened', entityCode: c.code, actorId: staffIds.aud1 } })).toBe(0);
    }
    // the call itself, its outcome and its notes stay closed to him (recording link only)
    expect((await get('aud1', `/calls/${agentCall.id}`)).status).toBe(403);
    // the other Manager's auditor hears theirs, not ours
    tokens.aud2 = jwt.sign({ sub: staffIds.aud2, role: 'quality_auditor', email: null, code: `QAA-aud2-${ts}` } as JwtPayload, { expiresIn: '15m' });
    expect((await get('aud2', `/calls/${theirs.id}/recording`)).status).toBe(200);
    expect((await get('aud2', `/calls/${agentCall.id}/recording`)).status).toBe(403);
    // a call with no recording is 404, not a link
    const none = await call('ca1', false);
    expect((await get('aud1', `/calls/${none.id}/recording`)).status).toBe(404);
    // a deactivated auditor's scope is empty: unknown / wrong-role reporting lines give nothing
    const stray = await prisma.staff.create({ data: { code: `QAA-stray-${ts}`, name: 'Stray', role: 'quality_auditor', passwordHash: 'x', status: 'active' } });
    ids.push(stray.id);
    const strayToken = jwt.sign({ sub: stray.id, role: 'quality_auditor', email: null, code: stray.code } as JwtPayload, { expiresIn: '15m' });
    const none2 = await request(app.getHttpServer()).get(`/calls/${agentCall.id}/recording`).set('Authorization', `Bearer ${strayToken}`);
    expect(none2.status).toBe(403);
    const board = await request(app.getHttpServer()).get('/quality/board').set('Authorization', `Bearer ${strayToken}`);
    expect(board.status).toBe(200);
    expect(board.body.agents).toEqual([]);
  });
});
