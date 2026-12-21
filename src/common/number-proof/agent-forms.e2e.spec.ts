import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { AttendanceService } from '../../modules/attendance/attendance.service';
import { encryptCallRoutingPhone } from '../../modules/staff/call-routing-key';
import { completeJobSeekerRegistration } from '../../test-support/job-seeker-registration';
import { phoneProofHash } from './number-proof.service';
import { MessagingService } from '../../modules/message/messaging.service';

const MIN = 60_000;

/** NO_CODE_PROOF: the agent forms (job seeker, business with branch contacts, partner) take a number proof instead of a code. */
describe('Agent forms with number proof instead of a code (A2)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const phones: string[] = [];
  let n = 0;
  let msg = 0;
  const saved = { ...process.env };
  type S = { id: string; role: string; code: string; phone: string };
  let agent: S;
  let other: S;
  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const api = () => request(app.getHttpServer());
  const newPhone = () => {
    n += 1;
    const p = `+9171${stamp.slice(-5)}${String(n).padStart(3, '0')}`;
    phones.push(p);
    return p;
  };
  const on = () => { process.env.NO_CODE_PROOF = 'on'; delete process.env.NO_CODE_GATES; };
  const off = () => { delete process.env.NO_CODE_PROOF; delete process.env.NO_CODE_GATES; };

  async function makeStaff(role: string): Promise<S> {
    const phone = newPhone();
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `AF-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`, name: `Forms ${role} ${i}`, email: `af-${role}-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Forms-Password-1', 4), role, status: 'active', callRoutingPhone: encryptCallRoutingPhone(phone),
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code, phone };
  }

  async function sentHi(phone: string, ago = MIN) {
    const conversation = await prisma.whatsAppConversation.upsert({ where: { phone }, update: {}, create: { phone, status: 'open' } });
    const id = `wamid.af.${stamp}.${(msg += 1)}`;
    await prisma.whatsAppMessage.create({
      data: { conversationId: conversation.id, direction: 'in', kind: 'text', body: 'Hi', providerMessageId: id, status: 'received', createdAt: new Date(Date.now() - ago) },
    });
    return { id, conversationId: conversation.id };
  }

  async function answeredCall(staffId: string, phone: string) {
    const code = `AF-CALL-${stamp}-${(msg += 1)}`;
    return prisma.callRecord.create({
      data: {
        code, provider: 'mock', providerCallId: code, direction: 'outbound', staffId, providerStatus: 'completed',
        answered: true, answeredAt: new Date(Date.now() - MIN), customerPhoneHash: phoneProofHash(phone), agentOutcome: 'other',
      },
    });
  }

  const seeker = (phone: string, extra: Record<string, unknown> = {}) =>
    completeJobSeekerRegistration({ name: 'Proof Seeker', phone, heardFrom: 'walk_in', ...extra });
  const business = (phone: string, extra: Record<string, unknown> = {}) => ({
    name: `Proof Shop ${stamp}-${(msg += 1)}`, phone, locality: 'Koramangala', contactPersonName: 'Owner', contactPersonRole: 'owner', heardFrom: 'field_visit', ...extra,
  });
  const partner = (phone: string, extra: Record<string, unknown> = {}) => ({
    name: 'Proof Partner', phone, type: 'individual', whatsappPhone: phone, individualRole: 'shop_staff', locality: 'JP Nagar', pincode: '560078', heardFrom: 'other', ...extra,
  });

  beforeAll(async () => {
    process.env.PERMANENT_BAN_HASH_KEY ??= 'dev_permanent_ban_hash_key_change_in_production_xx';
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    agent = await makeStaff('call_agent');
    other = await makeStaff('call_agent');
    process.env.TELECMI_AGENTS = JSON.stringify({ [agent.phone.slice(-10)]: '201_1111112' });
    await app.get(AttendanceService).login(agent.id, {});
    await app.get(AttendanceService).setStatus(agent.id, 'available');
  }, 120000);

  afterEach(() => {
    process.env.NO_CODE_PROOF = saved.NO_CODE_PROOF as string;
    if (saved.NO_CODE_PROOF === undefined) delete process.env.NO_CODE_PROOF;
  });

  afterAll(async () => {
    delete process.env.TELECMI_AGENTS;
    const convs = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    const seekers = await prisma.jobSeeker.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    const biz = await prisma.business.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    const refs = await prisma.referral.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    const subjectIds = [...seekers, ...biz, ...refs].map((r) => r.id);
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convs.map((c) => c.id) } } });
    await prisma.phoneProof.deleteMany({ where: { OR: [{ staffId: { in: staffIds } }, { subjectId: { in: subjectIds } }] } });
    await prisma.callRecord.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: biz.map((b) => b.id) } } });
    await prisma.businessBranch.deleteMany({ where: { businessId: { in: biz.map((b) => b.id) } } });
    await prisma.statusHistory?.deleteMany?.({ where: { subjectId: { in: subjectIds } } }).catch(() => undefined);
    await prisma.jobSeekerLanguage.deleteMany({ where: { jobSeekerId: { in: seekers.map((s) => s.id) } } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: { in: seekers.map((s) => s.id) } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekers.map((s) => s.id) } } }).catch(() => undefined);
    await prisma.business.deleteMany({ where: { id: { in: biz.map((b) => b.id) } } }).catch(() => undefined);
    await prisma.referral.deleteMany({ where: { id: { in: refs.map((r) => r.id) } } }).catch(() => undefined);
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } }).catch(() => undefined);
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  });

  describe('with NO_CODE_PROOF off nothing changes', () => {
    it('a form still needs its code: a proof method alone saves nothing, and no proof row is written', async () => {
      off();
      const phone = newPhone();
      await sentHi(phone);
      const res = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(phone, { proofMethod: 'whatsapp_inbound' }));
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain('otpRequestId');
      expect((await api().post('/businesses').set('Authorization', bearer(agent)).send(business(phone, { proofMethod: 'whatsapp_inbound' }))).status).toBe(400);
      expect((await api().post('/referrals').set('Authorization', bearer(agent)).send(partner(phone, { proofMethod: 'whatsapp_inbound' }))).status).toBe(400);
      expect(await prisma.phoneProof.count({ where: { staffId: agent.id } })).toBe(0);
    });

    it('a call placed with the setting off stores no number hash, and the number-proof route does not exist', async () => {
      off();
      const phone = newPhone();
      const res = await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({ phone }).expect(200);
      expect((await prisma.callRecord.findUniqueOrThrow({ where: { id: res.body.callRecordId } })).customerPhoneHash).toBeNull();
      await api().post('/number-proof/check').set('Authorization', bearer(agent)).send({ phone }).expect(404);
    });
  });

  describe('job seeker form', () => {
    it('refuses without a proof, without a method, and accepts their Hi: proved, saved, linked, chat follows the record and the agent', async () => {
      on();
      const phone = newPhone();
      const noMethod = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(phone));
      expect(noMethod.status).toBe(400);
      expect(noMethod.body.field).toBe('proofMethod');
      const none = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(phone, { proofMethod: 'whatsapp_inbound' }));
      expect(none.status).toBe(409);
      expect(none.body.code).toBe('NUMBER_NOT_PROVED');
      expect(await prisma.jobSeeker.count({ where: { phone } })).toBe(0);

      const hi = await sentHi(phone);
      // The Hi landed with another agent: it must follow the record and the agent who saves it.
      await prisma.whatsAppConversation.update({ where: { id: hi.conversationId }, data: { assignedStaffId: other.id, assignedAt: new Date(), assignmentReason: 'fair_share' } });
      const created = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(phone, { proofMethod: 'whatsapp_inbound' }));
      expect(created.status).toBe(201);
      expect(created.body.numberProof).toMatchObject({ method: 'whatsapp_inbound', label: 'Number proved: they messaged us on WhatsApp', warning: null });
      expect(created.body.numberProof.linkGoesTo).toBe(`XXXXXX${phone.slice(-4)}`);
      // The answer carries no message id, call id or full number.
      expect(JSON.stringify(created.body.numberProof)).not.toContain(phone.replace('+91', ''));
      expect(JSON.stringify(created.body.numberProof)).not.toContain('wamid');
      const row = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: created.body.id } });
      expect(row.phoneVerified).toBe(true);
      expect(row.registeredByStaffId).toBe(agent.id);
      const proof = await prisma.phoneProof.findFirstOrThrow({ where: { subjectId: row.id } });
      expect(proof).toMatchObject({ method: 'whatsapp_inbound', proofRef: hi.id, subjectType: 'job_seeker' });
      const chat = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: hi.conversationId } });
      expect(chat).toMatchObject({ subjectType: 'job_seeker', subjectId: row.id, assignedStaffId: agent.id });
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { actorId: agent.id, action: 'job_seeker.create', entityCode: row.code } });
      expect(JSON.stringify(audit.after)).toContain('whatsapp_inbound');
      expect(JSON.stringify(audit)).not.toContain(phone.replace('+91', ''));
    });

    it('a Hi is never another agent\'s call, and a call counts only for the agent who made it', async () => {
      on();
      const phone = newPhone();
      await answeredCall(other.id, phone);
      const stolen = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(phone, { proofMethod: 'recorded_call' }));
      expect(stolen.status).toBe(409);
      await answeredCall(agent.id, phone);
      const ok = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(phone, { proofMethod: 'recorded_call' }));
      expect(ok.status).toBe(201);
      expect(ok.body.numberProof).toMatchObject({ method: 'recorded_call', label: 'Number proved: answered our recorded call' });
    });

    it('a separate WhatsApp number: the Hi must come from it; a Hi from the main phone does not count; "my call" counts on the main phone with a plain warning', async () => {
      on();
      const main = newPhone();
      const family = newPhone();
      await sentHi(main);
      const wrong = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(main, { whatsappPhone: family, proofMethod: 'whatsapp_inbound' }));
      expect(wrong.status).toBe(409);
      await sentHi(family);
      const ok = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(main, { whatsappPhone: family, proofMethod: 'whatsapp_inbound' }));
      expect(ok.status).toBe(201);
      expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: ok.body.id } })).whatsappPhone).toBe(family);
      expect(ok.body.numberProof.linkGoesTo).toBe(`XXXXXX${family.slice(-4)}`);
      expect(ok.body.numberProof.warning).toContain(`XXXXXX${family.slice(-4)}`);

      // No WhatsApp at all: a family member's number, proved by the agent's own call on the main phone.
      const main2 = newPhone();
      const family2 = newPhone();
      await answeredCall(agent.id, main2);
      const viaCall = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(main2, { whatsappPhone: family2, proofMethod: 'recorded_call' }));
      expect(viaCall.status).toBe(201);
      expect(viaCall.body.numberProof.method).toBe('recorded_call');
      expect(viaCall.body.numberProof.warning).toContain(`XXXXXX${family2.slice(-4)}`);
    });

    it('a code typed instead is not accepted at an agent form while the gate is on', async () => {
      on();
      const phone = newPhone();
      const res = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(phone, { otpRequestId: 'some-request' }));
      expect(res.status).toBe(400);
      expect(res.body.field).toBe('proofMethod');
    });

    it('with NO_CODE_GATES naming another gate the form still wants its code', async () => {
      process.env.NO_CODE_PROOF = 'on';
      process.env.NO_CODE_GATES = 'agreement';
      const phone = newPhone();
      await sentHi(phone);
      const res = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(phone, { proofMethod: 'whatsapp_inbound' }));
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain('otpRequestId');
      delete process.env.NO_CODE_GATES;
    });
  });

  describe('NUMBER_CHECK=off (owner, 17 Dec 2026): no check at all', () => {
    afterEach(() => { delete process.env.NUMBER_CHECK; });

    it('job seeker, business (with a branch contact) and partner save with just the number: no Hi, no call, no code, no proof row', async () => {
      on();
      process.env.NUMBER_CHECK = 'off';
      const js = newPhone();
      const jsRes = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(js));
      expect(jsRes.status).toBe(201);
      // Exactly what the office form sends with the check off: the "unchecked" marker and the WhatsApp number.
      const js2 = newPhone();
      const webLike = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(js2, { otpRequestId: 'unchecked', whatsappPhone: js2 }));
      expect({ status: webLike.status, message: webLike.body?.message }).toEqual({ status: 201, message: undefined });
      const bz = newPhone();
      const branchPhone = newPhone();
      const bzRes = await api().post('/businesses').set('Authorization', bearer(agent)).send(business(bz, {
        branches: [{ name: 'Second branch', contactPersonName: 'Manager', contactPersonRole: 'manager', contactPersonPhone: branchPhone, locality: 'BTM' }],
      }));
      expect(bzRes.status).toBe(201);
      const rf = newPhone();
      const rfRes = await api().post('/referrals').set('Authorization', bearer(agent)).send(partner(rf));
      expect(rfRes.status).toBe(201);
      expect(await prisma.phoneProof.count({ where: { staffId: agent.id, phoneHash: { in: [js, bz, branchPhone, rf].map(phoneProofHash) } } })).toBe(0);
      // Typed, never checked: not marked as a verified number (review, 17 Dec 2026).
      expect((await prisma.jobSeeker.findFirstOrThrow({ where: { phone: js }, select: { phoneVerified: true } })).phoneVerified).toBe(false);
      expect((await prisma.business.findFirstOrThrow({ where: { phone: bz }, select: { phoneVerified: true } })).phoneVerified).toBe(false);
      expect((await prisma.referral.findFirstOrThrow({ where: { phone: rf }, select: { phoneVerified: true } })).phoneVerified).toBe(false);
    });

    it('a wrong number is still refused', async () => {
      on();
      process.env.NUMBER_CHECK = 'off';
      expect((await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker('12345'))).status).toBe(400);
    });

    it('NUMBER_CHECK=off without NO_CODE_PROOF does nothing: the code is still needed', async () => {
      off();
      process.env.NUMBER_CHECK = 'off';
      expect((await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(newPhone()))).status).toBe(400);
    });
  });

  describe('business form, with branch contacts', () => {
    it('saves on the owner\'s Hi, proves each branch contact on its own, and links every proof to the business', async () => {
      on();
      const owner = newPhone();
      const branchA = newPhone();
      const branchB = newPhone();
      const branch = (name: string, contactPersonPhone: string, extra: Record<string, unknown> = {}) => ({
        name, contactPersonName: 'Branch Contact', contactPersonRole: 'manager', contactPersonPhone, ...extra,
      });
      await sentHi(owner);
      const hiA = await sentHi(branchA);
      // One branch contact has no proof: the whole form is refused, and nothing is saved.
      const refused = await api().post('/businesses').set('Authorization', bearer(agent)).send(business(owner, {
        proofMethod: 'whatsapp_inbound',
        branches: [branch('Branch A', branchA, { proofMethod: 'whatsapp_inbound' }), branch('Branch B', branchB, { proofMethod: 'whatsapp_inbound' })],
      }));
      expect(refused.status).toBe(409);
      expect(await prisma.business.count({ where: { phone: owner } })).toBe(0);
      const missing = await api().post('/businesses').set('Authorization', bearer(agent)).send(business(owner, {
        proofMethod: 'whatsapp_inbound', branches: [branch('Branch A', branchA)],
      }));
      expect(missing.status).toBe(400);
      expect(missing.body.field).toBe('branches[0].proofMethod');

      await answeredCall(agent.id, branchB);
      const ok = await api().post('/businesses').set('Authorization', bearer(agent)).send(business(owner, {
        proofMethod: 'whatsapp_inbound',
        branches: [branch('Branch A', branchA, { proofMethod: 'whatsapp_inbound' }), branch('Branch B', branchB, { proofMethod: 'recorded_call' })],
      }));
      expect(ok.status).toBe(201);
      expect(ok.body.numberProof.method).toBe('whatsapp_inbound');
      expect(ok.body.numberProof.branches.map((b: { method: string }) => b.method)).toEqual(['whatsapp_inbound', 'recorded_call']);
      const proofs = await prisma.phoneProof.findMany({ where: { subjectType: 'business', subjectId: ok.body.id } });
      expect(proofs).toHaveLength(3);
      expect((await prisma.business.findUniqueOrThrow({ where: { id: ok.body.id } })).phoneVerified).toBe(true);
      expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: hiA.conversationId } })).subjectId).toBe(ok.body.id);
    });

    it('the WhatsApp number of the business is where the link goes and what the Hi must come from', async () => {
      on();
      const owner = newPhone();
      const wa = newPhone();
      await sentHi(owner);
      expect((await api().post('/businesses').set('Authorization', bearer(agent)).send(business(owner, { contactWhatsAppPhone: wa, proofMethod: 'whatsapp_inbound' }))).status).toBe(409);
      await sentHi(wa);
      const ok = await api().post('/businesses').set('Authorization', bearer(agent)).send(business(owner, { contactWhatsAppPhone: wa, proofMethod: 'whatsapp_inbound' }));
      expect(ok.status).toBe(201);
      expect(ok.body.numberProof.warning).toContain(`XXXXXX${wa.slice(-4)}`);
    });
  });

  describe('partner form', () => {
    it('refuses without a proof and saves on the Hi from the WhatsApp number', async () => {
      on();
      const phone = newPhone();
      const none = await api().post('/referrals').set('Authorization', bearer(agent)).send(partner(phone, { proofMethod: 'whatsapp_inbound' }));
      expect(none.status).toBe(409);
      expect(none.body.code).toBe('NUMBER_NOT_PROVED');
      await sentHi(phone);
      const ok = await api().post('/referrals').set('Authorization', bearer(agent)).send(partner(phone, { proofMethod: 'whatsapp_inbound' }));
      expect(ok.status).toBe(201);
      expect(ok.body.numberProof.method).toBe('whatsapp_inbound');
      expect(await prisma.phoneProof.count({ where: { subjectType: 'referral', subjectId: ok.body.id } })).toBe(1);
    });
  });

  describe('a call from the dial pad proves the number, and the form opens from it without the number', () => {
    it('stores the number hash at dial time, proves after the answered report, and a form saves from the reference alone', async () => {
      on();
      const phone = newPhone();
      const dial = await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({ phone }).expect(200);
      const record = await prisma.callRecord.findUniqueOrThrow({ where: { id: dial.body.callRecordId } });
      expect(record.customerPhoneHash).toBe(phoneProofHash(phone));
      expect(record.answered).toBe(false);
      // Only dialled: no proof yet.
      const before = await api().post('/number-proof/check').set('Authorization', bearer(agent)).send({ phonePrefillRef: dial.body.prefill, purpose: 'job_seeker' }).expect(201);
      expect(before.body.call.proved).toBe(false);
      // The calling system's report says it was answered (the only writer of these two columns).
      await prisma.callRecord.update({ where: { id: record.id }, data: { answered: true, answeredAt: new Date(), providerStatus: 'completed', agentOutcome: 'other' } });
      const after = await api().post('/number-proof/check').set('Authorization', bearer(agent)).send({ phonePrefillRef: dial.body.prefill, purpose: 'job_seeker' }).expect(201);
      expect(after.body.call).toMatchObject({ proved: true, method: 'recorded_call' });
      expect(JSON.stringify(after.body)).not.toContain(phone.replace('+91', ''));
      // Another agent cannot use the reference.
      await api().post('/number-proof/check').set('Authorization', bearer(other)).send({ phonePrefillRef: dial.body.prefill }).expect(400);

      // The form is saved from the reference: the number is never in the browser.
      const created = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker('', { phone: undefined, phonePrefillRef: dial.body.prefill, proofMethod: 'recorded_call' }));
      expect(created.status).toBe(201);
      expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: created.body.id } })).phone).toBe(phone);
      const proof = await prisma.phoneProof.findFirstOrThrow({ where: { subjectId: created.body.id } });
      expect(proof).toMatchObject({ method: 'recorded_call', proofRef: record.id, staffId: agent.id });
      // A partner form: "this is their WhatsApp number" fills the number on the server.
      const phone2 = newPhone();
      const dial2 = await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({ phone: phone2 }).expect(200);
      await prisma.callRecord.update({ where: { id: dial2.body.callRecordId }, data: { answered: true, answeredAt: new Date(), providerStatus: 'completed', agentOutcome: 'other' } });
      const rp = await api().post('/referrals').set('Authorization', bearer(agent)).send({
        name: 'Prefill Partner', phonePrefillRef: dial2.body.prefill, whatsappSameAsPhone: true, type: 'individual', individualRole: 'shop_staff',
        locality: 'JP Nagar', pincode: '560078', heardFrom: 'other', proofMethod: 'recorded_call',
      });
      expect(rp.status).toBe(201);
      const savedPartner = await prisma.referral.findUniqueOrThrow({ where: { id: rp.body.id } });
      expect(savedPartner.phone).toBe(phone2);
      expect(savedPartner.whatsappPhone).toBe(phone2);
    });

    it('an unusable reference is a clear coded error, not a number guess', async () => {
      on();
      const res = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker('', { phone: undefined, phonePrefillRef: 'x'.repeat(60), proofMethod: 'recorded_call' }));
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('PREFILL_EXPIRED');
    });
  });

  describe('every place a call is placed stores the number hash (only while the setting is on)', () => {
    async function seekerOf(phone: string) {
      on();
      await sentHi(phone);
      const created = await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(phone, { proofMethod: 'whatsapp_inbound' })).expect(201);
      return created.body.id as string;
    }

    it('a call to a record (click to call) stores it, so the answered call can prove that number again', async () => {
      const phone = newPhone();
      const id = await seekerOf(phone);
      const placed = await api().post('/calls').set('Authorization', bearer(agent)).send({ subjectType: 'job_seeker', subjectId: id, purpose: 'consent_explain' });
      expect(placed.status).toBe(201);
      const record = await prisma.callRecord.findUniqueOrThrow({ where: { id: placed.body.callRecordId } });
      expect(record.customerPhoneHash).toBe(phoneProofHash(phone));
      expect(record.customerPhoneHash).not.toContain(phone.replace('+91', ''));
      // The report says it was answered: that call now proves the number for this agent, for 30 minutes.
      await prisma.callRecord.update({ where: { id: record.id }, data: { answered: true, answeredAt: new Date(), providerStatus: 'completed', agentOutcome: 'other' } });
      const check = await api().post('/number-proof/check').set('Authorization', bearer(agent)).send({ phone, purpose: 'job_seeker' }).expect(201);
      expect(check.body.call).toMatchObject({ proved: true, method: 'recorded_call' });
      await api().post('/number-proof/check').set('Authorization', bearer(other)).send({ phone, purpose: 'job_seeker' }).expect(201).expect((res) => expect(res.body.call.proved).toBe(false));
    });

    it('a call to a record placed with the setting off stores nothing', async () => {
      const phone = newPhone();
      const id = await seekerOf(phone);
      off();
      const placed = await api().post('/calls').set('Authorization', bearer(agent)).send({ subjectType: 'job_seeker', subjectId: id, purpose: 'consent_explain' });
      expect(placed.status).toBe(201);
      expect((await prisma.callRecord.findUniqueOrThrow({ where: { id: placed.body.callRecordId } })).customerPhoneHash).toBeNull();
    });
  });

  describe('which number the onboarding link messages go to', () => {
    it('with the setting on they follow the WhatsApp number; payout and other links stay on the main phone; off is always the main phone', async () => {
      const main = newPhone();
      const wa = newPhone();
      const row = await prisma.jobSeeker.create({
        data: { code: `JS-AF-${stamp}`, name: 'Link Target', phone: main, whatsappPhone: wa, minSalary: 1, maxSalary: 2, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '18:00' } as never,
      });
      const messaging = app.get(MessagingService);
      off();
      for (const template of ['consent_link', 'js_steps_left_pay', 'payout_details_link']) {
        expect(await messaging.defaultPhoneFor(template, 'job_seeker', row.id)).toBe(main);
      }
      on();
      for (const template of ['consent_link', 'agreement_link', 'js_steps_left_pay', 'registration_stopped', 'vacancy_confirm_link']) {
        expect(await messaging.defaultPhoneFor(template, 'job_seeker', row.id)).toBe(wa);
      }
      for (const template of ['payout_details_link', 'payment_only_link', 'interview_offer', 'welcome']) {
        expect(await messaging.defaultPhoneFor(template, 'job_seeker', row.id)).toBe(main);
      }
      await prisma.jobSeeker.delete({ where: { id: row.id } });
    });
  });

  it('an unrelated answered call 31 minutes ago is too old to prove', async () => {
    on();
    const phone = newPhone();
    const code = `AF-OLD-${stamp}`;
    await prisma.callRecord.create({
      data: { code, provider: 'mock', providerCallId: code, direction: 'outbound', staffId: agent.id, providerStatus: 'completed', answered: true, answeredAt: new Date(Date.now() - 31 * MIN), customerPhoneHash: phoneProofHash(phone) },
    });
    expect((await api().post('/job-seekers').set('Authorization', bearer(agent)).send(seeker(phone, { proofMethod: 'recorded_call' }))).status).toBe(409);
  });
});
