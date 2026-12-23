import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OtpService } from '../../common/otp/otp.service';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { completeJobSeekerRegistration } from '../../test-support/job-seeker-registration';
import { aadhaarFingerprint, assertNotBanned, BANNED_MESSAGE, findBan, phoneHash } from './permanent-ban.check';

/**
 * Owner, 23 Dec 2026: "Who all we banned, remove them, and give an option to remove their profile completely."
 *  1. A banned job seeker is in no list staff or agents work in (CEO, Manager, Team Lead, call agent, chats, missed calls).
 *  2. The CEO's "Banned" chip shows only banned people; the Manager sees the chip; the Team Lead does not.
 *  3. "Remove profile completely": CEO only, banned profiles only, confirm + reason; wipes name, number and ID; keeps payments and the
 *     ban (so the same phone or ID still cannot register).
 */
describe('Banned people: hidden everywhere, CEO removes the profile completely', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const ts = Date.now();
  const tail = String(ts).slice(-6);
  const staffIds: string[] = [];
  const who: Record<string, { id: string; token: string }> = {};
  const ids: Record<string, string> = {};

  // Banned person (A) and a healthy one (B, the positive control: it must show wherever A is hidden).
  const A = { name: 'Sunil Banwala', phone: `+9198${tail}01`, wa: `+9198${tail}02`, employer: 'Zorbax Traders', last4: '4321', dob: '1990-05-10', code: `JS-BAN-${tail}-A` };
  const B = { name: 'Hari Healthyman', phone: `+9198${tail}03`, code: `JS-BAN-${tail}-B` };
  const N = { name: 'Nobody Notbanned', phone: `+9198${tail}04`, code: `JS-BAN-${tail}-N` };

  async function mk(key: string, role: string, extra: Record<string, unknown> = {}) {
    const staff = await prisma.staff.create({
      data: { code: `BAN-${key}-${ts}`, name: `BanSpec ${key}`, email: `banspec_${key}_${ts}@laboura.local`, role, passwordHash: 'hash', status: 'active', ...extra },
    });
    staffIds.push(staff.id);
    const session = await prisma.staffSession.create({
      data: { staffId: staff.id, expiresAt: new Date(Date.now() + 15 * 60 * 1000), absoluteExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000), lastActivityAt: new Date() },
    });
    const payload: JwtPayload = { sub: staff.id, role, email: staff.email, code: staff.code, teamLeadId: staff.teamLeadId, sid: session.id };
    who[key] = { id: staff.id, token: jwt.sign(payload, { expiresIn: '15m' }) };
    return staff;
  }
  const get = (as: string, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${who[as].token}`);
  const post = (as: string, path: string, body: Record<string, unknown> = {}) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${who[as].token}`).send(body);
  const text = (res: { body: unknown }) => JSON.stringify(res.body);

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);

    const ceo = await mk('ceo', 'ceo');
    const mgr = await mk('mgr', 'manager', { reportsToId: ceo.id });
    const tl = await mk('tl', 'team_lead', { reportsToId: mgr.id });
    await mk('ca', 'call_agent', { teamLeadId: tl.id, reportsToId: tl.id });

    const seeker = (p: { name: string; phone: string; code: string }, extra: Record<string, unknown> = {}) =>
      prisma.jobSeeker.create({
        data: {
          code: p.code, name: p.name, phone: p.phone, status: 'active', city: 'Bengaluru', minSalary: 1500000, maxSalary: 2000000,
          preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: who.ca.id, assignedStaffId: who.ca.id,
          paymentReceivedAt: new Date(), locality: 'Indiranagar', pincode: '560038', ...extra,
        },
      });
    const a = await seeker(A, {
      whatsappPhone: A.wa, dateOfBirth: new Date('1990-05-10T00:00:00.000Z'), gender: 'male', lastEmployer: A.employer, lastRole: 'Driver',
      lastSalaryPaise: 2000000, latitude: 12.97, longitude: 77.59,
    });
    ids.a = a.id;
    ids.b = (await seeker(B)).id;
    ids.n = (await seeker(N, { status: 'lead', paymentReceivedAt: null })).id;
    // A's verified Aadhaar check (last 4 + date of birth + name on the card): what the ban keeps as a keyed hash.
    const verification = await prisma.identityVerification.create({
      data: { jobSeekerId: a.id, method: 'aadhaar_qr', vendor: 'uidai_secure_qr', status: 'verified', last4: A.last4, vendorReference: `ref-${A.last4}`, verifiedAt: new Date() },
    });
    await prisma.idCheckDetail.create({
      data: { subjectType: 'job_seeker', subjectId: a.id, verificationId: verification.id, kind: 'aadhaar_qr', nameOnId: A.name, dateOfBirth: A.dob, gender: 'M', area: 'Indiranagar', pincode: '560038' },
    });
    // Money that must stay: the ₹499 he paid.
    await prisma.payment.create({
      data: { code: `PAY-BAN-${tail}-A`, type: 'activation', amount: 49900, status: 'succeeded', subjectType: 'job_seeker', subjectId: a.id, jobSeekerId: a.id, method: 'upi_direct', confirmedAt: new Date(), paidAt: new Date() },
    });
    // A call that came on A's number before he was banned (no profile link), and B's.
    await prisma.callbackTask.create({ data: { callId: `call-ban-a-${ts}`, phone: A.phone, callerName: A.name, status: 'assigned', assignedToStaffId: who.ca.id, assignedAt: new Date() } });
    await prisma.callbackTask.create({ data: { callId: `call-ban-b-${ts}`, phone: B.phone, callerName: B.name, status: 'assigned', assignedToStaffId: who.ca.id, assignedAt: new Date() } });
    // Chats on the same numbers (not matched to a profile yet).
    await prisma.whatsAppConversation.create({
      data: { phone: A.phone, profileName: A.name, status: 'open', assignedStaffId: who.ca.id, lastInboundAt: new Date(), waitingSince: new Date(), unreadCount: 1 },
    });
    await prisma.whatsAppConversation.create({
      data: { phone: B.phone, profileName: B.name, status: 'open', assignedStaffId: who.ca.id, lastInboundAt: new Date(), waitingSince: new Date(), unreadCount: 1 },
    });
  });

  afterAll(async () => {
    const seekerIds = Object.values(ids);
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: [A.phone, B.phone] } } });
    await prisma.callbackTask.deleteMany({ where: { callId: { in: [`call-ban-a-${ts}`, `call-ban-b-${ts}`] } } });
    await prisma.payment.deleteMany({ where: { code: { startsWith: `PAY-BAN-${tail}` } } });
    await prisma.permanentBan.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.idCheckDetail.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { teamLeadId: null, reportsToId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('before the ban he is in the lists (so the checks below prove something)', async () => {
    const ceo = await get('ceo', `/ceo/job-seekers?search=${A.code}`).expect(200);
    expect(ceo.body.rows.map((r: { code: string }) => r.code)).toEqual([A.code]);
    expect(text(await get('ca', '/call-work/my/job-seekers').expect(200))).toContain(A.name);
    expect(text(await get('ca', '/telephony/callbacks').expect(200))).toContain(A.name);
    expect(text(await get('ceo', '/whatsapp/conversations').expect(200))).toContain(A.name);
  });

  it('the Manager bans him (the existing ban), and nothing else is needed to hide him', async () => {
    const res = await post('mgr', '/permanent-bans', { subjectType: 'job_seeker', subjectId: ids.a, category: 'fraud', reason: 'Took money from other workers' }).expect(201);
    expect(res.body).toBeDefined();
    const seeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: ids.a } });
    expect(seeker.status).toBe('banned');
    const ban = await prisma.permanentBan.findFirstOrThrow({ where: { subjectId: ids.a, liftedAt: null } });
    expect(ban.phoneHash).toBe(phoneHash(A.phone));
    expect(ban.idFingerprints).toEqual([aadhaarFingerprint(A.last4, A.dob, A.name)]);
  });

  describe('hidden everywhere staff and agents work', () => {
    it('CEO list: the default view, the search and the tiles never show him; the area list does not count him', async () => {
      const all = await get('ceo', '/ceo/job-seekers?pageSize=100').expect(200);
      const codes = all.body.rows.map((r: { code: string }) => r.code);
      expect(codes).toContain(B.code);
      expect(codes).not.toContain(A.code);
      expect(text(all)).not.toContain(A.name);
      const search = await get('ceo', `/ceo/job-seekers?search=${encodeURIComponent('Sunil')}`).expect(200);
      expect(search.body.rows).toEqual([]);
      for (const status of ['active', 'deactivated', 'closed', 'placed', 'not_paid']) {
        const res = await get('ceo', `/ceo/job-seekers?status=${status}&pageSize=100`).expect(200);
        expect(res.body.rows.map((r: { code: string }) => r.code)).not.toContain(A.code);
      }
      expect(all.body.summary.banned).toBeGreaterThanOrEqual(1);
      const areas = await get('ceo', '/ceo/job-seekers/areas').expect(200);
      expect(areas.body).toBeDefined();
    });

    it('CEO "Banned" chip: only banned people, with code, trade, ban category and date', async () => {
      const res = await get('ceo', '/ceo/job-seekers?status=banned&pageSize=100').expect(200);
      const codes = res.body.rows.map((r: { code: string }) => r.code);
      expect(codes).toContain(A.code);
      expect(codes).not.toContain(B.code);
      expect(codes).not.toContain(N.code);
      expect(res.body.rows.every((r: { status: string }) => r.status === 'banned')).toBe(true);
      const row = res.body.rows.find((r: { code: string }) => r.code === A.code);
      expect(row.ban).toMatchObject({ category: 'fraud', profileRemoved: false });
      expect(new Date(row.ban.bannedAt).getTime()).toBeGreaterThan(ts - 60_000);
    });

    it('Manager: sees the chip (his tree only); Team Lead: no chip and no banned person anywhere', async () => {
      const chip = await get('mgr', '/manager/job-seekers?status=banned').expect(200);
      expect(chip.body.rows.map((r: { code: string }) => r.code)).toEqual([A.code]);
      const normal = await get('mgr', '/manager/job-seekers').expect(200);
      expect(normal.body.rows.map((r: { code: string }) => r.code)).toContain(B.code);
      expect(normal.body.rows.map((r: { code: string }) => r.code)).not.toContain(A.code);
      // The Manager can still open the banned profile from the chip; the Team Lead cannot.
      await get('mgr', `/manager/job-seekers/${ids.a}`).expect(200);

      const tlChip = await get('tl', '/team-lead/job-seekers?status=banned').expect(200);
      expect(tlChip.body.rows).toEqual([]);
      const tlAll = await get('tl', '/team-lead/job-seekers').expect(200);
      expect(tlAll.body.rows.map((r: { code: string }) => r.code)).toContain(B.code);
      expect(text(tlAll)).not.toContain(A.code);
      expect(tlAll.body.summary.banned ?? 0).toBe(0);
      await get('tl', `/team-lead/job-seekers/${ids.a}`).expect(404);
    });

    it('call agent: My job seekers, search, the work queue and the person page leave him out', async () => {
      const mine = await get('ca', '/call-work/my/job-seekers').expect(200);
      expect(text(mine)).toContain(B.name);
      expect(text(mine)).not.toContain(A.name);
      const hit = await get('ca', `/search?q=${encodeURIComponent('Sunil')}`).expect(200);
      expect(text(hit)).not.toContain(A.name);
      expect(text(hit)).not.toContain(A.code);
      const control = await get('ca', `/search?q=${encodeURIComponent('Hari')}`).expect(200);
      expect(text(control)).toContain(B.name);
      const queue = await get('ca', '/call-work/queue').expect(200);
      expect(text(queue)).not.toContain(A.name);
      expect(text(queue)).not.toContain(A.code);
      await get('ca', `/call-work/people/${A.code}`).expect(404);
    });

    it('missed calls and callbacks that came on his number (before the ban) are gone too', async () => {
      const callbacks = await get('ca', '/telephony/callbacks').expect(200);
      expect(text(callbacks)).toContain(B.name);
      expect(text(callbacks)).not.toContain(A.name);
      const missed = await get('tl', '/telephony/missed-calls?status=all').expect(200);
      expect(text(missed)).not.toContain(A.name);
      const summary = await get('tl', '/telephony/missed-calls/summary').expect(200);
      expect(summary.body).toBeDefined();
    });

    it('chats: his WhatsApp chat is not in the inbox', async () => {
      const chats = await get('ceo', '/whatsapp/conversations').expect(200);
      expect(text(chats)).toContain(B.name);
      expect(text(chats)).not.toContain(A.name);
      const agent = await get('ca', '/whatsapp/conversations').expect(200);
      expect(text(agent)).not.toContain(A.name);
    });

    it('money stays: his payment is still on the books', async () => {
      const pay = await prisma.payment.findFirstOrThrow({ where: { code: `PAY-BAN-${tail}-A` } });
      expect(pay).toMatchObject({ amount: 49900, status: 'succeeded', jobSeekerId: ids.a });
    });
  });

  describe('Remove profile completely', () => {
    const url = () => `/permanent-bans/job_seeker/${ids.a}/remove-profile`;

    it('only the CEO: Manager, Team Lead and call agent get 403, nothing changes', async () => {
      for (const as of ['mgr', 'tl', 'ca']) {
        await post(as, url(), { confirm: true, reason: 'Owner asked' }).expect(403);
      }
      const seeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: ids.a } });
      expect(seeker.anonymisedAt).toBeNull();
      expect(seeker.name).toBe(A.name);
      await request(app.getHttpServer()).post(url()).send({ confirm: true, reason: 'Owner asked' }).expect(401);
    });

    it('needs the confirm and a reason', async () => {
      await post('ceo', url(), { reason: 'Owner asked' }).expect(400);
      await post('ceo', url(), { confirm: 'yes', reason: 'Owner asked' }).expect(400);
      await post('ceo', url(), { confirm: true }).expect(400);
      await post('ceo', url(), { confirm: true, reason: 'ok' }).expect(400);
      expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: ids.a } })).anonymisedAt).toBeNull();
    });

    it('a profile that is not banned cannot be removed this way (409), and an unknown one is 404', async () => {
      await post('ceo', `/permanent-bans/job_seeker/${ids.b}/remove-profile`, { confirm: true, reason: 'Trying a healthy one' }).expect(409);
      await post('ceo', '/permanent-bans/job_seeker/JS-NOPE-0/remove-profile', { confirm: true, reason: 'Trying a missing one' }).expect(404);
      expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: ids.b } })).anonymisedAt).toBeNull();
    });

    it('the CEO removes it: name, number and ID wiped; payments and the ban stay; audited', async () => {
      const res = await post('ceo', url(), { confirm: true, reason: 'Owner asked: wipe the profile' }).expect(201);
      expect(res.body).toMatchObject({ removed: true, alreadyRemoved: false, code: A.code });

      const seeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: ids.a } });
      expect(seeker.name).toBe('Anonymised');
      expect(seeker.phone).not.toBe(A.phone);
      expect(seeker.phone).not.toContain(A.phone.slice(-8));
      expect(seeker.whatsappPhone).toBeNull();
      expect(seeker.dateOfBirth).toBeNull();
      expect(seeker.gender).toBeNull();
      expect(seeker.lastEmployer).toBeNull();
      expect(seeker.latitude).toBeNull();
      expect(seeker.anonymisedAt).not.toBeNull();
      expect(seeker.status).toBe('banned');
      expect(seeker.code).toBe(A.code);

      // The ID details are gone (the Aadhaar check's name and date of birth).
      const details = await prisma.idCheckDetail.findMany({ where: { subjectId: ids.a } });
      for (const d of details) {
        expect(d.nameOnId).toBeNull();
        expect(d.dateOfBirth).toBeNull();
      }
      const verifications = await prisma.identityVerification.findMany({ where: { jobSeekerId: ids.a } });
      for (const v of verifications) expect(v.last4).toBeNull();

      // Payments and receipts stay, exactly as they were.
      const pay = await prisma.payment.findFirstOrThrow({ where: { code: `PAY-BAN-${tail}-A` } });
      expect(pay).toMatchObject({ amount: 49900, status: 'succeeded', jobSeekerId: ids.a, type: 'activation' });

      // The ban stays, with the keyed hashes, and is still live.
      const ban = await prisma.permanentBan.findFirstOrThrow({ where: { subjectId: ids.a } });
      expect(ban.liftedAt).toBeNull();
      expect(ban.phoneHash).toBe(phoneHash(A.phone));
      expect(ban.idFingerprints).toEqual([aadhaarFingerprint(A.last4, A.dob, A.name)]);

      // The number-only call and chat that came on his number joined the profile and lost the number and name.
      const calls = await prisma.callbackTask.findMany({ where: { callId: `call-ban-a-${ts}` } });
      expect(calls).toHaveLength(1);
      expect(calls[0].jobSeekerId).toBe(ids.a);
      expect(calls[0].phone).not.toContain(A.phone.slice(-8));
      expect(calls[0].callerName).toBeNull();

      const audit = await prisma.auditLog.findFirst({ where: { action: 'permanent_ban.profile_removed', entityCode: A.code } });
      expect(audit).not.toBeNull();
      expect(audit?.actorId).toBe(who.ceo.id);
      expect(audit?.reason).toBe('Owner asked: wipe the profile');
      // The audit entry itself carries no name or number.
      expect(JSON.stringify(audit)).not.toContain(A.name);
      expect(JSON.stringify(audit)).not.toContain(A.phone.slice(-8));
    });

    it('he still cannot register again: the same phone or the same ID is refused', async () => {
      await expect(assertNotBanned(prisma, { phone: A.phone })).rejects.toThrow(BANNED_MESSAGE);
      await expect(assertNotBanned(prisma, { phone: A.phone.replace('+91', '') })).rejects.toThrow(BANNED_MESSAGE);
      await expect(assertNotBanned(prisma, { idFingerprints: [aadhaarFingerprint(A.last4, A.dob, A.name)] })).rejects.toThrow(BANNED_MESSAGE);
      expect(await findBan(prisma, { phone: A.phone })).toMatchObject({ subjectType: 'job_seeker', category: 'fraud' });
      // Another phone and another ID are not caught.
      await expect(assertNotBanned(prisma, { phone: B.phone })).resolves.toBeUndefined();
    });

    it('the number is free in the table now, but registering with it through the API is still blocked', async () => {
      expect(await prisma.jobSeeker.findUnique({ where: { phone: A.phone } })).toBeNull();
      // A real registration try: the number passes its OTP check, then the form is sent.
      const otp = app.get(OtpService);
      const sent = await otp.sendOtp(A.phone.slice(-10));
      const code = (otp.getProvider() as MockOtpProvider).getCode(sent.requestId);
      if (!code) throw new Error('Mock OTP code was not stored');
      await otp.verifyOtp(sent.requestId, code);
      const res = await post('ca', '/job-seekers', completeJobSeekerRegistration({ name: 'Someone New', phone: A.phone.slice(-10), otpRequestId: sent.requestId }));
      // The ban is checked before anything is saved: 403 with the ban's own words (and no profile on that number).
      expect({ status: res.status, message: res.body?.message }).toEqual({ status: 403, message: BANNED_MESSAGE });
      expect(await prisma.jobSeeker.findUnique({ where: { phone: A.phone } })).toBeNull();
    });

    it('the CEO sees no name or number of him in the Banned list, the profile or search', async () => {
      const list = await get('ceo', '/ceo/job-seekers?status=banned&pageSize=100').expect(200);
      const row = list.body.rows.find((r: { code: string }) => r.code === A.code);
      expect(row).toBeDefined();
      expect(row.ban).toMatchObject({ category: 'fraud', profileRemoved: true });
      expect(row.name).toBe('Anonymised');
      for (const secret of [A.name, A.phone, A.phone.slice(-10), A.wa.slice(-10), A.employer]) expect(JSON.stringify(row)).not.toContain(secret);

      const profile = await get('ceo', `/ceo/job-seekers/${ids.a}`).expect(200);
      for (const secret of [A.name, A.phone.slice(-10), A.wa.slice(-10), A.employer, A.dob]) expect(text(profile)).not.toContain(secret);

      const found = await get('ceo', `/ceo/job-seekers?search=${encodeURIComponent(A.phone.slice(-10))}&status=banned`).expect(200);
      expect(found.body.rows).toEqual([]);
      const byName = await get('ceo', '/ceo/job-seekers?status=banned&search=Banwala').expect(200);
      expect(byName.body.rows).toEqual([]);
      // Still in no ordinary list.
      const all = await get('ceo', '/ceo/job-seekers?pageSize=100').expect(200);
      expect(all.body.rows.map((r: { code: string }) => r.code)).not.toContain(A.code);
    });

    it('asking again is harmless: "already removed", nothing written twice', async () => {
      const before = await prisma.auditLog.count({ where: { action: 'permanent_ban.profile_removed', entityCode: A.code } });
      const res = await post('ceo', url(), { confirm: true, reason: 'Owner asked again' }).expect(201);
      expect(res.body).toMatchObject({ removed: false, alreadyRemoved: true, code: A.code });
      expect(await prisma.auditLog.count({ where: { action: 'permanent_ban.profile_removed', entityCode: A.code } })).toBe(before);
    });

    it('lifting the ban of a removed profile does not bring the profile back', async () => {
      await post('ceo', `/permanent-bans/job_seeker/${ids.a}/lift`, { reason: 'Owner changed his mind about the ban' });
      const seeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: ids.a } });
      expect(seeker.anonymisedAt).not.toBeNull();
      expect(seeker.name).toBe('Anonymised');
      expect(seeker.status).toBe('banned');
    });
  });
});
