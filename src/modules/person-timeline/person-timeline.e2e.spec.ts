import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { encryptDialledNumber } from '../whatsapp-inbox/dialled-number';

jest.setTimeout(180000);

type Person = { id: string; role: string; code: string; name: string };
const DAY = '2027-05-04';
const at = (hhmmIst: string, day = DAY) => new Date(`${day}T${hhmmIst}:00+05:30`);

describe('Person page timeline (GET /person-timeline)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const tail = stamp.slice(-7);
  const staffIds: string[] = [];
  const phone = (n: number) => `+919${n}${`0${tail}`.slice(-8)}`;
  const P = { seeker: phone(1), stranger: phone(2), other: phone(3), biz: phone(4), otherBiz: phone(5), lane: phone(6) };
  let ceo: Person, manager: Person, otherManager: Person, lead: Person, otherLead: Person, sathya: Person, sahana: Person, outsider: Person, matchmaker: Person;
  let seekerId: string, otherSeekerId: string, bizId: string, otherBizId: string, laneSeekerId: string, chatId: string;
  let finishedLinkId: string, openedLinkId: string, payLinkId: string, markedLinkId: string, agreementLinkId: string;

  const token = (p: Person) => jwt.sign({ sub: p.id, email: `${p.id}@laboura.local`, role: p.role, code: p.code });
  const get = (p: Person, path: string) => request(app.getHttpServer()).get(`/person-timeline${path}`).set('Authorization', `Bearer ${token(p)}`);

  async function make(role: string, prefix: string, reportsToId?: string, extra: Record<string, unknown> = {}): Promise<Person> {
    const agent = role === 'call_agent' || role === 'field_agent';
    const row = await prisma.staff.create({
      data: { code: `${prefix}-${stamp}`, name: `${prefix} Person`, email: `${prefix.toLowerCase()}.${stamp}@laboura.local`, passwordHash: 'hash', role, status: 'active', teamLeadId: agent ? (reportsToId ?? null) : null, reportsToId: reportsToId ?? null, ...extra },
    });
    staffIds.push(row.id);
    return row;
  }
  const call = (n: number, data: Record<string, unknown>) =>
    prisma.callRecord.create({ data: { code: `CR-PT-${stamp}-${n}`, provider: 'mock', providerCallId: `pt-${stamp}-${n}`, direction: 'outbound', providerStatus: 'completed', answered: true, ...data } as never });
  const seeker = (code: string, name: string, number: string, by: string) =>
    prisma.jobSeeker.create({ data: { code: `${code}-${stamp}`, name, phone: number, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', registeredByStaffId: by, createdAt: at('09:00') } });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const events = (res: request.Response) => res.body.events as Array<Record<string, any>>;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await make('ceo', 'CEOPT');
    manager = await make('manager', 'MGRPT', ceo.id);
    otherManager = await make('manager', 'MGOPT', ceo.id);
    lead = await make('team_lead', 'TLPT', manager.id);
    otherLead = await make('team_lead', 'TLOPT', otherManager.id);
    sathya = await make('call_agent', 'SATHYAPT', lead.id);
    sahana = await make('call_agent', 'SAHANAPT', lead.id);
    outsider = await make('call_agent', 'OUTPT', otherLead.id);
    matchmaker = await make('call_agent', 'MATCHPT', lead.id, { callLane: 'matchmaker' });

    const s = await seeker('JS-PT', `Ramesh Timeline${tail}`, P.seeker, sathya.id);
    seekerId = s.id;
    await prisma.jobSeekerTrade.create({ data: { jobSeekerId: s.id, trade: 'cook', isPrimary: true } });
    // Calls: Sathya's answered call (4 min, recorded, an outcome), Sahana's unanswered one.
    const c1 = await call(1, { staffId: sathya.id, subjectType: 'job_seeker', subjectId: s.id, customerPhoneHash: phoneProofHash(P.seeker), durationSec: 240, recordingStoragePath: 'x.mp3', createdAt: at('10:20') });
    await call(2, { staffId: sahana.id, subjectType: 'job_seeker', subjectId: s.id, answered: false, durationSec: 0, createdAt: at('15:00') });
    await prisma.contactOutcome.create({ data: { channel: 'call', staffId: sathya.id, outcome: 'registered', phoneHash: phoneProofHash(P.seeker), callRecordId: c1.id, note: 'Wants cook job', createdAt: at('10:26') } });
    for (const [i, createdAt] of [at('10:00'), at('10:01'), at('10:02')].entries()) await prisma.callbackTask.create({ data: { callId: `pt-m-${stamp}-${i}`, phone: P.seeker, assignedToStaffId: sathya.id, status: 'completed', firstAttemptAt: at('10:20'), createdAt } });
    // The chat is Sathya's: a person's message, Sathya's reply, a template, the bot.
    const chat = await prisma.whatsAppConversation.create({ data: { phone: P.seeker, profileName: 'Ramesh WA', assignedStaffId: sathya.id, lastMessageAt: at('12:03') } });
    chatId = chat.id;
    await prisma.whatsAppMessage.create({ data: { conversationId: chat.id, direction: 'in', kind: 'text', body: 'Hi need job', status: 'received', createdAt: at('12:00') } });
    await prisma.whatsAppMessage.create({ data: { conversationId: chat.id, direction: 'out', kind: 'text', body: `Hello Ramesh ${'x'.repeat(200)}`, status: 'read', sentByStaffId: sathya.id, createdAt: at('12:01') } });
    await prisma.whatsAppMessage.create({ data: { conversationId: chat.id, direction: 'out', kind: 'template', body: 'Please register', templateName: 'consent_link', status: 'delivered', createdAt: at('12:02') } });
    await prisma.whatsAppMessage.create({ data: { conversationId: chat.id, direction: 'out', kind: 'bot', body: 'What is your name?', status: 'sent', createdAt: at('12:03') } });
    // Links: one finished by its consent (the old "used" mark never set), one opened but nothing recorded, a ₹99 link paid, a link only marked used.
    const exp = at('10:00', '2027-06-01');
    const link = (n: string, data: Record<string, unknown>) => prisma.publicLink.create({ data: { tokenHash: `pt-${stamp}-${n}`, purpose: 'registration', subjectType: 'job_seeker', subjectId: s.id, expiresAt: exp, createdByStaffId: sathya.id, ...data } as never });
    finishedLinkId = (await link('a', { metadata: { registrationOnly: true }, openedAt: at('13:05'), createdAt: at('13:00') })).id;
    openedLinkId = (await link('b', { metadata: { registrationOnly: true }, openedAt: at('14:05'), createdAt: at('14:00') })).id;
    payLinkId = (await link('c', { metadata: { firstPaymentPaise: 9900 }, createdAt: at('16:00') })).id;
    markedLinkId = (await link('d', { purpose: 'offer_reply', usedAt: at('17:30'), createdAt: at('17:00') })).id;
    await prisma.consent.create({ data: { subjectType: 'job_seeker', subjectId: s.id, purpose: 'job_matching', granted: true, noticeVersion: 'v1', language: 'en', method: 'sms_link', grantedAt: at('13:10'), proofLinkId: finishedLinkId } });
    await prisma.payment.create({ data: { code: `PAY-PT-${stamp}`, type: 'activation', amount: 9900, status: 'succeeded', subjectType: 'job_seeker', subjectId: s.id, jobSeekerId: s.id, confirmedAt: at('16:30'), createdAt: at('16:20') } });
    await prisma.payment.create({ data: { code: `PAY-PT-${stamp}-2`, type: 'activation', amount: 49900, status: 'pending', subjectType: 'job_seeker', subjectId: s.id, jobSeekerId: s.id, createdAt: at('18:00') } });
    await prisma.callRequest.create({ data: { conversationId: chat.id, phone: P.seeker, subjectType: 'job_seeker', subjectId: s.id, note: 'Wants a call', requestedByStaffId: sahana.id, requestedAt: at('18:30') } });
    await prisma.statusHistory.create({ data: { subjectType: 'job_seeker', subjectId: s.id, fromStatus: 'lead', toStatus: 'consented', changedByStaffId: sathya.id, changedAt: at('13:11') } });

    // A business with an agreement link finished by the signature.
    const b = await prisma.business.create({ data: { code: `BZ-PT-${stamp}`, name: `Biz Timeline${tail}`, phone: P.biz, ownerName: 'Owner', accountAgentId: sathya.id, verificationStatus: 'lead', staffNeeded: ['cook'], locality: 'JP Nagar' } });
    bizId = b.id;
    // A reminder held back (automatic messages off) with the link made for it: nobody got either, so neither is on the page.
    await link('held', { createdByStaffId: null, metadata: { issuedTo: 'whatsapp_nudge', payKind: 'first', amountPaise: 9900, firstPaymentPaise: 9900 }, createdAt: at('11:30') });
    await prisma.messageLog.create({ data: { channel: 'whatsapp', template: 'registration_stopped', subjectType: 'job_seeker', subjectId: s.id, status: 'blocked', createdAt: new Date(at('11:30').getTime() + 50) } });
    agreementLinkId = (await prisma.publicLink.create({ data: { tokenHash: `pt-${stamp}-bz`, purpose: 'business_agreement', subjectType: 'business', subjectId: b.id, expiresAt: exp, createdByStaffId: sathya.id, openedAt: at('11:05'), createdAt: at('11:00') } })).id;
    await prisma.businessAgreement.create({ data: { businessId: b.id, version: '1.3', termsHash: `h-${stamp}`, noBypassMonths: 12, noBypassPenaltyPercent: 15, feePercent: 15, gstPercent: 18, signedName: 'Owner', signedPhone: P.biz, signedAt: at('11:20'), documentStoragePath: 'x', proofLinkId: agreementLinkId } });
    await call(5, { staffId: sathya.id, subjectType: 'business', subjectId: b.id, durationSec: 60, createdAt: at('11:30') });

    // Another team's seeker and business, a matchmaker lane's seeker, and a caller nobody registered.
    otherSeekerId = (await seeker('JS-PO', `Outside Timeline${tail}`, P.other, outsider.id)).id;
    await prisma.whatsAppConversation.create({ data: { phone: P.other, assignedStaffId: outsider.id } });
    otherBizId = (await prisma.business.create({ data: { code: `BZ-PO-${stamp}`, name: 'Outside Shop', phone: P.otherBiz, ownerName: 'Owner', accountAgentId: outsider.id, verificationStatus: 'lead' } })).id;
    laneSeekerId = (await seeker('JS-PL', `Lane Timeline${tail}`, P.lane, sathya.id)).id;
    await call(6, { staffId: sahana.id, direction: 'inbound', durationSec: 95, dialledPhoneLast4: P.stranger.slice(-4), dialledPhoneEncrypted: encryptDialledNumber(P.stranger), createdAt: at('16:00') });
    await prisma.callbackTask.create({ data: { callId: `pt-r-${stamp}`, phone: P.stranger, status: 'pending', createdAt: at('16:30') } });
  });

  afterAll(async () => {
    const phones = Object.values(P);
    const people = { in: [seekerId, otherSeekerId, laneSeekerId, bizId, otherBizId] };
    await prisma.callRequest.deleteMany({ where: { requestedByStaffId: { in: staffIds } } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: people } });
    await prisma.consent.deleteMany({ where: { subjectId: people } });
    await prisma.payment.deleteMany({ where: { subjectId: people } });
    await prisma.publicLink.deleteMany({ where: { subjectId: people } });
    await prisma.businessAgreement.deleteMany({ where: { businessId: people } });
    await prisma.contactOutcome.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.callbackTask.deleteMany({ where: { phone: { in: phones } } });
    await prisma.whatsAppMessage.deleteMany({ where: { conversation: { phone: { in: phones } } } });
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: phones } } });
    await prisma.callRecord.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: people } });
    await prisma.jobSeeker.deleteMany({ where: { id: people } });
    await prisma.business.deleteMany({ where: { id: people } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is for the CEO, a Manager, a Team Lead and a call agent only', async () => {
    for (const role of ['field_agent', 'hr', 'finance', 'quality_auditor']) {
      const p = await make(role, role.toUpperCase().slice(0, 4), role === 'field_agent' ? lead.id : ceo.id);
      for (const path of [`/job-seekers/${seekerId}`, `/businesses/${bizId}`, `/phone?phone=${encodeURIComponent(P.stranger)}`]) expect([role, path, (await get(p, path)).status]).toEqual([role, path, 403]);
    }
  });

  it('lists everything newest first, with the top block in words', async () => {
    const res = await get(sathya, `/job-seekers/${seekerId}`);
    expect(res.status).toBe(200);
    const list = events(res);
    const times = list.map((e) => new Date(e.at).getTime());
    // Sorted by when each row was made; a call shows its start time, which here is its creation time.
    expect(list.map((e) => e.kind)).toEqual(expect.arrayContaining(['message', 'call', 'missed', 'call_request', 'outcome', 'link', 'payment', 'status', 'registered']));
    expect(list.slice(0, 2).map((e) => e.kind)).toEqual(['call_request', 'payment']);
    expect(list[0]).toMatchObject({ status: 'open', note: 'Wants a call', staffName: 'SAHANAPT Person' });
    expect(list[list.length - 1]).toMatchObject({ kind: 'registered' });
    expect([...times].sort((a, b) => b - a).slice(0, 3)).toEqual(times.slice(0, 3));
    expect(res.body.header).toMatchObject({
      kind: 'job_seeker', code: `JS-PT-${stamp}`, trade: 'cook', status: 'lead', owner: { name: 'SATHYAPT Person' }, lastContactVia: 'call',
      stage: { label: 'Paid ₹99', consented: true, paid99: true, paid499: false }, chat: { id: chatId, readable: true },
    });
    expect(res.body.header.phone).toMatch(/^\d{5} \d{5}$/);
    // Rings of one number close together are one line; the answered call carries who, how long, recording and outcome.
    expect(list.filter((e) => e.kind === 'missed')).toEqual([expect.objectContaining({ rings: 3, status: 'completed' })]);
    expect(list.find((e) => e.kind === 'call' && e.durationSec === 240)).toMatchObject({ direction: 'out', answered: true, staffName: 'SATHYAPT Person', recording: true, outcome: 'Registered / link sent' });
    expect(list.find((e) => e.kind === 'call' && e.answered === false)).toMatchObject({ staffName: 'SAHANAPT Person', recording: false });
  });

  it('opens by code as well as by id, with a short read-only Details list', async () => {
    const res = await get(sathya, `/job-seekers/JS-PT-${stamp}`);
    expect(res.status).toBe(200);
    expect(res.body.header.id).toBe(seekerId);
    const details = Object.fromEntries((res.body.header.details as Array<{ label: string; value: string }>).map((d) => [d.label, d.value]));
    expect(details).toMatchObject({ Trades: 'cook', 'Registered by': 'SATHYAPT Person' });
    expect(JSON.stringify(res.body.header.details)).not.toMatch(/aadhaar|religion|caste|health/i);
    expect((await get(sathya, `/businesses/BZ-PT-${stamp}`)).status).toBe(200);
  });

  it('shows who sent each chat message, 120 characters, the template name and the delivery', async () => {
    const msgs = events(await get(sathya, `/job-seekers/${seekerId}?filter=chats`));
    expect(msgs.map((m) => m.kind)).toEqual(['message', 'message', 'message', 'message']);
    expect(msgs.map((m) => [m.by, m.status])).toEqual([['bot', 'sent'], ['automatic', 'delivered'], ['staff', 'read'], ['customer', 'received']]);
    expect(msgs[1]).toMatchObject({ templateName: 'consent_link', staffName: null });
    expect(msgs[2].staffName).toBe('SATHYAPT Person');
    expect(msgs[2].text.length).toBe(120);
  });

  it('keeps chat text from an agent the chat is not with, and from another team', async () => {
    const res = await get(sahana, `/job-seekers/${seekerId}`);
    expect(res.status).toBe(200);
    expect(events(res).filter((e) => e.kind === 'message')).toEqual([]);
    expect(res.body.header.chat).toEqual({ id: null, with: 'SATHYAPT Person', readable: false });
    // His Team Lead reads it.
    expect(events(await get(lead, `/job-seekers/${seekerId}`)).filter((e) => e.kind === 'message')).toHaveLength(4);
  });

  it('works out "finished" from consent, payment and the signature, not from the unset used mark', async () => {
    const links = events(await get(sathya, `/job-seekers/${seekerId}?filter=links`));
    const by = (id: string) => links.find((l) => l.id === id)!;
    expect(by(finishedLinkId)).toMatchObject({ label: 'Consent link', state: 'finished', opened: true, finished: true, finishedAt: at('13:10').toISOString(), staffName: 'SATHYAPT Person' });
    // Opened, but no consent after it: not finished.
    expect(by(openedLinkId)).toMatchObject({ state: 'opened', opened: true, finished: false, finishedAt: null });
    // The ₹99 link is finished by the received ₹99 payment, though no used mark was ever set on it.
    expect(by(payLinkId)).toMatchObject({ label: '₹99 payment link', state: 'finished', finished: true });
    // A link someone did mark used still counts.
    expect(by(markedLinkId)).toMatchObject({ label: 'Offer reply link', state: 'finished' });
    const biz = events(await get(sathya, `/businesses/${bizId}?filter=links`));
    expect(biz).toEqual([expect.objectContaining({ id: agreementLinkId, label: 'Agreement link', state: 'finished', finished: true })]);
  });

  it('gives a rupee amount to the CEO only, everyone else the words', async () => {
    for (const p of [sathya, lead, manager]) {
      const res = await get(p, `/job-seekers/${seekerId}?filter=payments`);
      expect([p.role, res.status]).toEqual([p.role, 200]);
      expect(events(res).map((e) => e.state)).toEqual(['waiting', 'received']);
      expect(JSON.stringify(res.body)).not.toMatch(/amountPaise|9900|49900/);
      expect(res.body.header.seesMoney).toBe(false);
    }
    const res = await get(ceo, `/job-seekers/${seekerId}?filter=payments`);
    expect(events(res).map((e) => [e.label, e.amountPaise])).toEqual([['₹499 payment', 49900], ['₹99 payment', 9900]]);
  });

  it('filters: calls, chats, links, payments', async () => {
    const kinds = async (filter: string) => [...new Set(events(await get(ceo, `/job-seekers/${seekerId}?filter=${filter}`)).map((e) => e.kind))].sort();
    expect(await kinds('calls')).toEqual(['call', 'call_request', 'missed']);
    expect(await kinds('chats')).toEqual(['message']);
    expect(await kinds('links')).toEqual(['link']);
    const all = events(await get(ceo, `/job-seekers/${seekerId}`));
    expect(all.filter((e) => e.kind === 'link' && e.staffName === null)).toEqual([]);
    expect(all.filter((e) => e.kind === 'sent' && e.status === 'blocked')).toEqual([]);
    expect(await kinds('payments')).toEqual(['payment']);
    expect((await get(ceo, `/job-seekers/${seekerId}?filter=nonsense`)).status).toBe(400);
  });

  it('pages with a cursor, newest first, nothing twice and nothing missed', async () => {
    const many = await seeker('JS-PM', `Many Timeline${tail}`, phone(7), sathya.id);
    const chat = await prisma.whatsAppConversation.create({ data: { phone: phone(7), assignedStaffId: sathya.id } });
    for (let i = 0; i < 45; i += 1) await prisma.whatsAppMessage.create({ data: { conversationId: chat.id, direction: 'in', kind: 'text', body: `m${i}`, status: 'received', createdAt: new Date(at('08:00').getTime() + i * 60_000) } });
    try {
      const first = await get(sathya, `/job-seekers/${many.id}?filter=chats`);
      expect(events(first)).toHaveLength(40);
      expect(first.body.hasMore).toBe(true);
      expect(events(first)[0].text).toBe('m44');
      const second = await get(sathya, `/job-seekers/${many.id}?filter=chats&cursor=${encodeURIComponent(first.body.nextCursor)}`);
      expect(events(second).map((e) => e.text)).toEqual(['m4', 'm3', 'm2', 'm1', 'm0']);
      expect(second.body).toMatchObject({ hasMore: false, nextCursor: null });
      expect((await get(sathya, `/job-seekers/${many.id}?filter=chats&cursor=junk`)).status).toBe(400);
    } finally {
      await prisma.whatsAppMessage.deleteMany({ where: { conversationId: chat.id } });
      await prisma.whatsAppConversation.delete({ where: { id: chat.id } });
      await prisma.jobSeeker.delete({ where: { id: many.id } });
    }
  });

  it('opens a business with its own timeline and top block', async () => {
    const res = await get(sathya, `/businesses/${bizId}`);
    expect(res.status).toBe(200);
    expect(res.body.header).toMatchObject({ kind: 'business', code: `BZ-PT-${stamp}`, trade: 'cook', area: 'JP Nagar', stage: { label: 'Agreement signed', agreementSigned: true, paid499: false } });
    expect(events(res).map((e) => e.kind)).toEqual(expect.arrayContaining(['call', 'link', 'registered']));
  });

  it('refuses a matchmaker-lane agent a job seeker, and gives him a business', async () => {
    expect((await get(matchmaker, `/job-seekers/${seekerId}`)).status).toBe(403);
    expect((await get(matchmaker, `/businesses/${bizId}`)).status).toBe(200);
  });

  it('scopes a Team Lead and a Manager to their own people', async () => {
    // scope: a Team Lead cannot open another team
    expect((await get(lead, `/job-seekers/${otherSeekerId}`)).status).toBe(404);
    expect((await get(manager, `/job-seekers/${otherSeekerId}`)).status).toBe(404);
    expect((await get(lead, `/job-seekers/${seekerId}`)).status).toBe(200);
    expect((await get(manager, `/job-seekers/${seekerId}`)).status).toBe(200);
    // scope: a Team Lead cannot open another team business
    expect((await get(lead, `/businesses/${otherBizId}`)).status).toBe(404);
    expect((await get(otherManager, `/businesses/${bizId}`)).status).toBe(404);
    expect((await get(ceo, `/businesses/${otherBizId}`)).status).toBe(200);
    expect((await get(ceo, '/job-seekers/not-a-real-id')).status).toBe(404);
  });

  it('opens a number nobody registered, and names the record when one exists', async () => {
    const res = await get(sathya, `/phone?phone=${encodeURIComponent(P.stranger)}`);
    expect(res.status).toBe(200);
    expect(res.body.header).toMatchObject({ kind: 'phone', id: null, registeredAs: null, lastContactVia: 'missed' });
    expect(events(res).map((e) => e.kind).sort()).toEqual(['call', 'missed']);
    expect(events(res).find((e) => e.kind === 'call')).toMatchObject({ direction: 'in', answered: true, durationSec: 95 });
    const known = await get(sathya, `/phone?phone=${encodeURIComponent(P.seeker)}`);
    expect(known.body.header.registeredAs).toMatchObject({ kind: 'job_seeker', id: seekerId });
    // A number another team deals with stays theirs.
    expect((await get(lead, `/phone?phone=${encodeURIComponent(P.other)}`)).status).toBe(404);
    expect((await get(lead, `/phone?phone=${encodeURIComponent(P.stranger)}`)).status).toBe(200);
    expect((await get(sathya, '/phone?phone=123')).status).toBe(400);
  });
});
