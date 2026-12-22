import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { encryptDialledNumber } from '../whatsapp-inbox/dialled-number';

jest.setTimeout(180000);

type Person = { id: string; role: string; code: string; name: string };
const DAY = '2027-05-04';
const at = (hhmmIst: string, day = DAY) => new Date(`${day}T${hhmmIst}:00+05:30`);

describe('Calls and chats (GET /contact-history)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const tail = stamp.slice(-7);
  const staffIds: string[] = [];
  const phone = (n: number) => `+919${n}${`0${tail}`.slice(-8)}`;
  // Registered (called twice, chatted, paid); an unknown caller who was answered; one who only rang; another team's person.
  const P = { seeker: phone(1), answered: phone(2), rang: phone(3), other: phone(4), family: phone(5) };
  let ceo: Person, manager: Person, otherManager: Person, lead: Person, otherLead: Person, sathya: Person, sahana: Person, outsider: Person;
  let seekerId: string, otherSeekerId: string, chatId: string, call1: string, inbound: string;

  const token = (p: Person) => jwt.sign({ sub: p.id, email: `${p.id}@laboura.local`, role: p.role, code: p.code });
  const get = (p: Person, path: string) => request(app.getHttpServer()).get(`/contact-history${path}`).set('Authorization', `Bearer ${token(p)}`);

  async function make(role: string, prefix: string, reportsToId?: string): Promise<Person> {
    const agent = role === 'call_agent' || role === 'field_agent';
    const row = await prisma.staff.create({
      data: { code: `${prefix}-${stamp}`, name: `${prefix} Person`, email: `${prefix.toLowerCase()}.${stamp}@laboura.local`, passwordHash: 'hash', role, status: 'active', teamLeadId: agent ? (reportsToId ?? null) : null, reportsToId: reportsToId ?? null },
    });
    staffIds.push(row.id);
    return row;
  }
  const call = (n: number, data: Record<string, unknown>) =>
    prisma.callRecord.create({ data: { code: `CR-CH-${stamp}-${n}`, provider: 'mock', providerCallId: `ch-${stamp}-${n}`, direction: 'outbound', providerStatus: 'completed', answered: true, ...data } as never });
  const seeker = (code: string, name: string, number: string, by: string) =>
    prisma.jobSeeker.create({ data: { code: `${code}-${stamp}`, name, phone: number, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', registeredByStaffId: by, createdAt: at('11:00') } });

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await make('ceo', 'CEOCH');
    manager = await make('manager', 'MGRCH', ceo.id);
    otherManager = await make('manager', 'MGOCH', ceo.id);
    lead = await make('team_lead', 'TLCH', manager.id);
    otherLead = await make('team_lead', 'TLOCH', otherManager.id);
    sathya = await make('call_agent', 'SATHYA', lead.id);
    sahana = await make('call_agent', 'SAHANA', lead.id);
    outsider = await make('call_agent', 'OUTCH', otherLead.id);

    // The registered job seeker: rang 3 times, Sathya called (4 min, recorded), chatted, registered, a link, a failed reminder ×3.
    const rows = [at('10:00'), at('10:01'), at('10:02')];
    for (const [i, createdAt] of rows.entries()) await prisma.callbackTask.create({ data: { callId: `ch-m-${stamp}-${i}`, phone: P.seeker, assignedToStaffId: sathya.id, status: 'completed', firstAttemptAt: at('10:20'), createdAt } });
    call1 = (await call(1, { staffId: sathya.id, customerPhoneHash: phoneProofHash(P.seeker), dialledPhoneLast4: P.seeker.slice(-4), dialledPhoneEncrypted: encryptDialledNumber(P.seeker), durationSec: 240, recordingStoragePath: 'x.mp3', createdAt: at('10:20') })).id;
    const s = await seeker('JS-CH', `Ramesh Timeline${tail}`, P.seeker, sathya.id);
    seekerId = s.id;
    await prisma.extraContactNumber.create({ data: { subjectType: 'job_seeker', subjectId: s.id, phone: P.family, name: 'Brother', relation: 'brother' } });
    await call(2, { staffId: sahana.id, subjectType: 'job_seeker', subjectId: s.id, answered: false, durationSec: 0, createdAt: at('15:00') });
    const chat = await prisma.whatsAppConversation.create({ data: { phone: P.seeker, profileName: 'Ramesh WA', assignedStaffId: sathya.id, lastMessageAt: at('12:01') } });
    chatId = chat.id;
    await prisma.whatsAppMessage.create({ data: { conversationId: chat.id, direction: 'in', kind: 'text', body: 'Hi need job', status: 'received', createdAt: at('12:00') } });
    await prisma.whatsAppMessage.create({ data: { conversationId: chat.id, direction: 'out', kind: 'text', body: 'Hello Ramesh', status: 'read', sentByStaffId: sathya.id, createdAt: at('12:01') } });
    await prisma.contactOutcome.create({ data: { channel: 'call', staffId: sathya.id, outcome: 'registered', phoneHash: phoneProofHash(P.seeker), callRecordId: call1, note: 'Wants cook job', createdAt: at('10:26') } });
    for (const m of ['13:00', '13:10', '13:20']) await prisma.messageLog.create({ data: { channel: 'whatsapp', template: 'consent_link', subjectType: 'job_seeker', subjectId: s.id, status: 'failed', createdAt: at(m) } });
    await prisma.publicLink.create({ data: { tokenHash: `ch-${stamp}`, purpose: 'registration', subjectType: 'job_seeker', subjectId: s.id, expiresAt: at('10:00', '2027-06-01'), openedAt: at('14:05'), createdByStaffId: sathya.id, createdAt: at('14:00') } });
    await prisma.payment.create({ data: { code: `PAY-CH-${stamp}`, type: 'activation', amount: 9900, status: 'pending', subjectType: 'job_seeker', subjectId: s.id, jobSeekerId: s.id, createdAt: at('14:10') } });

    // Nobody registered these two.
    inbound = (await call(3, { staffId: sahana.id, direction: 'inbound', durationSec: 95, dialledPhoneLast4: P.answered.slice(-4), dialledPhoneEncrypted: encryptDialledNumber(P.answered), createdAt: at('16:00') })).id;
    await prisma.callbackTask.create({ data: { callId: `ch-r-${stamp}`, phone: P.rang, status: 'pending', createdAt: at('16:30') } });

    // Another team's person.
    const o = await seeker('JS-CO', `Outside Timeline${tail}`, P.other, outsider.id);
    otherSeekerId = o.id;
    await call(4, { staffId: outsider.id, subjectType: 'job_seeker', subjectId: o.id, durationSec: 30, recordingStoragePath: 'y.mp3', createdAt: at('17:00') });
    await prisma.whatsAppConversation.create({ data: { phone: P.other, assignedStaffId: outsider.id } });
  });

  afterAll(async () => {
    const phones = Object.values(P);
    const people = { in: [seekerId, otherSeekerId] };
    await prisma.payment.deleteMany({ where: { subjectId: people } });
    await prisma.publicLink.deleteMany({ where: { subjectId: people } });
    await prisma.messageLog.deleteMany({ where: { subjectId: people } });
    await prisma.extraContactNumber.deleteMany({ where: { subjectId: people } });
    await prisma.contactOutcome.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.callbackTask.deleteMany({ where: { phone: { in: phones } } });
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: phones } } });
    await prisma.callRecord.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: people } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is for the CEO, a Manager, a Team Lead and a call agent only', async () => {
    for (const role of ['field_agent', 'hr', 'finance', 'quality_auditor']) {
      const p = await make(role, role.toUpperCase().slice(0, 4), role === 'field_agent' ? lead.id : ceo.id);
      for (const path of ['/calls', '/people?q=ram', `/person/js-${seekerId}`]) expect([role, path, (await get(p, path)).status]).toEqual([role, path, 403]);
    }
  });

  it('finds the same person once by name, WhatsApp name, whole number, last 4 and family number', async () => {
    for (const q of [`Timeline${tail}`, P.seeker, P.seeker.slice(3), P.family]) {
      const res = await get(ceo, `/people?q=${encodeURIComponent(q)}`);
      expect(res.status).toBe(200);
      const mine = res.body.people.filter((r: { ref: string }) => r.ref === `js-${seekerId}`);
      expect([q, mine.length]).toEqual([q, 1]);
      expect(mine[0]).toMatchObject({ calls: 2, missed: 3, hasChat: true, code: `JS-CH-${stamp}` });
      expect(mine[0].handlers.sort()).toEqual(['SAHANA Person', 'SATHYA Person']);
    }
    const last4 = await get(ceo, `/people?q=${P.seeker.slice(-4)}`);
    expect(last4.body.people.map((r: { ref: string }) => r.ref)).toContain(`js-${seekerId}`);
  });

  it('finds a caller nobody registered, answered or only missed', async () => {
    const answered = (await get(ceo, `/people?q=${P.answered.slice(3)}`)).body.people;
    expect(answered).toHaveLength(1);
    expect(answered[0]).toMatchObject({ ref: `ca-${inbound}`, kind: 'new', name: null, calls: 1, handlers: ['SAHANA Person'] });
    const rang = (await get(ceo, `/people?q=${P.rang.slice(3)}`)).body.people;
    expect(rang).toHaveLength(1);
    expect(rang[0]).toMatchObject({ kind: 'new', calls: 0, missed: 1, handlers: [] });
    const page = await get(ceo, `/person/ca-${inbound}`);
    expect(page.body.events).toHaveLength(1);
    expect(page.body.events[0]).toMatchObject({ kind: 'call', direction: 'in', durationSec: 95, staffName: 'SAHANA Person', canPlay: false, noRecording: 'Incoming calls are not recorded' });
  });

  it('shows everything that happened with a person, newest first', async () => {
    const res = await get(ceo, `/person/js-${seekerId}`);
    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({ calls: 2, answered: 1, talkSec: 240, longestSec: 240, missed: 3 });
    expect(res.body.person).toMatchObject({ code: `JS-CH-${stamp}`, registeredBy: 'SATHYA Person', chat: { id: chatId, with: 'SATHYA Person', readable: true } });
    const events = res.body.events as Array<Record<string, unknown>>;
    expect(events.map((e) => e.kind)).toEqual(['call', 'payment', 'link', 'sent', 'message', 'message', 'registered', 'outcome', 'call', 'missed']);
    expect(events[0]).toMatchObject({ direction: 'out', answered: false, staffName: 'SAHANA Person' });
    expect(events[1]).toMatchObject({ type: 'activation', state: 'waiting' });
    expect(events[2]).toMatchObject({ purpose: 'registration', opened: true, done: false, staffName: 'SATHYA Person' });
    // A reminder that failed three times is one line.
    expect(events[3]).toMatchObject({ template: 'consent_link', status: 'failed', times: 3 });
    expect(events[4]).toMatchObject({ by: 'person', text: 'Hello Ramesh', staffName: 'SATHYA Person' });
    expect(events[8]).toMatchObject({ durationSec: 240, canPlay: true });
    expect(events[9]).toMatchObject({ rings: 3, staffName: 'SATHYA Person', calledBackAt: at('10:20').toISOString() });
    // The same page whichever way it is opened, and never a rupee amount.
    for (const ref of [`wa-${chatId}`, `ca-${call1}`]) expect((await get(ceo, `/person/${ref}`)).body.person.ref).toBe(`js-${seekerId}`);
    expect(JSON.stringify(res.body)).not.toMatch(/9900|amount|paise/i);
  });

  it('reads older events from where the page stopped', async () => {
    const older = await get(ceo, `/person/js-${seekerId}?before=${encodeURIComponent(at('11:00').toISOString())}`);
    expect(older.body.events.map((e: { kind: string }) => e.kind)).toEqual(['outcome', 'call', 'missed']);
    expect(older.body.summary).toBeNull();
  });

  it('keeps people, chats and recordings to those who may see them', async () => {
    for (const p of [lead, manager, sathya, sahana]) expect([p.code, (await get(p, `/person/js-${seekerId}`)).status]).toEqual([p.code, 200]);
    // person: somebody another team deals with is 404 for a Team Lead and an agent
    for (const p of [otherLead, otherManager, outsider]) expect([p.code, (await get(p, `/person/js-${seekerId}`)).status]).toEqual([p.code, 404]);
    for (const p of [lead, manager, sathya]) expect([p.code, (await get(p, `/person/js-${otherSeekerId}`)).status]).toEqual([p.code, 404]);
    expect((await get(sathya, `/people?q=${encodeURIComponent(`Outside Timeline${tail}`)}`)).body.people).toEqual([]);
    // Sahana called him too: she sees the timeline, but Sathya's chat text and recording stay with Sathya and his seniors.
    const hers = (await get(sahana, `/person/js-${seekerId}`)).body;
    expect(hers.person.chat).toEqual({ id: null, with: 'SATHYA Person', readable: false });
    expect(hers.events.filter((e: { kind: string }) => e.kind === 'message')).toEqual([]);
    expect(hers.events.filter((e: { canPlay?: boolean }) => e.canPlay)).toEqual([]);
    const leads = (await get(lead, `/person/js-${seekerId}`)).body;
    expect(leads.events.filter((e: { canPlay?: boolean }) => e.canPlay)).toHaveLength(1);
    // Nobody has dealt with this caller yet: any of them may open him.
    const rang = (await get(outsider, `/people?q=${P.rang.slice(3)}`)).body.people[0].ref;
    expect((await get(outsider, `/person/${rang}`)).status).toBe(200);
    for (const ref of ['js-nope', 'zz-1', 'js', `js-${stamp}`]) expect((await get(ceo, `/person/${ref}`)).status).toBe(404);
  });

  it('lists every call with who took it and how long, with filters', async () => {
    const list = async (p: Person, q = '') => (await get(p, `/calls?from=${DAY}&to=${DAY}${q}`)).body;
    const all = await list(ceo);
    const own = all.rows.filter((r: { staff: { id: string } | null }) => !r.staff || staffIds.includes(r.staff.id));
    expect(own.map((r: { kind: string }) => r.kind)).toEqual(['out', 'missed', 'in', 'out', 'out', 'missed']);
    expect(own[3]).toMatchObject({ ref: `js-${seekerId}`, answered: false, staff: { id: sahana.id } });
    expect(own[4]).toMatchObject({ ref: `js-${seekerId}`, durationSec: 240, staff: { id: sathya.id }, canPlay: true });
    expect(own[5]).toMatchObject({ rings: 3, outcome: 'called_back' });
    const team = await list(lead);
    expect(team.rows.map((r: { ref: string }) => r.ref)).not.toContain(`js-${otherSeekerId}`);
    expect(team.summary).toMatchObject({ calls: 3, answered: 2, talkSec: 335 });
    expect(team.agents.map((a: { id: string }) => a.id).sort()).toEqual([lead.id, sathya.id, sahana.id].sort());
    expect((await list(ceo, `&staffId=${sathya.id}`)).rows).toHaveLength(2);
    expect((await list(ceo, `&staffId=${sathya.id}&direction=missed`)).rows.map((r: { kind: string }) => r.kind)).toEqual(['missed']);
    expect((await list(ceo, `&staffId=${sahana.id}&answered=no`)).rows).toHaveLength(1);
    expect((await list(ceo, `&staffId=${sathya.id}&length=over3`)).rows).toHaveLength(1);
    expect((await list(ceo, `&staffId=${sahana.id}&direction=in&length=1to3`)).rows).toHaveLength(1);
    expect((await get(lead, `/calls?staffId=${outsider.id}`)).status).toBe(404);
    for (const bad of ['direction=up', 'answered=maybe', 'length=9', 'from=2027-13-40&to=2027-13-41', `from=${DAY}&to=2027-05-01`]) expect([bad, (await get(ceo, `/calls?${bad}`)).status]).toEqual([bad, 400]);
  });
});
