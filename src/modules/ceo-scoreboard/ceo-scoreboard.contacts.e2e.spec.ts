import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { encryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { CeoScoreboardClock } from './ceo-scoreboard.clock';
import { CONTACT_CHANNELS, FIRST_REACH, TOLD_NO_RECORD } from './contact-split';

/**
 * B09, "People who contacted us: the split, and where they really came from" (owner, 27 Dec 2026). A tiny data set on a day
 * far from any other test, against a real database. What must hold: the Home number, the four channel lines, new / came before,
 * answered / waiting, and the first-reach table adds up to the people who contacted us, and
 * every number equals the length of the list it opens (one counting function).
 */
const DAY = '2031-06-10';
const BEFORE = '2031-06-09';
const LONG_BEFORE = '2031-06-01';
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`);

describe('B09: people who contacted us, the split and how they first reached us', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const clock = { now: () => at('2031-06-11', '12:00') };
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const base = String(Math.floor(1000 + Math.random() * 8999));
  let n = 0;
  const phone = () => `+9190${base}${String(1000 + (n += 1))}`;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  const convIds: string[] = [];
  const taskIds: string[] = [];
  const callIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  const paymentIds: string[] = [];
  const accountIds: string[] = [];
  const referralIds: string[] = [];
  const visitIds: string[] = [];
  let ceoId = '';
  const who: Record<string, string> = {};

  async function staff(key: string, role: string) {
    const row = await prisma.staff.create({ data: { code: `B9-${key}-${tag}`, name: `B9 ${key}`, email: `b9_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`, passwordHash: 'x', role, status: 'active' } });
    staffIds.push(row.id);
    if (key === 'CEO') ceoId = row.id;
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email });
  }
  const get = (path: string, key: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokens[key]}`);

  async function chat(p: string, day: string, hhmm: string, ad?: { at: Date }) {
    const c = await prisma.whatsAppConversation.create({
      data: { phone: p, status: 'open', openedAt: at(day, hhmm), lastInboundAt: at(day, hhmm), ...(ad ? { adSourceId: `ad-${tag}`, adHeadline: 'Jobs', adAt: ad.at } : {}) },
    });
    convIds.push(c.id);
    await prisma.whatsAppMessage.create({ data: { conversationId: c.id, direction: 'in', kind: 'text', status: 'received', createdAt: at(day, hhmm), body: 'hi' } as never });
    return c;
  }
  async function again(conversationId: string, day: string, hhmm: string) {
    await prisma.whatsAppMessage.create({ data: { conversationId, direction: 'in', kind: 'text', status: 'received', createdAt: at(day, hhmm), body: 'again' } as never });
  }
  async function staffReply(conversationId: string, day: string, hhmm: string) {
    await prisma.whatsAppMessage.create({ data: { conversationId, direction: 'out', kind: 'text', status: 'sent', body: 'hello', sentByStaffId: ceoId, createdAt: at(day, hhmm) } as never });
  }
  async function missed(p: string, day: string, hhmm: string) {
    const t = await prisma.callbackTask.create({ data: { callId: `b9_${tag}_${taskIds.length}`, phone: p, createdAt: at(day, hhmm) } });
    taskIds.push(t.id);
  }
  async function pickedUp(p: string | null, day: string, hhmm: string) {
    const c = await prisma.callRecord.create({
      data: {
        code: `CR-B9-${tag}-${callIds.length}`,
        provider: 'mock_telephony',
        providerCallId: `b9_${tag}_${callIds.length}`,
        direction: 'inbound',
        providerStatus: 'completed',
        answered: true,
        createdAt: at(day, hhmm),
        ...(p ? { dialledPhoneEncrypted: encryptDialledNumber(p), dialledPhoneLast4: p.slice(-4) } : {}),
      },
    });
    callIds.push(c.id);
  }
  async function seeker(p: string, over: Record<string, unknown> = {}) {
    const s = await prisma.jobSeeker.create({
      data: { code: `JS-B9-${tag}-${seekerIds.length}`, name: 'Seeker', phone: p, status: 'lead', phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', ...over },
    });
    seekerIds.push(s.id);
    return s;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(CeoScoreboardClock).useValue(clock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const [key, role] of [['CEO', 'ceo'], ['MGR', 'manager'], ['TL', 'team_lead'], ['CA', 'call_agent'], ['FIN', 'finance']]) await staff(key, role);

    // A: wrote from a Meta ad click AND rang (missed): "both"; an agent answered.
    who.A = phone();
    const aConv = await chat(who.A, DAY, '10:00', { at: at(DAY, '10:00') });
    await missed(who.A, DAY, '11:00');
    await staffReply(aConv.id, DAY, '10:30');
    // B: wrote, no ad; nobody answered: "WhatsApp".
    who.B = phone();
    await chat(who.B, DAY, '10:30');
    // C: only a missed call.
    who.C = phone();
    await missed(who.C, DAY, '10:40');
    // D: only a call we picked up.
    who.D = phone();
    await pickedUp(who.D, DAY, '10:50');
    // E: wrote the day before (no ad), the ad click only arrived on today's message: first reached us WITHOUT an ad; came before.
    who.E = phone();
    const eConv = await chat(who.E, BEFORE, '09:00');
    await prisma.whatsAppConversation.update({ where: { id: eConv.id }, data: { adSourceId: `ad-${tag}`, adAt: at(DAY, '09:30') } });
    await again(eConv.id, DAY, '09:30');
    // F: a job seeker made through a referral partner a long time ago, writes now; told the agent "walk_in"; paid in the day.
    who.F = phone();
    await chat(who.F, DAY, '13:00');
    const referral = await prisma.referral.create({ data: { code: `RF-B9-${tag}`, name: 'Partner', phone: phone() } });
    referralIds.push(referral.id);
    const fSeeker = await seeker(who.F, { referredById: referral.id, heardFrom: 'walk_in', createdAt: at(LONG_BEFORE, '10:00') });
    const pay = await prisma.payment.create({ data: { code: `PY-B9-${tag}`, amount: 49900, status: 'succeeded', type: 'activation', subjectType: 'job_seeker', subjectId: fSeeker.id, jobSeekerId: fSeeker.id, confirmedAt: at(DAY, '14:00') } as never });
    paymentIds.push(pay.id);
    // G: a shop a field agent visited long ago, writes now; a business record with no answer typed.
    who.G = phone();
    await chat(who.G, DAY, '11:30');
    const gBiz = await prisma.business.create({ data: { code: `BZ-B9-${tag}`, name: 'Shop G', phone: who.G, ownerName: 'Owner', verificationStatus: 'verified', createdAt: at(LONG_BEFORE, '12:00') } });
    businessIds.push(gBiz.id);
    const visit = await prisma.businessVisit.create({ data: { businessId: gBiz.id, staffId: ceoId, latitude: 12.9, longitude: 77.5, purpose: 'shop_visit', createdAt: at(LONG_BEFORE, '11:00') } });
    visitIds.push(visit.id);
    // H: made an account in the customer app long ago, writes now.
    who.H = phone();
    await chat(who.H, DAY, '12:30');
    const account = await prisma.customerAccount.create({ data: { phone: who.H, createdVia: 'phone', createdAt: at(LONG_BEFORE, '09:00') } });
    accountIds.push(account.id);
    // I: a call we picked up whose number cannot be read: one person, "picked-up only".
    await pickedUp(null, DAY, '15:00');
    // J: wrote on a chat that is on the day after: not in this day.
    await chat(phone(), '2031-06-11', '09:00');
    // K: a missed call the day before, a call we picked up in the day: came before; only the days chosen count, so "picked-up only".
    who.K = phone();
    await missed(who.K, BEFORE, '10:00');
    await pickedUp(who.K, DAY, '16:00');
  }, 120000);

  afterAll(async () => {
    await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
    await prisma.businessVisit.deleteMany({ where: { id: { in: visitIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: convIds } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.callbackTask.deleteMany({ where: { id: { in: taskIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: callIds } } });
    await prisma.customerAccount.deleteMany({ where: { id: { in: accountIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.referral.deleteMany({ where: { id: { in: referralIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const board = async () => (await get(`/ceo/scoreboard?from=${DAY}&to=${DAY}`, 'CEO').expect(200)).body;
  const list = async (query = '') => (await get(`/ceo/scoreboard/contacts?from=${DAY}&to=${DAY}${query}`, 'CEO').expect(200)).body;
  const byPhone = (rows: { phone: string | null }[], p: string) => rows.find((r) => r.phone === p);

  it('the Home number is the split: WhatsApp + call + both + picked-up-only = contacted, and the same people open as the list', async () => {
    const d = await board();
    // A, B, C, D, E, F, G, H, I (unreadable call) and K = 10 people; the chat on the next day is not.
    expect(d.leads).toBe(10);
    const s = d.contactSplit;
    expect(s.contacted).toBe(d.leads);
    expect(s.byChannel).toEqual({ whatsapp: 5, call: 1, both: 1, pickedUpOnly: 3 });
    expect(s.byChannel.whatsapp + s.byChannel.call + s.byChannel.both + s.byChannel.pickedUpOnly).toBe(s.contacted);
    expect((await list()).count).toBe(d.leads);
  });

  it('new or came before, and answered or waiting, each add up to contacted and agree with the old Home figures', async () => {
    const d = await board();
    const s = d.contactSplit;
    expect(s.novelty.new + s.novelty.cameBefore).toBe(s.contacted);
    expect(s.novelty.new).toBe(d.newLeads);
    expect(s.state.answered + s.state.waiting).toBe(s.contacted);
    expect(s.state.answered).toBe(d.leadsDetail.touched);
    expect(s.state.waiting).toBe(d.leadsDetail.notTouched);
    expect(s.novelty.cameBefore).toBe(2); // E wrote the day before, K rang the day before
  });

  it('every number on Home and Reports equals the length of the list it opens', async () => {
    const s = (await board()).contactSplit;
    const count = async (query: string) => (await list(query)).count;
    expect(await count('&channel=whatsapp')).toBe(s.byChannel.whatsapp);
    expect(await count('&channel=call')).toBe(s.byChannel.call);
    expect(await count('&channel=both')).toBe(s.byChannel.both);
    expect(await count('&channel=picked_up_only')).toBe(s.byChannel.pickedUpOnly);
    expect(await count('&novelty=new')).toBe(s.novelty.new);
    expect(await count('&novelty=came_before')).toBe(s.novelty.cameBefore);
    expect(await count('&state=answered')).toBe(s.state.answered);
    expect(await count('&state=waiting')).toBe(s.state.waiting);
    for (const r of s.firstReached) {
      expect(await count(`&reach=${r.reach}`)).toBe(r.contacted);
      expect(await count(`&reach=${r.reach}&step=registered`)).toBe(r.registered);
      expect(await count(`&reach=${r.reach}&step=paid`)).toBe(r.paid);
    }
    expect(CONTACT_CHANNELS).toHaveLength(4);
  });

  it('how they first reached us is measured: a Meta ad click on the first message, and the other six ways', async () => {
    const s = (await board()).contactSplit;
    const row = (reach: string) => s.firstReached.find((r: { reach: string }) => r.reach === reach);
    expect(s.firstReached.map((r: { reach: string }) => r.reach)).toEqual([...FIRST_REACH]);
    expect(s.firstReached.reduce((sum: number, r: { contacted: number }) => sum + r.contacted, 0)).toBe(s.contacted);
    expect(row('meta_ad')).toMatchObject({ contacted: 1 }); // A only: E's ad click arrived after its first message
    expect(row('whatsapp')).toMatchObject({ contacted: 2 }); // B and E
    expect(row('missed_call')).toMatchObject({ contacted: 2 }); // C and K
    expect(row('picked_up_call')).toMatchObject({ contacted: 2 }); // D and the unreadable call
    expect(row('customer_app')).toMatchObject({ contacted: 1 }); // H
    expect(row('field_visit')).toMatchObject({ contacted: 1, registered: 1 }); // G
    expect(row('referral_link')).toMatchObject({ contacted: 1, registered: 1, paid: 1 }); // F
    const ad = (await list('&reach=meta_ad')).people;
    expect(ad).toHaveLength(1);
    expect(byPhone(ad, who.A)).toBeTruthy();
  });

  it('the paid column is the old "closed" rule: contacted minus could-not-close', async () => {
    const d = await board();
    const paid = d.contactSplit.firstReached.reduce((sum: number, r: { paid: number }) => sum + r.paid, 0);
    expect(paid).toBe(d.leads - d.couldNotClose);
    expect(paid).toBe(1); // F
  });

  it('the list carries a row per person, with how they came, and nothing about rupees', async () => {
    const all = await list();
    const a = byPhone(all.people, who.A);
    expect(a).toMatchObject({ channel: 'both', isNew: true, answered: true, firstReach: 'meta_ad', record: null, told: TOLD_NO_RECORD, paid: false });
    const f = byPhone(all.people, who.F);
    expect(f).toMatchObject({ channel: 'whatsapp', firstReach: 'referral_link', paid: true, told: 'walk_in', kind: 'job_seeker', record: { type: 'job_seeker' } });
    const k = byPhone(all.people, who.K);
    expect(k).toMatchObject({ channel: 'picked_up_only', isNew: false });
    expect(all.people.filter((r: { phone: string | null }) => r.phone === null)).toHaveLength(1); // the call whose number cannot be read
    expect(JSON.stringify(all)).not.toMatch(/paise|amount|rupee/i);
  });

  it('is for the CEO only, and refuses a filter it does not know', async () => {
    for (const key of ['MGR', 'TL', 'CA', 'FIN']) await get(`/ceo/scoreboard/contacts?from=${DAY}&to=${DAY}`, key).expect(403);
    await get(`/ceo/scoreboard/contacts?from=${DAY}&to=${DAY}&channel=sms`, 'CEO').expect(400);
    await get(`/ceo/scoreboard/contacts?from=${DAY}&to=${DAY}&reach=tv`, 'CEO').expect(400);
  });
});
