import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'crypto';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WHATSAPP_PROVIDER, WhatsAppMessageResult } from '../../common/whatsapp/whatsapp.interface';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { SMS_PROVIDER, SmsProvider, SmsSendResult } from '../message/sms.provider';
import { MessagingService } from '../message/messaging.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { AttendanceService } from '../attendance/attendance.service';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';
import { ConsentLinkService } from '../consent/consent-link.service';
import { RetentionService } from '../retention/retention.service';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';
import { WHATSAPP_LINKS_PER_DAY, WhatsAppInboxService } from './whatsapp-inbox.service';
import { WhatsAppEventsService, MAX_SEND_TRIES } from './whatsapp-events.service';
import { resolveRegistrationPrefill } from './lead-call.service';
import { loadLeadAgents, pickLeadAgent } from './lead-assignment';
import { PricingService } from '../pricing/pricing.service';
import { CallService } from '../call/call.service';
import { liveKeyOf, phoneHash } from '../call/contact-block';

const APP_SECRET = 'whatsapp_app_secret_for_review_tests_32';
/** Wednesday 24 March 2027, 11:00 IST: a date no other suite opens attendance days on. */
const DAY_11 = new Date('2027-03-24T05:30:00.000Z');
const MIN = 60_000;

class FrozenClock {
  at = DAY_11;
  now(): Date {
    return this.at;
  }
}

class SwitchableWhatsApp extends MockWhatsAppProvider {
  fail = false;
  async sendTemplateMessage(phone: string, templateName: string, params: Record<string, string>): Promise<WhatsAppMessageResult> {
    if (this.fail) return { messageId: '', status: 'failed', phone, templateName, error: 'down', timestamp: new Date() };
    return super.sendTemplateMessage(phone, templateName, params);
  }
}

class SwitchableSms implements SmsProvider {
  fail = false;
  sent: string[] = [];
  async sendTemplate(phone: string, template: string): Promise<SmsSendResult> {
    if (this.fail) return { messageId: '', status: 'failed', error: 'down' };
    this.sent.push(`${phone}:${template}`);
    return { messageId: `sms_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, status: 'sent' };
  }
}

describe('WhatsApp review fixes (21 Nov): heard-from, linking, failed links, calls by id, lead follow-up, retries, retention, blocks', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let inbox: WhatsAppInboxService;
  let events: WhatsAppEventsService;
  let messaging: MessagingService;
  const clock = new FrozenClock();
  const wa = new SwitchableWhatsApp();
  const sms = new SwitchableSms();
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const referralIds: string[] = [];
  const businessIds: string[] = [];
  const phones: string[] = [];
  let n = 0;
  const newPhone = () => {
    const p = `+9177${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
    phones.push(p);
    return p;
  };
  type S = { id: string; role: string; code: string };
  let ceo: S;
  let manager: S;
  let tl: S;
  let tl2: S;
  let agentA: S;
  let agentB: S;
  let agentC: S;

  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const api = () => request(app.getHttpServer());

  async function makeStaff(role: string, boss?: S, callPhone?: string): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `WR-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`,
        name: `Review ${role} ${i}`,
        email: `wr-${role}-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Review-Password-1', 4),
        role,
        status: 'active',
        teamLeadId: boss && role === 'call_agent' ? boss.id : null,
        reportsToId: boss?.id ?? null,
        callRoutingPhone: callPhone ? encryptCallRoutingPhone(callPhone) : null,
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }

  async function makeSeeker(extra: { phone?: string; registeredByStaffId?: string | null; status?: string; paymentReceivedAt?: Date | null; heardFrom?: string } = {}) {
    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-R${stamp.slice(-5)}${seekerIds.length}`,
        name: `Review Person ${seekerIds.length}`,
        phone: extra.phone ?? newPhone(),
        minSalary: 1500000,
        maxSalary: 1800000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '21:00',
        status: extra.status ?? 'lead',
        paymentReceivedAt: extra.paymentReceivedAt ?? null,
        registeredByStaffId: extra.registeredByStaffId ?? null,
        heardFrom: extra.heardFrom ?? null,
        trades: { create: { trade: 'Cook', isPrimary: true } },
      },
    });
    seekerIds.push(s.id);
    return s;
  }

  async function makePartner(extra: { registeredByStaffId?: string } = {}) {
    const r = await prisma.referral.create({ data: { code: `RF-R${stamp.slice(-5)}${referralIds.length}`, name: 'Suresh Babu', phone: newPhone(), registeredByStaffId: extra.registeredByStaffId ?? null } });
    referralIds.push(r.id);
    return r;
  }

  /** A live block as Builder B's call outcome writes it (src/modules/call/call.service.ts blockContact). */
  async function blockPerson(subjectType: string, subjectId: string, kind: 'do_not_call' | 'wrong_number', phone: string) {
    await prisma.contactBlock.create({
      data: { subjectType, subjectId, kind, phoneHash: phoneHash(phone), byStaffId: agentA.id, liveKey: liveKeyOf({ subjectType, subjectId }, kind) },
    });
  }

  async function onShift(staff: S) {
    await app.get(AttendanceService).login(staff.id, {});
    await app.get(AttendanceService).setStatus(staff.id, 'available');
  }

  function deliver(raw: string) {
    const sig = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    return api().post('/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(raw);
  }

  function inbound(phone: string, text: string, name = 'Sender') {
    const from = phone.replace('+', '');
    return JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ field: 'messages', value: {
        contacts: [{ profile: { name }, wa_id: from }],
        messages: [{ from, id: `wamid.R.${stamp}.${Math.random().toString(36).slice(2)}`, timestamp: String(Math.floor(clock.now().getTime() / 1000)), type: 'text', text: { body: text } }],
      } }] }],
    });
  }

  beforeAll(async () => {
    process.env.WHATSAPP_APP_SECRET = APP_SECRET;
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WHATSAPP_PROVIDER).useValue(wa)
      .overrideProvider(SMS_PROVIDER).useValue(sms)
      .overrideProvider(WhatsAppInboxClock).useValue(clock)
      .overrideProvider(AttendanceClock).useValue(clock)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    inbox = app.get(WhatsAppInboxService);
    events = app.get(WhatsAppEventsService);
    messaging = app.get(MessagingService);
    ceo = await makeStaff('ceo');
    manager = await makeStaff('manager', ceo);
    tl = await makeStaff('team_lead', manager);
    tl2 = await makeStaff('team_lead', manager);
    agentA = await makeStaff('call_agent', tl, newPhone());
    agentB = await makeStaff('call_agent', tl, newPhone());
    agentC = await makeStaff('call_agent', tl2, newPhone());
  }, 120000);

  afterAll(async () => {
    const convs = await prisma.whatsAppConversation.findMany({ where: { OR: [{ phone: { in: phones } }, { phone: { startsWith: 'anon:' }, subjectId: { in: seekerIds } }] }, select: { id: true } });
    const convIds = convs.map((c) => c.id);
    const leadIds = (await prisma.referralLead.findMany({ where: { referralId: { in: referralIds } }, select: { id: true } })).map((l) => l.id);
    await prisma.notification.deleteMany({ where: { OR: [{ recipientStaffId: { in: staffIds } }, { subjectId: { in: [...convIds, ...leadIds] } }] } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.referralLead.deleteMany({ where: { referralId: { in: referralIds } } });
    await prisma.contactBlock.deleteMany({ where: { subjectId: { in: [...seekerIds, ...referralIds, ...businessIds] } } });
    await prisma.callRecord.deleteMany({ where: { OR: [{ staffId: { in: staffIds } }, { subjectId: { in: seekerIds } }] } });
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: [...seekerIds, ...referralIds, ...businessIds, ...convIds] } } });
    await prisma.contactAttempt.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.publicLink.deleteMany({ where: { subjectId: { in: [...seekerIds, ...referralIds, ...businessIds] } } });
    await prisma.payoutAccount.deleteMany({ where: { ownerId: { in: referralIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.referral.deleteMany({ where: { id: { in: referralIds } } });
    await prisma.attendanceSegment.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.consent.deleteMany({ where: { subjectId: { in: [...seekerIds, ...referralIds] } } });
    await prisma.identityVerification.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.referralIdentityVerification.deleteMany({ where: { referralId: { in: referralIds } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('B1: a job seeker with heard-from "whatsapp" is accepted by the database (and by the validator)', async () => {
    const s = await makeSeeker({ heardFrom: 'whatsapp' });
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: s.id } })).heardFrom).toBe('whatsapp');
    await expect(makeSeeker({ heardFrom: 'carrier_pigeon' })).rejects.toThrow();
    const { HEARD_FROM_VALUES } = await import('../job-seeker/job-seeker.validator');
    expect(HEARD_FROM_VALUES).toContain('whatsapp');
  });

  it('S3: linking a conversation to a record with another number needs a Team Lead (with a reason, own team only)', async () => {
    await onShift(agentA);
    const phone = newPhone();
    await deliver(inbound(phone, 'Hello, I am already registered')).expect(200);
    const conv = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone } });
    await prisma.whatsAppConversation.update({ where: { id: conv.id }, data: { assignedStaffId: agentA.id } });
    const other = await makeSeeker({ registeredByStaffId: agentC.id });
    const mine = await makeSeeker({ registeredByStaffId: agentA.id });

    const refused = await api().post(`/whatsapp/conversations/${conv.id}/link`).set('Authorization', bearer(agentA)).send({ code: mine.code });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('NUMBER_DOES_NOT_MATCH');
    await api().post(`/whatsapp/conversations/${conv.id}/link`).set('Authorization', bearer(tl)).send({ code: mine.code }).expect(400);
    // Another team's record: the Team Lead cannot see it.
    await api().post(`/whatsapp/conversations/${conv.id}/link`).set('Authorization', bearer(tl)).send({ code: other.code, reason: 'Same person, new number' }).expect(404);
    await api().post(`/whatsapp/conversations/${conv.id}/link`).set('Authorization', bearer(tl)).send({ code: mine.code, reason: 'Same person, new number' }).expect(200);
    expect(await prisma.auditLog.count({ where: { actorId: tl.id, action: 'whatsapp.conversation_linked' } })).toBe(1);

    // A record with this very number links by itself, for the agent too.
    const phone2 = newPhone();
    await deliver(inbound(phone2, 'hi')).expect(200);
    const conv2 = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone: phone2 } });
    await prisma.whatsAppConversation.update({ where: { id: conv2.id }, data: { assignedStaffId: agentA.id } });
    const same = await makeSeeker({ phone: phone2 });
    await api().post(`/whatsapp/conversations/${conv2.id}/link`).set('Authorization', bearer(agentA)).send({ code: same.code }).expect(200);
  });

  it('S3/S9: the block is checked on the conversation\'s number too, not only on the linked record', async () => {
    const phone = newPhone();
    const blocked = await makeSeeker({ phone });
    await blockPerson('job_seeker', blocked.id, 'do_not_call', phone);
    await deliver(inbound(phone, 'Who is this?')).expect(200);
    const conv = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone } });
    // Pretend it was linked to someone else: templates still refused because of the number.
    const elsewhere = await makeSeeker();
    await prisma.whatsAppConversation.update({ where: { id: conv.id }, data: { subjectType: 'job_seeker', subjectId: elsewhere.id, assignedStaffId: agentA.id } });
    clock.at = new Date(DAY_11.getTime() + 25 * 60 * MIN);
    const res = await api().post(`/whatsapp/conversations/${conv.id}/template`).set('Authorization', bearer(agentA)).send({ template: 'whatsapp_follow_up' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DO_NOT_CONTACT');
    clock.at = DAY_11;
    // A linked conversation is called through the record; unlinked, the number itself is refused (do not call).
    const viaRecord = await api().post(`/whatsapp/conversations/${conv.id}/call`).set('Authorization', bearer(agentA));
    expect(viaRecord.status).toBe(409);
    expect(viaRecord.body.code).toBe('USE_RECORD_CALL');
    await prisma.whatsAppConversation.update({ where: { id: conv.id }, data: { subjectType: null, subjectId: null } });
    const call = await api().post(`/whatsapp/conversations/${conv.id}/call`).set('Authorization', bearer(agentA));
    expect(call.status).toBe(403);
    expect(call.body.code).toBe('DO_NOT_CALL');
  });

  it('S9: messages follow the ContactBlock rows: a lift ends a block, a wrong number on an old phone no longer counts, a do-not-call still gets its payment receipt', async () => {
    const s = await makeSeeker();
    await blockPerson('job_seeker', s.id, 'do_not_call', s.phone);
    expect(await messaging.messagingBlocked('job_seeker', s.id)).toBe(true);
    expect(await messaging.messagingBlocked('job_seeker', s.id, 'payment_receipt')).toBe(false);
    expect(await messaging.messagingBlocked('job_seeker', s.id, 'consent_link')).toBe(true);
    const receipt = await messaging.send({ channel: 'sms', template: 'payment_receipt', subjectType: 'job_seeker', subjectId: s.id, variables: { link: 'x' } });
    expect(receipt.status).toBe('sent');
    const nudge = await messaging.send({ channel: 'sms', template: 'consent_link', subjectType: 'job_seeker', subjectId: s.id, variables: { link: 'x' } });
    expect(nudge.status).toBe('blocked');
    // Lifted by a Manager through Builder B's lift (with a reason): messages go again.
    await app.get(CallService).liftContactBlock({ id: manager.id, role: 'manager' }, 'job_seeker', s.id, 'do_not_call', 'Called back and asked to hear from us');
    expect(await messaging.messagingBlocked('job_seeker', s.id)).toBe(false);

    // A wrong number blocks everything, even a receipt, until the record's number changes.
    const w = await makeSeeker();
    await blockPerson('job_seeker', w.id, 'wrong_number', w.phone);
    expect(await messaging.messagingBlocked('job_seeker', w.id, 'payment_receipt')).toBe(true);
    await prisma.jobSeeker.update({ where: { id: w.id }, data: { phone: newPhone() } });
    expect(await messaging.messagingBlocked('job_seeker', w.id)).toBe(false);
  });

  it('owner, 19–20 Dec 2026: a logged-in agent counts for WhatsApp items until his shift ends (early is fine; after the end he gets nothing new)', async () => {
    await prisma.staff.update({ where: { id: agentB.id }, data: { shiftStart: '15:00', shiftEnd: '21:00' } });
    try {
      await onShift(agentB);
      const policy = await app.get(PricingService).current();
      const at11 = (await loadLeadAgents(prisma, clock.now(), policy)).find((a) => a.id === agentB.id);
      expect(at11?.onShift).toBe(true); // 11:00 IST: logged in early for a 15:00 shift (17 Dec: early login gets work)
      const at1530 = (await loadLeadAgents(prisma, new Date(DAY_11.getTime() + 270 * MIN), policy)).find((a) => a.id === agentB.id);
      expect(at1530?.onShift).toBe(true);
      // After his shift (he forgot to log out): no new chats.
      const at2130 = (await loadLeadAgents(prisma, new Date(DAY_11.getTime() + 630 * MIN), policy)).find((a) => a.id === agentB.id);
      expect(at2130?.onShift).toBe(false);
      // agentA has no own shift: the company shift (09:30–18:30 by default) counts.
      expect((await loadLeadAgents(prisma, clock.now(), policy)).find((a) => a.id === agentA.id)?.onShift).toBe(true);
      // Owner, 18 Dec 2026: an owner account is never in the list that chats and leads go to.
      await prisma.staff.update({ where: { id: agentB.id }, data: { isOwnerAccount: true } });
      const listed = await loadLeadAgents(prisma, clock.now(), policy);
      expect(listed.find((a) => a.id === agentB.id)?.ownerAccount).toBe(true);
      expect(pickLeadAgent(listed.filter((a) => a.id === agentB.id || a.id === agentA.id), [agentB.id])?.staffId).toBe(agentA.id);
    } finally {
      await prisma.staff.update({ where: { id: agentB.id }, data: { isOwnerAccount: false } });
      await prisma.staff.update({ where: { id: agentB.id }, data: { shiftStart: null, shiftEnd: null } });
      await prisma.attendanceDay.updateMany({ where: { staffId: agentB.id }, data: { logoutAt: clock.now() } });
    }
  });

  it('S1: a new WhatsApp contact is called by conversation id and registered with a prefill reference (never the number)', async () => {
    const phone = newPhone();
    await deliver(inbound(phone, 'I need a job', 'Manju')).expect(200);
    const conv = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone } });
    await prisma.whatsAppConversation.update({ where: { id: conv.id }, data: { assignedStaffId: agentA.id } });
    // Another agent cannot call it (he cannot even see it).
    await api().post(`/whatsapp/conversations/${conv.id}/call`).set('Authorization', bearer(agentB)).expect(404);
    const placed = await api().post(`/whatsapp/conversations/${conv.id}/call`).set('Authorization', bearer(agentA)).expect(200);
    const record = await prisma.callRecord.findUniqueOrThrow({ where: { id: placed.body.callRecordId } });
    expect(record).toMatchObject({ staffId: agentA.id, subjectType: null, relatedType: 'whatsapp_conversation', relatedId: conv.id, direction: 'outbound' });
    expect(JSON.stringify(placed.body)).not.toContain(phone.slice(3));

    // WhatsApp registration prefill: another agent's conversation is 404
    await api().post(`/whatsapp/conversations/${conv.id}/registration-prefill`).set('Authorization', bearer(agentB)).expect(404);
    const prefill = await api().post(`/whatsapp/conversations/${conv.id}/registration-prefill`).set('Authorization', bearer(agentA)).expect(200);
    expect(prefill.body).toMatchObject({ name: 'Manju', heardFrom: 'whatsapp', maskedPhone: ((p: string) => { const d = p.replace(/\D/g, '').slice(-10); return `${d.slice(0, 5)} ${d.slice(5)}`; })(phone) }); // whole number for staff (owner, 17 Dec 2026)
    expect(JSON.stringify(prefill.body)).not.toContain(phone.slice(3));
    expect(resolveRegistrationPrefill(prefill.body.prefillRef, agentA.id, clock.now())).toBe(phone);
    expect(resolveRegistrationPrefill(prefill.body.prefillRef, agentB.id, clock.now())).toBeNull();
    expect(resolveRegistrationPrefill(prefill.body.prefillRef, agentA.id, new Date(clock.now().getTime() + 31 * MIN))).toBeNull();
  });

  it('S1/S8: a partner lead is called by id; until then it waits, stays with its own agent off shift (moves only when he has left), and rings the Team Lead then the Manager', async () => {
    const partner = await makePartner({ registeredByStaffId: agentC.id });
    const lead = await prisma.referralLead.create({
      data: { referralId: partner.id, name: 'Kiran Raj', phone: newPhone(), lookingFor: 'job', source: 'link', status: 'open', assignedStaffId: agentC.id, assignedAt: clock.now(), createdAt: clock.now() },
    });
    // 9 Dec 2026: agentC is the partner's own agent and keeps the lead off shift (it shows when he signs in).
    await inbox.sweep(clock.now());
    expect((await prisma.referralLead.findUniqueOrThrow({ where: { id: lead.id } })).assignedStaffId).toBe(agentC.id);
    // When the owner has left the company (deactivated), the sweep moves it to an agent who is on shift.
    await prisma.staff.update({ where: { id: agentC.id }, data: { status: 'inactive' } });
    await inbox.sweep(clock.now());
    await prisma.staff.update({ where: { id: agentC.id }, data: { status: 'active' } });
    const moved = await prisma.referralLead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(moved.assignedStaffId).not.toBe(agentC.id);
    expect([agentA.id]).toContain(moved.assignedStaffId);
    for (let i = 0; i < 2; i += 1) {
      clock.at = new Date(clock.at.getTime() + 10 * MIN);
      await inbox.sweep(clock.now());
    }
    expect(await prisma.notification.count({ where: { recipientStaffId: tl.id, kind: 'referral_lead_waiting', subjectId: lead.id, clearedAt: null } })).toBe(1);
    for (let i = 0; i < 11; i += 1) {
      clock.at = new Date(clock.at.getTime() + 10 * MIN);
      await inbox.sweep(clock.now());
    }
    expect(await prisma.notification.count({ where: { recipientStaffId: manager.id, kind: 'referral_lead_waiting', subjectId: lead.id, clearedAt: null } })).toBe(1);
    clock.at = DAY_11;

    // Partner lead call: only the agent who has the lead (404 for another)
    await api().post(`/referral-leads/${lead.id}/call`).set('Authorization', bearer(agentB)).expect(404);
    // Partner lead registration prefill: only the agent who has the lead (404 for another)
    await api().post(`/referral-leads/${lead.id}/registration-prefill`).set('Authorization', bearer(agentB)).expect(404);
    const placed = await api().post(`/referral-leads/${lead.id}/call`).set('Authorization', bearer(agentA)).expect(200);
    expect((await prisma.callRecord.findUniqueOrThrow({ where: { id: placed.body.callRecordId } })).relatedType).toBe('referral_lead');
    expect((await prisma.referralLead.findUniqueOrThrow({ where: { id: lead.id } })).firstCalledAt).not.toBeNull();
    expect(await prisma.notification.count({ where: { subjectId: lead.id, clearedAt: null } })).toBe(0);
    const prefill = await api().post(`/referral-leads/${lead.id}/registration-prefill`).set('Authorization', bearer(agentA)).expect(200);
    expect(prefill.body).toMatchObject({ name: 'Kiran Raj', heardFrom: 'referral_partner', referredBy: { code: partner.code } });
    expect(JSON.stringify(prefill.body)).not.toContain(lead.phone.slice(3));
  });

  it('S4: WhatsApp fails a link later: the same link goes by SMS (its backup, rev 211) and the agent who sent it gets a bell; the link keeps working', async () => {
    const s = await makeSeeker({ registeredByStaffId: agentA.id });
    await app.get(ConsentLinkService).createLink(s.id, { sms: false });
    const before = await prisma.publicLink.count({ where: { subjectId: s.id, revokedAt: null } });
    await api().post(`/whatsapp/send-link/registration/${s.id}`).set('Authorization', bearer(agentA)).expect(200);
    const waLog = await prisma.messageLog.findFirstOrThrow({ where: { subjectId: s.id, template: 'consent_link', channel: 'whatsapp', status: 'sent' } });
    expect(waLog).toMatchObject({ relatedType: 'sent_by_staff', relatedId: agentA.id });
    expect(await prisma.publicLink.count({ where: { subjectId: s.id, revokedAt: null } })).toBe(before + 1);
    const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: waLog.providerMessageId, status: 'failed', timestamp: '1' }] } }] }] });
    await deliver(raw).expect(200);
    await deliver(raw).expect(200);
    const smsLogs = await prisma.messageLog.findMany({ where: { subjectId: s.id, template: 'consent_link', channel: 'sms', status: 'sent', createdAt: { gt: waLog.createdAt } } });
    expect(smsLogs).toHaveLength(1);
    const bell = await prisma.notification.findFirst({ where: { recipientStaffId: agentA.id, kind: 'whatsapp_link_failed' } });
    expect(bell?.title).toContain('went by SMS');
    // Rev 211: the backup SMS carries the same link (no second link is made).
    expect(await prisma.publicLink.count({ where: { subjectId: s.id, revokedAt: null } })).toBe(before + 1);
    expect((await prisma.messageLog.findUniqueOrThrow({ where: { id: waLog.id } })).smsBackup).toBe('sent');
    // Neither the WhatsApp link nor its SMS fallback is the message leg of a no-pickup hit.
    expect(await prisma.contactAttempt.count({ where: { jobSeekerId: s.id } })).toBe(0);
  });

  it('S4: a failed status for a message whose record is gone never makes the webhook fail', async () => {
    const ghost = await prisma.messageLog.create({ data: { channel: 'whatsapp', template: 'consent_link', subjectType: 'job_seeker', subjectId: '00000000-0000-4000-8000-000000000000', status: 'sent', providerMessageId: `wamid.ghost.${stamp}` } });
    const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: ghost.providerMessageId, status: 'failed', timestamp: '1' }] } }] }] });
    await deliver(raw).expect(200);
    await prisma.messageLog.delete({ where: { id: ghost.id } });
  });

  it('Send on WhatsApp: at most 12 links a day for one person (owner, 18 Dec 2026: was 3)', async () => {
    const s = await makeSeeker({ registeredByStaffId: agentA.id });
    // The day is counted from the rows' own times (written now): count with the real clock.
    clock.at = new Date();
    try {
      for (let i = 0; i < WHATSAPP_LINKS_PER_DAY; i += 1) await api().post(`/whatsapp/send-link/registration/${s.id}`).set('Authorization', bearer(agentA)).expect(200);
      expect(WHATSAPP_LINKS_PER_DAY).toBe(12);
      const fourth = await api().post(`/whatsapp/send-link/registration/${s.id}`).set('Authorization', bearer(agentA));
      expect(fourth.status).toBe(429);
      expect(fourth.body.code).toBe('WHATSAPP_LINK_LIMIT');
    } finally {
      clock.at = DAY_11;
    }
  });

  it('S2: after a Team Lead links a record with another number, its link goes to the record\'s own number, not the WhatsApp sender', async () => {
    const phone = newPhone();
    await deliver(inbound(phone, 'This is my new number')).expect(200);
    const conv = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone } });
    await prisma.whatsAppConversation.update({ where: { id: conv.id }, data: { assignedStaffId: agentA.id } });
    const record = await makeSeeker({ registeredByStaffId: agentA.id });
    await api().post(`/whatsapp/conversations/${conv.id}/link`).set('Authorization', bearer(tl)).send({ code: record.code, reason: 'Says it is him' }).expect(200);
    const before = wa.sentMessages.length;
    await api().post(`/whatsapp/conversations/${conv.id}/send-link`).set('Authorization', bearer(agentA)).send({ kind: 'registration' }).expect(200);
    expect(wa.sentMessages.slice(before).map((m) => m.phone)).toEqual([record.phone]);
    // A record with the sender's own number gets it on that number.
    const phone2 = newPhone();
    await deliver(inbound(phone2, 'hi')).expect(200);
    const conv2 = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone: phone2 } });
    const own = await makeSeeker({ registeredByStaffId: agentA.id });
    await prisma.jobSeeker.update({ where: { id: own.id }, data: { whatsappPhone: phone2 } });
    await prisma.whatsAppConversation.update({ where: { id: conv2.id }, data: { assignedStaffId: agentA.id, subjectType: 'job_seeker', subjectId: own.id } });
    const before2 = wa.sentMessages.length;
    await api().post(`/whatsapp/conversations/${conv2.id}/send-link`).set('Authorization', bearer(agentA)).send({ kind: 'registration' }).expect(200);
    expect(wa.sentMessages.slice(before2).map((m) => m.phone)).toEqual([phone2]);
  });

  it('S1: a number that belongs to a record is not called from the lead list: the screen uses the record\'s Call', async () => {
    const existing = await makeSeeker();
    const partner = await makePartner();
    const lead = await prisma.referralLead.create({
      data: { referralId: partner.id, name: 'Known Person', phone: existing.phone, lookingFor: 'job', source: 'link', status: 'open', assignedStaffId: agentA.id, assignedAt: clock.now() },
    });
    const res = await api().post(`/referral-leads/${lead.id}/call`).set('Authorization', bearer(agentA));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'USE_RECORD_CALL', subjectType: 'job_seeker', subjectId: existing.id });
    expect(await prisma.callRecord.count({ where: { relatedId: lead.id } })).toBe(0);
  });

  describe('S2 and the event messages', () => {
    it('payment stuck: one WhatsApp after 4 hours at the payment step (owner, 10 Dec 2026: the 4-hour follow-up)', async () => {
      clock.at = new Date('2027-03-25T08:30:00.000Z');
      const s = await makeSeeker();
      const lead = await prisma.jobSeeker.update({ where: { id: s.id }, data: { photoStoragePath: 'x/selfie.jpg', guaranteeFloorPaise: 1500000 } });
      for (const purpose of ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'job_updates']) {
        await prisma.consent.create({ data: { subjectType: 'job_seeker', subjectId: lead.id, purpose, granted: true, grantedAt: new Date('2027-03-25T04:00:00Z'), noticeVersion: '1.2', language: 'en', method: 'sms_link' } });
      }
      await prisma.identityVerification.create({ data: { jobSeekerId: lead.id, method: 'aadhaar_qr', vendor: 'in_house', status: 'verified' } });
      await app.get(ConsentLinkService).createLink(lead.id, { sms: false });
      await prisma.publicLink.updateMany({ where: { subjectId: lead.id }, data: { createdAt: new Date('2027-03-25T04:00:00Z') } });
      await prisma.consent.updateMany({ where: { subjectId: lead.id }, data: { updatedAt: new Date('2027-03-25T04:00:00Z') } });
      await prisma.identityVerification.updateMany({ where: { jobSeekerId: lead.id }, data: { updatedAt: new Date('2027-03-25T04:00:00Z') } });
      const result = await events.sweep(clock.now());
      expect(result.payment).toBeGreaterThanOrEqual(1);
      expect(await prisma.messageLog.findFirst({ where: { subjectId: lead.id, template: 'payment_stuck' } })).toMatchObject({ channel: 'whatsapp', status: 'sent', relatedId: 'payment' });
    });

    it('partner and business done: one message each', async () => {
      clock.at = new Date('2027-03-25T06:30:00.000Z');
      const partner = await makePartner();
      await prisma.referral.update({ where: { id: partner.id }, data: { photoStoragePath: 'p/selfie.jpg' } });
      await prisma.consent.create({ data: { subjectType: 'referral', subjectId: partner.id, purpose: 'agreement_terms', granted: true, grantedAt: clock.now(), noticeVersion: '1.0', language: 'en', method: 'sms_link' } });
      await prisma.referralIdentityVerification.create({ data: { referralId: partner.id, method: 'aadhaar_qr', vendor: 'in_house', status: 'verified', nameMatches: true, isAdult: true } });
      await prisma.payoutAccount.create({
        data: { code: `PA-R${stamp.slice(-6)}`, ownerType: 'referral', ownerId: partner.id, ownerNameAtEntry: 'Suresh Babu', method: 'upi', maskedValue: 'su***@upi', valueHash: `h-${stamp}`, status: 'verified', activeFrom: clock.now() },
      });
      await prisma.payoutAccount.updateMany({ where: { ownerId: partner.id }, data: { updatedAt: clock.now() } });
      const b = await prisma.business.create({
        data: { code: `BZ-R${stamp.slice(-6)}`, name: 'Lakshmi Bakery', ownerName: 'Lakshmi', phone: newPhone(), verificationStatus: 'verified', verifiedAt: new Date(clock.now().getTime() - 60 * MIN) },
      });
      businessIds.push(b.id);
      await events.sweep(clock.now());
      await events.sweep(clock.now());
      expect(await prisma.messageLog.count({ where: { subjectId: partner.id, template: 'partner_registration_done', status: 'sent' } })).toBe(1);
      expect(await prisma.messageLog.count({ where: { subjectId: b.id, template: 'business_registration_done', status: 'sent' } })).toBe(1);
    });

    it('both channels failing: at most 3 tries with a growing gap, then it stops', async () => {
      // Rev 211: a job seeker's "registration done" is retired; a verified business's is the event message here.
      const b = await prisma.business.create({
        data: { code: `BZ-RT${stamp.slice(-6)}`, name: 'Retry Bakery', ownerName: 'Lakshmi', phone: newPhone(), verificationStatus: 'verified', verifiedAt: new Date('2027-03-25T05:00:00Z') },
      });
      businessIds.push(b.id);
      const s = { id: b.id };
      wa.fail = true;
      sms.fail = true;
      try {
        clock.at = new Date('2027-03-25T06:30:00.000Z');
        const failedTries = () => prisma.messageLog.count({ where: { subjectId: s.id, template: 'business_registration_done', channel: 'whatsapp', status: 'failed' } });
        // Each try's time is when its row was written: set it relative to the test clock.
        const triedAgo = (minutes: number) => prisma.messageLog.updateMany({ where: { subjectId: s.id }, data: { createdAt: new Date(clock.now().getTime() - minutes * MIN) } });
        await events.sweep(clock.now());
        expect(await failedTries()).toBe(1);
        await triedAgo(2);
        await events.sweep(clock.now());
        expect(await failedTries()).toBe(1);
        await triedAgo(11);
        await events.sweep(clock.now());
        expect(await failedTries()).toBe(2);
        await triedAgo(30);
        await events.sweep(clock.now());
        expect(await failedTries()).toBe(2);
        await triedAgo(61);
        await events.sweep(clock.now());
        expect(await failedTries()).toBe(MAX_SEND_TRIES);
        await triedAgo(24 * 60);
        await events.sweep(clock.now());
        expect(await failedTries()).toBe(MAX_SEND_TRIES);
        expect(await prisma.messageLog.count({ where: { subjectId: s.id, template: 'business_registration_done', channel: 'sms', status: 'failed' } })).toBe(MAX_SEND_TRIES);
      } finally {
        wa.fail = false;
        sms.fail = false;
      }
    });

    it('an event message WhatsApp fails later goes once by SMS (never a contact attempt, never again on WhatsApp)', async () => {
      clock.at = new Date('2027-03-25T06:30:00.000Z');
      const b = await prisma.business.create({
        data: { code: `BZ-FL${stamp.slice(-6)}`, name: 'Fallback Bakery', ownerName: 'Lakshmi', phone: newPhone(), verificationStatus: 'verified', verifiedAt: new Date('2027-03-25T05:00:00Z') },
      });
      businessIds.push(b.id);
      const s = { id: b.id };
      await events.sweep(clock.now());
      const waLog = await prisma.messageLog.findFirstOrThrow({ where: { subjectId: s.id, template: 'business_registration_done', channel: 'whatsapp', status: 'sent' } });
      const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: waLog.providerMessageId, status: 'failed', timestamp: '1' }] } }] }] });
      await deliver(raw).expect(200);
      await deliver(raw).expect(200);
      expect(await prisma.messageLog.count({ where: { subjectId: s.id, template: 'business_registration_done', channel: 'sms', status: 'sent' } })).toBe(1);
      const waBefore = await prisma.messageLog.count({ where: { subjectId: s.id, template: 'business_registration_done', channel: 'whatsapp' } });
      await events.sweep(clock.now());
      expect(await prisma.messageLog.count({ where: { subjectId: s.id, template: 'business_registration_done', channel: 'whatsapp' } })).toBe(waBefore);
      // A business message is never a job seeker's contact attempt (it has none).
    });

    it('stopped part-way: never more than 3 nudges, a day apart', async () => {
      const s = await makeSeeker();
      const nudges = () => prisma.messageLog.count({ where: { subjectId: s.id, template: { in: ['registration_stopped', 'payment_stuck'] }, status: 'sent' } });
      // Three earlier nudges (other steps), the last one two days ago.
      for (const [i, step] of ['consent', 'selfie', 'id_check'].entries()) {
        await prisma.messageLog.create({ data: { channel: 'whatsapp', template: 'registration_stopped', subjectType: 'job_seeker', subjectId: s.id, relatedType: 'registration_step', relatedId: `${step}-old-${i}`, status: 'sent', createdAt: new Date(Date.now() - (5 - i) * 24 * 60 * MIN) } });
      }
      clock.at = new Date('2027-03-26T06:30:00.000Z');
      await app.get(ConsentLinkService).createLink(s.id, { sms: false });
      await prisma.publicLink.updateMany({ where: { subjectId: s.id }, data: { createdAt: new Date('2027-03-26T02:00:00Z') } });
      const linksBefore = await prisma.publicLink.count({ where: { subjectId: s.id } });
      await events.sweep(clock.now());
      expect(await nudges()).toBe(3);
      // Decided before any link is made: no extra link for a nudge that is not sent.
      expect(await prisma.publicLink.count({ where: { subjectId: s.id } })).toBe(linksBefore);
    });

    it('referral_lead_received waits for the morning in quiet hours', async () => {
      const partner = await makePartner();
      const lead = await prisma.referralLead.create({ data: { referralId: partner.id, name: 'Night Lead', phone: newPhone(), lookingFor: 'job', source: 'link', status: 'open', createdAt: new Date('2027-03-25T17:00:00Z') } });
      clock.at = new Date('2027-03-25T17:30:00.000Z'); // 23:00 IST
      await events.sweep(clock.now());
      expect(await prisma.messageLog.count({ where: { relatedId: lead.id, template: 'referral_lead_received' } })).toBe(0);
      clock.at = new Date('2027-03-26T04:00:00.000Z'); // 09:30 IST
      await events.sweep(clock.now());
      expect(await prisma.messageLog.count({ where: { relatedId: lead.id, template: 'referral_lead_received', status: 'sent' } })).toBe(1);
    });
  });

  it('S7: retention removes old message text (not during a dispute) and anonymises conversations and leads of anonymised people', async () => {
    clock.at = DAY_11;
    const phone = newPhone();
    await deliver(inbound(phone, 'old private message')).expect(200);
    const conv = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone } });
    await prisma.whatsAppMessage.updateMany({ where: { conversationId: conv.id }, data: { createdAt: new Date('2025-01-01T00:00:00Z') } });
    const gone = await makeSeeker();
    const goneConv = await prisma.whatsAppConversation.create({ data: { phone: newPhone(), profileName: 'Gone Person', subjectType: 'job_seeker', subjectId: gone.id, status: 'open' } });
    await prisma.jobSeeker.update({ where: { id: gone.id }, data: { anonymisedAt: new Date() } });
    const partner = await makePartner();
    const lead = await prisma.referralLead.create({ data: { referralId: partner.id, name: 'Old Lead', phone: newPhone(), lookingFor: 'job', source: 'link', status: 'closed', closedAt: new Date('2024-01-01T00:00:00Z'), createdAt: new Date('2024-01-01T00:00:00Z') } });
    await prisma.referralLead.update({ where: { id: lead.id }, data: { closedAt: new Date('2024-01-01T00:00:00Z') } });

    const account = await prisma.customerAccount.create({ data: { phone: newPhone(), phoneVerifiedAt: new Date(), createdVia: 'phone', language: 'en' } });
    const appLead = await prisma.customerReferralLead.create({
      data: { accountId: account.id, profileId: 'p-none', referralId: partner.id, referralCode: partner.code, name: 'Gone Person Lead', phone: newPhone(), personAgreed: true, status: 'registered', subjectType: 'job_seeker', subjectId: gone.id },
    });
    const summary = await app.get(RetentionService).runRetentionCleanup({ now: new Date() });
    const anonApp = await prisma.customerReferralLead.findUniqueOrThrow({ where: { id: appLead.id } });
    expect(anonApp).toMatchObject({ name: 'Anonymised', phone: `anon:${appLead.id}`, area: null });
    await prisma.customerReferralLead.delete({ where: { id: appLead.id } });
    await prisma.customerAccount.delete({ where: { id: account.id } });
    expect(summary.whatsapp?.messagesCleared).toBeGreaterThanOrEqual(1);
    expect((await prisma.whatsAppMessage.findFirstOrThrow({ where: { conversationId: conv.id, direction: 'in' } })).body).toBeNull();
    const anon = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: goneConv.id } });
    expect(anon.phone).toBe(`anon:${goneConv.id}`);
    expect(anon.profileName).toBeNull();
    const anonLead = await prisma.referralLead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(anonLead).toMatchObject({ name: 'Anonymised', phone: `anon:${lead.id}` });
  });
});
