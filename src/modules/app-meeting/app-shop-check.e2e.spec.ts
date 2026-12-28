import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerTokenService } from '../../common/customer-auth/customer-token.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { FollowUpService } from '../follow-up/follow-up.service';
import { MapsLinkService } from '../maps-link/maps-link.service';
import { AppShopCheckService } from './app-shop-check.service';

// These cases follow the rule with the business check on. The rule with it off (the default since
// 27 Dec 2026) is covered in business/no-business-check*.spec.ts.
process.env.BUSINESS_CHECK_REQUIRED = 'on';

jest.setTimeout(120000);

const API = '/customer-api/v1';
const SWITCHES = ['app_jobs_and_people', 'app_interviews', 'app_business_check'];
const SESSION = '3f0c1a52-6c1e-4d8a-9a53-0b6d5f1c2e77';
/** A shop in Jayanagar; 0.001 degrees north is about 111 m, 0.01 about 1.1 km. */
const LAT = 12.9308;
const LNG = 77.5838;

/** The shop check of a business in the Laboura app: the app passes a shop by itself, and only the rest is a call for staff. */
describe('Laboura app: shop check (API and database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tokens: CustomerTokenService;
  const stamp = String(Date.now()).slice(-8);
  let agentId = '';
  let ceoId = '';
  let count = 0;
  const businessIds: string[] = [];
  const accountIds: string[] = [];
  const http = () => request(app.getHttpServer());

  interface Owner { bearer: string; profile: string; account: string; businessId: string; code: string }

  async function owner(options: { job?: boolean; name?: string; role?: string } = {}): Promise<Owner> {
    count += 1;
    const phone = `+9173${stamp.slice(-6)}${String(count).padStart(2, '0')}`;
    const code = `BZ-SC${stamp}${count}`;
    const business = await prisma.business.create({
      data: { code, name: options.name ?? `Shop ${stamp} ${count}`, phone, ownerName: 'Owner', verificationStatus: 'lead', leadChannel: 'customer_app', locality: 'Jayanagar', address: '1 Test Street', accountAgentId: agentId },
    });
    businessIds.push(business.id);
    if (options.job !== false) {
      await prisma.vacancy.create({ data: { code: `VC-SC${stamp}${count}`, businessId: business.id, tradeSkill: 'Cook', status: 'open', locality: 'Jayanagar', salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly' } });
    }
    const account = await prisma.customerAccount.create({ data: { phone, phoneVerifiedAt: new Date(), createdVia: 'phone' } });
    accountIds.push(account.id);
    const session = await prisma.customerSession.create({
      data: { accountId: account.id, refreshTokenHash: tokens.hashRefreshToken(`shop-${stamp}-${count}`), signedInWith: 'phone', expiresAt: new Date(Date.now() + 86_400_000) },
    });
    const profile = await prisma.customerProfile.create({ data: { accountId: account.id, kind: 'business', role: options.role ?? 'owner', businessId: business.id, linkedVia: 'phone_match' } });
    return { bearer: `Bearer ${tokens.signAccess(account.id, session.id).accessToken}`, profile: profile.id, account: account.id, businessId: business.id, code };
  }

  const path = (o: Owner) => `${API}/me/profiles/${o.profile}/shop-check`;
  const state = async (o: Owner) => (await http().get(path(o)).set('Authorization', o.bearer).expect(200)).body;
  /** A tiny JPEG, different every time (the same picture twice is refused). */
  const jpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]), Buffer.from(`${stamp}-${Math.random()}`), Buffer.from([0xff, 0xd9])]);
  const send = (o: Owner, fields: Record<string, string>) => {
    const req = http().post(path(o)).set('Authorization', o.bearer).attach('photo', jpeg(), 'shop.jpg').field('captureSource', 'live_camera').field('sessionToken', SESSION);
    for (const [key, value] of Object.entries(fields)) void req.field(key, value);
    return req;
  };
  const prove = (o: Owner, body: Record<string, string>) => http().post(`${path(o)}/proof`).set('Authorization', o.bearer).send(body);
  const at = (metresNorth: number) => ({ latitude: String(LAT + metresNorth / 111_195), longitude: String(LNG), accuracyMeters: '12' });
  const business = (o: Owner) => prisma.business.findUniqueOrThrow({ where: { id: o.businessId } });
  const tasks = (o: Owner) => prisma.followUpTask.findMany({ where: { kind: 'app_shop_check', subjectId: o.businessId } });

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0);
    prisma = app.get(PrismaService);
    tokens = app.get(CustomerTokenService);
    // Google is never called in a test: every place id stands at the shop.
    jest.spyOn(app.get(MapsLinkService), 'shopPlace').mockImplementation(async (_who, input) =>
      typeof input.placeId === 'string' ? { key: `place:${input.placeId}`, latitude: LAT, longitude: LNG, name: 'Green Leaf Café', link: `https://www.google.com/maps/search/?api=1&query=${LAT},${LNG}&query_place_id=${input.placeId}` } : null);
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: SWITCHES } } });
    agentId = (await prisma.staff.create({ data: { code: `SC-CA-${stamp}`, name: 'Shop Agent', email: `sc-ca-${stamp}@laboura.local`, passwordHash: 'hash', role: 'call_agent', status: 'active' } })).id;
    ceoId = (await prisma.staff.create({ data: { code: `SC-CEO-${stamp}`, name: 'Shop CEO', email: `sc-ceo-${stamp}@laboura.local`, passwordHash: 'hash', role: 'ceo', status: 'active' } })).id;
  });

  afterAll(async () => {
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: SWITCHES } } });
    await prisma.callRecord.deleteMany({ where: { subjectId: { in: businessIds } } });
    await prisma.followUpTask.deleteMany({ where: { subjectId: { in: businessIds } } });
    await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: businessIds } } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: businessIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: [ceoId, agentId, ...accountIds.map((id) => `customer:${id}`)] } } });
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: [...businessIds, ...accountIds] } } });
    await prisma.customerAccount.deleteMany({ where: { id: { in: accountIds } } });
    await prisma.businessAgreement.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: [agentId, ceoId] } } }).catch(() => undefined);
    await app.close();
  });

  it('off by default', async () => {
    const o = await owner();
    expect((await http().get(path(o)).set('Authorization', o.bearer).expect(404)).body.code).toBe('FEATURE_OFF');
    const switches = app.get(RuntimeSwitchService);
    for (const key of ['app_jobs_and_people', 'app_interviews']) await switches.set({ id: ceoId, role: 'ceo' }, key, 'on', 'testing the shop check');
  });

  it('is asked at the first job, not before', async () => {
    const o = await owner({ job: false });
    expect(await state(o)).toMatchObject({ state: 'photo', asked: false, reason: null });
    await prisma.vacancy.create({ data: { code: `VC-SC${stamp}F`, businessId: o.businessId, tradeSkill: 'Cook', status: 'open' } });
    expect(await state(o)).toMatchObject({ state: 'photo', asked: true, canDo: true });
  });

  it('a photo at the shop: the app passes it, nobody gets a task, and a second job asks nothing', async () => {
    const o = await owner();
    expect((await send(o, { placeId: `pass-${stamp}`, placeName: 'Green Leaf Café', ...at(80) }).expect(200)).body).toMatchObject({ state: 'proof', placeName: 'Green Leaf Café', hasPhoto: true, proof: null });
    expect(await business(o)).toMatchObject({ appCheckStatus: 'passed', appCheckedByStaffId: null, verificationStatus: 'lead', mapsPlaceKey: `place:pass-${stamp}` });
    expect(await tasks(o)).toHaveLength(0);
    await prisma.vacancy.create({ data: { code: `VC-SC${stamp}S`, businessId: o.businessId, tradeSkill: 'Cleaner', status: 'open' } });
    // One proof of the business is still asked; a wrong number is refused.
    expect((await prove(o, { kind: 'gst', number: '29ABCDE1234F1Z0' }).expect(400)).body.code).toBe('VALIDATION_FAILED');
    expect((await prove(o, { kind: 'shop_licence', number: `SE/${stamp}/1` }).expect(200)).body).toMatchObject({ state: 'done', proof: { kind: 'shop_licence' } });
    expect(await business(o)).toMatchObject({ documentsStatus: 'documented', shopEstablishmentNumber: `SE/${stamp}/1` });
    expect(await state(o)).toMatchObject({ state: 'done', asked: false });
    expect((await send(o, { placeId: `pass-${stamp}`, ...at(80) }).expect(409)).body.code).toBe('NOT_ALLOWED');
  });

  it('too far, or no location: take it again; after three tries staff call, and a good photo still closes that call', async () => {
    const o = await owner();
    const place = { placeId: `far-${stamp}` };
    expect((await send(o, { ...place, ...at(1200) }).expect(200)).body).toMatchObject({ state: 'photo', reason: 'too_far' });
    expect((await send(o, { ...place, locationStatus: 'refused' }).expect(200)).body).toMatchObject({ state: 'photo', reason: 'no_location' });
    expect(await tasks(o)).toHaveLength(0);
    // The phone only knows the place to within 900 m: that proves nothing either.
    expect((await send(o, { ...place, ...at(10), accuracyMeters: '900' }).expect(200)).body).toMatchObject({ state: 'call', reason: 'no_location' });
    const [task] = await tasks(o);
    expect(task).toMatchObject({ status: 'pending', assignedStaffId: agentId, subjectType: 'business' });
    expect(task!.notes).not.toMatch(new RegExp(`Shop ${stamp}|\\+?9173`));
    expect((await send(o, { ...place, ...at(20) }).expect(200)).body.state).toBe('proof');
    // A live photo of the paper is a proof too.
    expect((await http().post(`${path(o)}/proof`).set('Authorization', o.bearer).attach('photo', jpeg(), 'paper.jpg').field('captureSource', 'live_camera').field('kind', 'trade_licence').expect(200)).body).toMatchObject({ state: 'done', proof: { kind: 'trade_licence', last4: null } });
    expect((await tasks(o))[0]).toMatchObject({ status: 'done', answer: 'shop_ok' });
  });

  it('the same place twice goes to staff; another shop in the same building does not', async () => {
    const [first, copy, neighbour] = [await owner(), await owner(), await owner()];
    await send(first, { placeId: `mall-a-${stamp}`, ...at(5) }).expect(200);
    expect((await send(copy, { placeId: `mall-a-${stamp}`, ...at(6) }).expect(200)).body).toMatchObject({ state: 'call', reason: 'same_shop' });
    expect((await tasks(copy))[0]!.notes).toContain(first.code);
    expect((await send(neighbour, { placeId: `mall-b-${stamp}`, ...at(7) }).expect(200)).body.state).toBe('proof');
    // The licence of another shop is not his: a person looks.
    await prove(first, { kind: 'trade_licence', number: `TL-${stamp}` }).expect(200);
    expect((await prove(neighbour, { kind: 'trade_licence', number: `tl-${stamp}` }).expect(200)).body).toMatchObject({ state: 'call', reason: 'same_shop' });
  });

  it('no Google Maps place: one call, and staff\'s yes passes it', async () => {
    const o = await owner();
    expect((await send(o, { ...at(0) }).expect(400)).body.code).toBe('VALIDATION_FAILED');
    const asked = (await http().post(`${path(o)}/call`).set('Authorization', o.bearer).expect(200)).body;
    expect(asked).toMatchObject({ state: 'call', reason: 'no_place', calls: { days: 'mon_sat', from: '09:00', to: '19:00' } });
    await http().post(`${path(o)}/call`).set('Authorization', o.bearer).expect(200);
    expect(await tasks(o)).toHaveLength(1);
    await answer(o, 'shop_ok');
    expect(await state(o)).toMatchObject({ state: 'done' });
    expect(await business(o)).toMatchObject({ appCheckStatus: 'passed', appCheckedByStaffId: agentId });
  });

  it('not on Google Maps: the photo is kept for his card and staff call; no paper at all is one call too', async () => {
    const o = await owner();
    expect((await send(o, { noPlace: 'true', ...at(3) }).expect(200)).body).toMatchObject({ state: 'call', reason: 'no_place', hasPhoto: true });
    const bare = await owner();
    expect((await send(bare, { placeId: `bare-${stamp}`, ...at(2) }).expect(200)).body.state).toBe('proof');
    expect((await http().post(`${path(bare)}/call`).set('Authorization', bare.bearer).expect(200)).body).toMatchObject({ state: 'call', reason: 'no_proof' });
    await answer(bare, 'shop_ok');
    expect((await state(bare)).state).toBe('done');
  });

  it('staff say no: it needs a reason, the business stays out, and it is told once', async () => {
    const o = await owner();
    await http().post(`${path(o)}/call`).set('Authorization', o.bearer).expect(200);
    await expect(answer(o, 'shop_not_ok', '')).rejects.toThrow('why this shop is not OK');
    await answer(o, 'shop_not_ok', 'Nobody there knows the owner');
    expect(await state(o)).toMatchObject({ state: 'failed' });
    expect((await send(o, { placeId: `no-${stamp}`, ...at(0) }).expect(409)).body.code).toBe('NOT_ALLOWED');
    await app.get(AppShopCheckService).tellResults();
    await app.get(AppShopCheckService).tellResults();
    expect(await prisma.customerInboxMessage.count({ where: { accountId: o.account, kind: 'shop_check_not_ok' } })).toBe(1);
  });

  it('only the owner does it, and a gallery picture is refused', async () => {
    const manager = await owner({ role: 'manager' });
    expect(await state(manager)).toMatchObject({ canDo: false });
    await send(manager, { placeId: `mgr-${stamp}`, ...at(0) }).expect(403);
    const o = await owner();
    await http().post(path(o)).set('Authorization', o.bearer).attach('photo', jpeg(), 'shop.jpg').field('captureSource', 'gallery').field('placeId', `gal-${stamp}`).expect(400);
    expect(await business(o)).toMatchObject({ appCheckStatus: null, mapsPlaceKey: null });
  });

  async function answer(o: Owner, value: string, notes?: string) {
    const [task] = await tasks(o);
    count += 1;
    const call = await prisma.callRecord.create({
      data: {
        code: `CR-SC${stamp}${count}`, provider: 'mock', providerCallId: `sc-${stamp}-${count}`, providerStatus: 'completed', direction: 'outbound',
        subjectType: 'business', subjectId: o.businessId, purpose: 'follow_up', staffId: agentId, answered: true, startedAt: new Date(), answeredAt: new Date(),
      },
    });
    return app.get(FollowUpService).completeTask(task!.id, { callRecordId: call.id, answer: value, notes } as never, agentId);
  }

  describe('with the business check off (the default)', () => {
    beforeAll(() => { process.env.BUSINESS_CHECK_REQUIRED = 'off'; });
    afterAll(() => { process.env.BUSINESS_CHECK_REQUIRED = 'on'; });

    it('nothing given is never "done": photo, then proof, then done, and no staff member gets a task', async () => {
      const o = await owner();
      expect(await state(o)).toMatchObject({ state: 'photo', hasPhoto: false, proof: null, holds: false, asked: false });
      expect((await send(o, { placeId: `off-${stamp}`, ...at(2000) }).expect((r) => expect([200, 201]).toContain(r.status))).body).toMatchObject({ state: 'proof', hasPhoto: true });
      expect((await business(o)).appCheckReason).toBe('too_far');
      expect((await prove(o, { kind: 'trade_licence', number: `TL${stamp}9` })).body).toMatchObject({ state: 'done', proof: { kind: 'trade_licence' } });
      expect(await tasks(o)).toHaveLength(0);
    });

    it('not on Google Maps: the photo is enough; a call comes only when he asks for it', async () => {
      const o = await owner();
      expect((await send(o, { noPlace: 'true', ...at(0) })).body).toMatchObject({ state: 'proof', hasPhoto: true });
      expect(await tasks(o)).toHaveLength(0);
      expect((await http().post(`${path(o)}/call`).set('Authorization', o.bearer)).body.state).toBe('call');
      expect(await tasks(o)).toHaveLength(1);
      expect((await prove(o, { kind: 'trade_licence', number: `TL${stamp}8` })).body.state).toBe('done');
    });
  });
});
