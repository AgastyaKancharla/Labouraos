import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RetentionService } from '../retention/retention.service';
import { CALLBACK_CLOSED_KEEP_DAYS, CALLBACK_OPEN_KEEP_DAYS, parseCallBackAt, parseCallbackNote } from './callback-lead.rules';

jest.setTimeout(120000);

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/**
 * "Call back later" leads (owner, 19 Dec 2026): someone gave half their details and said no or hung up. The agent keeps
 * what was typed with a time to call back. Only that agent reads or changes it; it is never a job seeker and never
 * counts as a registration; closed leads go after 7 days and forgotten open ones 30 days after their call-back time.
 */
describe('"Call back later" leads (call agent console)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = Date.now();
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  let n = 0;
  const phoneFor = () => `9${String(stamp + (n += 1)).slice(-9)}`;

  const make = async (role: string) => {
    const s = await prisma.staff.create({
      data: { code: `CB-${role.slice(0, 2)}-${stamp}-${staffIds.length}`, name: `Callback ${role} ${staffIds.length}`, email: `callback-${role}-${stamp}-${staffIds.length}@laboura.local`, passwordHash: 'x', role, status: 'active' },
    });
    staffIds.push(s.id);
    return s;
  };
  const as = (who: { id: string; role: string; code: string }) => `Bearer ${jwt.sign({ sub: who.id, role: who.role, code: who.code, email: null })}`;
  const http = () => request(app.getHttpServer());
  const inHours = (h: number) => new Date(Date.now() + h * HOUR).toISOString();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    await prisma.callbackLead.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } }).catch(() => undefined);
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } }).catch(() => undefined);
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('saves a half-filled form as a lead (only the number needed), never as a job seeker; lists mine soonest first', async () => {
    const agent = await make('call_agent');
    const phone = phoneFor();
    const created = await http().post('/callback-leads').set('Authorization', as(agent))
      .send({ kind: 'job_seeker', mobile: phone, name: '  Kavya Reddy ', note: 'At work, call after 6', callBackAt: inHours(3), data: { name: 'Kavya Reddy', mobile: phone, otpCode: '123456', selfie: 'data:image/png;base64,AAAA', place: { area: 'JP Nagar' } } })
      .expect(201);
    expect(created.body).toMatchObject({ kind: 'job_seeker', name: 'Kavya Reddy', phone: `+91${phone}`, note: 'At work, call after 6', status: 'open', overdue: false, registered: null });
    // Only what the form holds: no OTP code, no pictures.
    expect(created.body.data).toEqual({ name: 'Kavya Reddy', mobile: phone, place: { area: 'JP Nagar' } });
    // A lead is not a registration: no JobSeeker row anywhere.
    expect(await prisma.jobSeeker.count({ where: { phone: { in: [phone, `+91${phone}`] } } })).toBe(0);

    // Name is optional; an overdue one comes first.
    const late = await http().post('/callback-leads').set('Authorization', as(agent))
      .send({ kind: 'job_seeker', mobile: phoneFor(), callBackAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(), data: {} })
      .expect(201);
    expect(late.body).toMatchObject({ name: null, note: null, overdue: true });
    const list = await http().get('/callback-leads').set('Authorization', as(agent)).expect(200);
    expect(list.body.leads.map((l: { id: string }) => l.id)).toEqual([late.body.id, created.body.id]);

    // The number is the only thing required; a bad time or note is refused.
    const post = (body: Record<string, unknown>) => http().post('/callback-leads').set('Authorization', as(agent)).send({ kind: 'job_seeker', data: {}, callBackAt: inHours(1), mobile: phoneFor(), ...body });
    await post({ mobile: '' }).expect(400);
    await post({ mobile: '12345' }).expect(400);
    await post({ callBackAt: 'tomorrow' }).expect(400);
    await post({ callBackAt: new Date(Date.now() - 2 * DAY).toISOString() }).expect(400);
    await post({ callBackAt: new Date(Date.now() + 90 * DAY).toISOString() }).expect(400);
    await post({ note: 'x'.repeat(201) }).expect(400);
    await post({ kind: 'vacancy' }).expect(400);
    await post({ data: 'form' }).expect(400);
  });

  it('nobody else — another agent, Team Lead, Manager, CEO, field agent — can read or change my lead', async () => {
    const mine = await make('call_agent');
    const other = await make('call_agent');
    const lead = (await http().post('/callback-leads').set('Authorization', as(mine)).send({ kind: 'job_seeker', mobile: phoneFor(), name: 'Ravi', callBackAt: inHours(2), data: { name: 'Ravi' } }).expect(201)).body;
    expect((await http().get('/callback-leads').set('Authorization', as(other)).expect(200)).body.leads).toEqual([]);
    // callback lead update: another agent's lead is 404
    await http().patch(`/callback-leads/${lead.id}`).set('Authorization', as(other)).send({ note: 'mine now' }).expect(404);
    // callback lead done: another agent's lead is 404
    await http().post(`/callback-leads/${lead.id}/done`).set('Authorization', as(other)).send({}).expect(404);
    // callback lead drop: another agent's lead is 404
    await http().post(`/callback-leads/${lead.id}/drop`).set('Authorization', as(other)).expect(404);
    for (const role of ['team_lead', 'manager', 'ceo', 'field_agent', 'finance']) {
      const senior = await make(role);
      await http().get('/callback-leads').set('Authorization', as(senior)).expect(403);
      await http().post('/callback-leads').set('Authorization', as(senior)).send({ kind: 'job_seeker', mobile: phoneFor(), callBackAt: inHours(1), data: {} }).expect(403);
      await http().patch(`/callback-leads/${lead.id}`).set('Authorization', as(senior)).send({ note: 'x' }).expect(403);
      await http().post(`/callback-leads/${lead.id}/drop`).set('Authorization', as(senior)).expect(403);
    }
    await http().get('/callback-leads').expect(401);
    const row = await prisma.callbackLead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(row).toMatchObject({ status: 'open', note: null, staffId: mine.id });
  });

  it('reschedule and note, done with the job seeker it became, drop; closed leads leave the list and stay closed', async () => {
    const agent = await make('call_agent');
    const phone = phoneFor();
    const lead = (await http().post('/callback-leads').set('Authorization', as(agent)).send({ kind: 'job_seeker', mobile: phone, callBackAt: inHours(1), data: { name: '' } }).expect(201)).body;
    const at = inHours(20);
    const moved = await http().patch(`/callback-leads/${lead.id}`).set('Authorization', as(agent)).send({ callBackAt: at, note: 'Wife picks up' }).expect(200);
    expect(moved.body).toMatchObject({ id: lead.id, note: 'Wife picks up', callBackAt: at, status: 'open' });
    // Saving the resumed form again keeps one lead (no second one).
    const resaved = await http().patch(`/callback-leads/${lead.id}`).set('Authorization', as(agent)).send({ data: { name: 'Manju S', mobile: phone }, name: 'Manju S' }).expect(200);
    expect(resaved.body).toMatchObject({ name: 'Manju S', note: 'Wife picks up', data: { name: 'Manju S', mobile: phone } });
    await http().patch(`/callback-leads/${lead.id}`).set('Authorization', as(agent)).send({ callBackAt: 'soon' }).expect(400);

    // Registered since: the list says so (by number) and done stores the job seeker.
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-CB-${stamp}`, name: 'Manju S', phone: `+91${phone}`, minSalary: 1000000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '18:00', status: 'active' },
    });
    seekerIds.push(seeker.id);
    const listed = (await http().get('/callback-leads').set('Authorization', as(agent)).expect(200)).body.leads;
    expect(listed[0].registered).toEqual({ id: seeker.id, code: seeker.code });
    await http().post(`/callback-leads/${lead.id}/done`).set('Authorization', as(agent)).send({ jobSeekerId: 'no-such-seeker' }).expect(400);
    const done = await http().post(`/callback-leads/${lead.id}/done`).set('Authorization', as(agent)).send({ jobSeekerId: seeker.id }).expect(200);
    expect(done.body).toEqual({ id: lead.id, status: 'done', jobSeekerId: seeker.id });
    expect((await http().get('/callback-leads').set('Authorization', as(agent)).expect(200)).body.leads).toEqual([]);
    // A closed lead cannot be changed or closed again.
    await http().patch(`/callback-leads/${lead.id}`).set('Authorization', as(agent)).send({ note: 'again' }).expect(404);
    await http().post(`/callback-leads/${lead.id}/drop`).set('Authorization', as(agent)).expect(404);

    const other = (await http().post('/callback-leads').set('Authorization', as(agent)).send({ kind: 'job_seeker', mobile: phoneFor(), callBackAt: inHours(1), data: {} }).expect(201)).body;
    expect((await http().post(`/callback-leads/${other.id}/drop`).set('Authorization', as(agent)).expect(200)).body).toEqual({ id: other.id, status: 'dropped' });
    const rows = await prisma.callbackLead.findMany({ where: { staffId: agent.id }, orderBy: { createdAt: 'asc' } });
    expect(rows.map((r) => [r.status, Boolean(r.doneAt)])).toEqual([['done', true], ['dropped', true]]);

    // The audit log holds the lead id and the action, never the name, number, note or form.
    const audits = await prisma.auditLog.findMany({ where: { actorId: agent.id, entityType: 'callback_lead' } });
    expect(audits.map((a) => a.action).sort()).toEqual(['callback_lead.created', 'callback_lead.created', 'callback_lead.done', 'callback_lead.dropped', 'callback_lead.rescheduled', 'callback_lead.updated'].sort());
    const text = JSON.stringify(audits);
    expect(text).not.toContain(phone);
    expect(text).not.toContain('Manju');
    expect(text).not.toContain('Wife picks up');
  });

  it(`the nightly cleanup deletes closed leads after ${CALLBACK_CLOSED_KEEP_DAYS} days and forgotten open ones ${CALLBACK_OPEN_KEEP_DAYS} days after the call-back time`, async () => {
    const agent = await make('call_agent');
    const post = async (name: string) =>
      (await http().post('/callback-leads').set('Authorization', as(agent)).send({ kind: 'job_seeker', mobile: phoneFor(), name, callBackAt: inHours(1), data: {} }).expect(201)).body.id as string;
    const [oldDone, newDone, oldOpen, newOpen] = [await post('old done'), await post('new done'), await post('old open'), await post('new open')];
    await prisma.callbackLead.update({ where: { id: oldDone }, data: { status: 'done', doneAt: new Date(Date.now() - (CALLBACK_CLOSED_KEEP_DAYS + 1) * DAY) } });
    await prisma.callbackLead.update({ where: { id: newDone }, data: { status: 'dropped', doneAt: new Date(Date.now() - DAY) } });
    await prisma.callbackLead.update({ where: { id: oldOpen }, data: { callBackAt: new Date(Date.now() - (CALLBACK_OPEN_KEEP_DAYS + 1) * DAY) } });
    const dry = await app.get(RetentionService).runRetentionCleanup({ now: new Date(), dryRun: true });
    expect(dry.callbackLeadsDeleted).toBeGreaterThanOrEqual(2);
    expect(await prisma.callbackLead.count({ where: { staffId: agent.id } })).toBe(4);
    const run = await app.get(RetentionService).runRetentionCleanup({ now: new Date() });
    expect(run.callbackLeadsDeleted).toBeGreaterThanOrEqual(2);
    expect((await prisma.callbackLead.findMany({ where: { staffId: agent.id }, select: { id: true } })).map((r) => r.id).sort()).toEqual([newDone, newOpen].sort());
  });

  it('rules: the call-back time and the note', () => {
    const now = new Date('2026-12-19T06:00:00Z');
    expect(parseCallBackAt('2026-12-19T12:30:00.000Z', now)).toEqual(new Date('2026-12-19T12:30:00.000Z'));
    expect(parseCallBackAt('2026-12-19T05:55:00.000Z', now)).toEqual(new Date('2026-12-19T05:55:00.000Z'));
    expect(typeof parseCallBackAt('2026-12-19T05:00:00.000Z', now)).toBe('string');
    expect(typeof parseCallBackAt('2027-03-01T05:00:00.000Z', now)).toBe('string');
    expect(typeof parseCallBackAt(undefined, now)).toBe('string');
    expect(parseCallbackNote('  ')).toBeNull();
    expect(parseCallbackNote(' ok ')).toBe('ok');
    expect(parseCallbackNote(5)).toEqual({ error: 'The note must be text' });
  });
});
