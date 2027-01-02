import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { RuntimeSwitchClock } from './runtime-switch.clock';

class MovableClock {
  at = new Date();
  now(): Date {
    return this.at;
  }
}

/** Runtime switches (owner, 21 Dec 2026) over HTTP: list, change with a reason, roles, audit row, "mine". */
describe('Runtime switches', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const clock = new MovableClock();
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const staffIds: string[] = [];
  const ids: Record<string, string> = {};
  const codes: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const touched = ['outcome_gate', 'inbox_screen', 'flood_mode', 'inbox_assign', 'app_interviews', 'app_signup_code'];

  async function staff(key: string, role: string) {
    const row = await prisma.staff.create({
      data: {
        code: `RS-${key}-${tag}`,
        name: `RS ${key}`,
        email: `rs_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`,
        passwordHash: await bcrypt.hash('Runtime-Switch-1!', 4),
        role,
        status: 'active',
      },
    });
    staffIds.push(row.id);
    ids[key] = row.id;
    codes[key] = row.code;
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email });
  }
  const get = (path: string, key: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokens[key]}`);
  const put = (path: string, key: string, body: object = {}) => request(app.getHttpServer()).put(path).set('Authorization', `Bearer ${tokens[key]}`).send(body);
  /** Move the clock past the 15-second cache so a read sees the database. */
  const pastCache = () => {
    clock.at = new Date(clock.at.getTime() + 20_000);
  };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RuntimeSwitchClock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: touched } } });
    for (const [key, role] of [['CEO', 'ceo'], ['MGR', 'manager'], ['TL', 'team_lead'], ['AG', 'call_agent'], ['HR', 'hr'], ['FIN', 'finance']]) await staff(key, role);
  }, 120000);

  afterAll(async () => {
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: touched } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('lists every switch with its default for the CEO and a Manager; others are refused', async () => {
    const ceo = await get('/runtime-switches', 'CEO').expect(200);
    const keys = ceo.body.switches.map((s: { key: string }) => s.key);
    expect(keys).toEqual(['automatic_hits', 'outcome_gate', 'inbox_items', 'inbox_screen', 'inbox_assign', 'flood_mode', 'flood_texts', 'keep_in_line', 'registration_selfie_id', 'link_chat_only', 'auto_messages', 'old_form_bot', 'bot_one_message', 'all_chats_to', 'two_part_fee', 'terms_two_part', 'reach_rule', 'missed_calls_a_day', 'night_reply', 'pay_before_interview', 'app_jobs_and_people', 'app_upi_payment', 'app_signup_code', 'app_interviews', 'app_business_check', 'app_job_seekers_free', 'app_assistant', 'app_code_sign_in', 'app_pay_to_apply', 'app_blurred_photos', 'app_staged_permissions', 'app_blue_terms', 'app_calls', 'app_requests', 'sales_bot', 'sales_bot_waiting', 'sales_bot_follow_ups', 'sales_bot_cv', 'sales_bot_photos', 'sales_bot_reviews', 'sales_bot_learning', 'sales_bot_people']);
    const gate = ceo.body.switches.find((s: { key: string }) => s.key === 'outcome_gate');
    expect(gate).toMatchObject({ value: 'on', default: 'on', changedAt: null, changedBy: null });
    // Owner, 26 Dec 2026: the automatic hit rule is paused (off) until the CEO turns it on; only the CEO may change it.
    expect(ceo.body.switches.find((s: { key: string }) => s.key === 'automatic_hits')).toMatchObject({ value: 'off', default: 'off', changeableBy: ['ceo'] });
    await get('/runtime-switches', 'MGR').expect(200);
    for (const who of ['TL', 'AG', 'HR', 'FIN']) await get('/runtime-switches', who).expect(403);
  });

  it('the CEO changes a switch with a reason; it shows who and when; an audit row keeps before and after', async () => {
    await put('/runtime-switches/inbox_assign', 'CEO', { value: 'on' }).expect(400); // no reason
    await put('/runtime-switches/inbox_assign', 'CEO', { value: 'sometimes', reason: 'testing' }).expect(400);
    await put('/runtime-switches/inbox_assign', 'CEO', { value: 'on', reason: 'Try the new hand-out' }).expect(200);
    pastCache();
    const list = await get('/runtime-switches', 'CEO').expect(200);
    const row = list.body.switches.find((s: { key: string }) => s.key === 'inbox_assign');
    expect(row.value).toBe('on');
    expect(row.changedBy).toBe('RS CEO');
    expect(row.changedAt).toEqual(expect.any(String));
    const audit = await prisma.auditLog.findFirst({ where: { actorId: ids.CEO, action: 'runtime_switch.changed' }, orderBy: { createdAt: 'desc' } });
    expect(audit).not.toBeNull();
    expect(audit?.entityCode).toBe('inbox_assign');
    expect(audit?.reason).toBe('Try the new hand-out');
  });

  it('a Manager may change flood_mode only; Team Lead, agent, HR and Finance may change nothing; unknown and internal keys are 404', async () => {
    await put('/runtime-switches/flood_mode', 'MGR', { value: 'on', reason: 'Big day' }).expect(200);
    await put('/runtime-switches/inbox_assign', 'MGR', { value: 'off', reason: 'Big day' }).expect(403);
    for (const who of ['TL', 'AG', 'HR', 'FIN']) await put('/runtime-switches/flood_mode', who, { value: 'off', reason: 'nope' }).expect(403);
    await put('/runtime-switches/no_such_switch', 'CEO', { value: 'on', reason: 'nope' }).expect(404);
    await put('/runtime-switches/_cursor', 'CEO', { value: 'on', reason: 'nope' }).expect(404);
  });

  it('every signed-in staff member reads "mine"; inbox_screen can name codes', async () => {
    await put('/runtime-switches/inbox_screen', 'CEO', { value: codes.AG, reason: 'One agent first' }).expect(200);
    pastCache();
    const agent = await get('/runtime-switches/mine', 'AG').expect(200);
    // automaticHits: the automatic hit rule is paused by default (owner, 26 Dec 2026). idCheck (27 Dec 2026): the ID check step is off by default.
    expect(agent.body).toEqual({ outcomeGate: true, inboxScreen: true, floodMode: true, automaticHits: false, idCheck: false });
    const tl = await get('/runtime-switches/mine', 'TL').expect(200);
    expect(tl.body.inboxScreen).toBe(false);
    for (const who of ['CEO', 'MGR', 'HR', 'FIN']) await get('/runtime-switches/mine', who).expect(200);
    await put('/runtime-switches/outcome_gate', 'CEO', { value: 'off', reason: 'Switch the gate off' }).expect(200);
    pastCache();
    expect((await get('/runtime-switches/mine', 'AG')).body.outcomeGate).toBe(false);
    await request(app.getHttpServer()).get('/runtime-switches/mine').expect(401);
  });

  it('with PIN sign-in, paid interviews in the app wait for the sign-up code, and the code stays on while they are', async () => {
    const mode = process.env.CUSTOMER_SIGNIN_MODE;
    process.env.CUSTOMER_SIGNIN_MODE = 'pin';
    try {
      await put('/runtime-switches/app_interviews', 'CEO', { value: 'on', reason: 'Open the app' }).expect(409);
      await put('/runtime-switches/app_signup_code', 'CEO', { value: 'on', reason: 'Codes first' }).expect(200);
      await put('/runtime-switches/app_interviews', 'CEO', { value: 'on', reason: 'Open the app' }).expect(200);
      await put('/runtime-switches/app_signup_code', 'CEO', { value: 'off', reason: 'No more codes' }).expect(409);
      // Off is always possible: interviews first, then the code.
      await put('/runtime-switches/app_interviews', 'CEO', { value: 'off', reason: 'Close it' }).expect(200);
      await put('/runtime-switches/app_signup_code', 'CEO', { value: 'off', reason: 'No more codes' }).expect(200);
    } finally {
      if (mode === undefined) delete process.env.CUSTOMER_SIGNIN_MODE;
      else process.env.CUSTOMER_SIGNIN_MODE = mode;
    }
  });
});
