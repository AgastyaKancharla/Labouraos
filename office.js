// The made-up server for the virtual phone: Laboura's own server code, with the outside world (WhatsApp, Google Maps, the bank)
// played by this file. Port 3000 is what the app talks to; port 4000 is "the office" for the test script.
process.chdir(process.env.SERVER_DIR);
const D = process.env.SERVER_DIR + '/dist/';
const M = process.env.SERVER_DIR + '/node_modules/';
const http = require('http');
// Nothing made up may leave this computer.
const realFetch = global.fetch;
global.fetch = (url, init) => (/^https?:\/\/(localhost|127\.0\.0\.1)/.test(String(url.url || url)) ? realFetch(url, init) : Promise.reject(new Error('no outside calls in the phone test')));
const { NestFactory } = require(M + '@nestjs/core');
const { AppModule } = require(D + 'app.module');
const { PrismaService } = require(D + 'common/prisma/prisma.service');
const { GlobalExceptionFilter } = require(D + 'common/observability/global-exception.filter');
const { AlertService } = require(D + 'common/observability/alert.service');
const { caseSensitiveHttpAdapter } = require(D + 'common/http/case-sensitive-routing');
const { RuntimeSwitchService } = require(D + 'common/runtime-switch/runtime-switch.service');
const { MapsLinkService } = require(D + 'modules/maps-link/maps-link.service');
const { PaymentService } = require(D + 'modules/payment/payment.service');
const { OTP_PROVIDER } = require(D + 'common/otp/otp.interface');
// The server as it is live today does not have these parts yet: then they are simply not there.
const may = (p) => { try { return require(p); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; return {}; } };
const { AppMeetingService } = may(D + 'modules/app-meeting/app-meeting.service');
const { AppShopCheckService } = may(D + 'modules/app-meeting/app-shop-check.service');
const HOUR = 3600000;
const codes = {};
let mode = 'normal';
const ten = (p) => String(p || '').replace(/\D/g, '').slice(-10);

(async () => {
  const app = await NestFactory.create(AppModule, caseSensitiveHttpAdapter(), { rawBody: true, logger: ['error', 'warn'] });
  app.useGlobalFilters(new GlobalExceptionFilter(app.get(AlertService)));
  app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => console.log(`${new Date().toISOString().slice(11, 19)} ${req.method} ${req.originalUrl.replace(/[?].*/, '')} ${res.statusCode} ${Date.now() - started}ms`));
    if (mode === 'down') return res.status(503).json({ message: 'down' });
    if (mode === 'nocode' && req.method === 'POST' && /\/auth\/pin\/code/.test(req.originalUrl)) return res.status(502).json({ statusCode: 502, code: 'CODE_NOT_DELIVERED', message: 'The code could not be sent' });
    if (mode === 'old' && /\/auth\/pin\/(code|check-code)/.test(req.originalUrl)) return res.status(404).json({ statusCode: 404, message: 'Cannot POST' });
    const send = res.json.bind(res);
    res.json = (body) => {
      if (body && body.testModeCode) { codes[ten(req.body && req.body.phone)] = body.testModeCode; codes.last = body.testModeCode; body = { ...body }; delete body.testModeCode; delete body.testModeBanner; }
      return send(body);
    };
    next();
  });
  const prisma = app.get(PrismaService);
  // Google Maps: three made-up shops, all at the same crossing in Jayanagar.
  const maps = app.get(MapsLinkService);
  const LAT = 12.9308, LNG = 77.5838;
  const shops = { green: 'Green Leaf Cafe', blue: 'Blue Door Bakery', far: 'Far Away Stores' };
  maps.placeSearchOn = () => true;
  maps.placesAutocomplete = async (_w, text) => ({ enabled: true, suggestions: Object.entries(shops).filter(([, n]) => n.toLowerCase().includes(String(text).toLowerCase().trim())).map(([placeId, name]) => ({ placeId, name, secondary: 'Jayanagar, Bengaluru' })) });
  maps.shopPlace = async (_w, i) => (shops[i.placeId] ? { key: 'place:' + i.placeId, latitude: i.placeId === 'far' ? LAT + 0.05 : LAT, longitude: LNG, name: shops[i.placeId], link: `https://www.google.com/maps/search/?api=1&query=${LAT},${LNG}` } : null);
  await app.listen(3000, '0.0.0.0');

  const ceo = await prisma.staff.findFirst({ where: { role: 'ceo' } });
  const setSwitch = (key, value) => app.get(RuntimeSwitchService).set({ id: ceo.id, role: 'ceo' }, key, value, 'virtual phone test');
  const who = async (phone) => {
    const account = await prisma.customerAccount.findFirst({ where: { phone: { endsWith: ten(phone) } }, include: { profiles: true } });
    return { account, seekerId: account?.profiles.find((p) => p.jobSeekerId)?.jobSeekerId, businessId: account?.profiles.find((p) => p.businessId)?.businessId };
  };
  // The fee and the GST as they will be on the live server: 15% and 18%.
  try { console.log('fees', JSON.stringify(await prisma.pricingPolicy.updateMany({ data: { placementFeePercent: 15, gstPercent: 18 } }))); } catch (e) { console.log('fees not set', String(e).slice(0, 300)); } // as on the live server
  let utr = Date.now() % 1e9;
  const acts = {
    code: async (q) => ({ code: codes[ten(q.phone)] ?? codes.last ?? null }),
    mode: async (q) => ({ mode: (mode = q.m) }),
    oldcodes: async () => { const p = app.get(OTP_PROVIDER); for (const r of p.records.values()) r.expiresAt = Date.now() - 1; return { old: p.records.size }; },
    resendnow: async () => { const p = app.get(OTP_PROVIDER); for (const r of p.records.values()) r.lastSentAt -= 60000; return {}; },
    /** An hour has gone by for the limits on codes and wrong PINs. */
    hourpassed: async () => ({ moved: await prisma.$executeRawUnsafe(`UPDATE "CustomerOtpAttempt" SET "createdAt" = "createdAt" - interval '2 hours'`) }),
    switch: async (q) => { await setSwitch(q.key, q.value); return q; },
    switches: async () => prisma.runtimeSwitch.findMany(),
    who: async (q) => {
      const w = await who(q.phone);
      return { ...w, seeker: w.seekerId ? await prisma.jobSeeker.findUnique({ where: { id: w.seekerId }, include: { trades: true } }) : null, business: w.businessId ? await prisma.business.findUnique({ where: { id: w.businessId }, include: { vacancies: true } }) : null };
    },
    /** Finance finds the money in the bank for every payment that waits. */
    money: async (q) => {
      const w = await who(q.phone);
      const due = await prisma.payment.findMany({ where: { status: { in: ['pending', 'processing', 'created'] }, OR: [w.businessId ? { businessId: w.businessId } : null, w.seekerId ? { jobSeekerId: w.seekerId } : null].filter(Boolean) } });
      const done = [];
      for (const p of due) {
        const credit = await app.get(PaymentService).recordManualBankCredit({ bankUtr: `99${++utr}`, amountPaise: p.expectedAmountPaise ?? p.amount, receivedAt: new Date().toISOString() }, ceo.id);
        await app.get(PaymentService).confirmPaymentWithBankCredit(p.id, credit.id, ceo.id);
        done.push({ id: p.id, purpose: p.purpose, amount: p.amount });
      }
      if (AppMeetingService) await app.get(AppMeetingService).sweep();
      return { done };
    },
    idok: async (q) => {
      const w = await who(q.phone);
      const row = await prisma.identityVerification.findFirst({ where: { jobSeekerId: w.seekerId }, orderBy: { createdAt: 'desc' } });
      const data = { status: 'verified', nameMatches: true, isAdult: true, verifiedAt: new Date() };
      if (row) await prisma.identityVerification.update({ where: { id: row.id }, data }); else await prisma.identityVerification.create({ data: { ...data, jobSeekerId: w.seekerId, method: 'aadhaar_qr', vendor: 'test' } });
      const s = await prisma.jobSeeker.findUnique({ where: { id: w.seekerId } });
      if (s.status === 'paid_waiting_id') await prisma.jobSeeker.update({ where: { id: s.id }, data: { status: 'active', guaranteeStartsAt: new Date() } });
      if (AppMeetingService) await app.get(AppMeetingService).sweep();
      return { had: row?.status ?? null };
    },
    /** The interview hour has come and gone. */
    later: async (q) => {
      const w = await who(q.phone);
      const ms = await prisma.appMeeting.findMany({ where: { interviewId: { not: null }, OR: [w.businessId ? { businessId: w.businessId } : null, w.seekerId ? { jobSeekerId: w.seekerId } : null].filter(Boolean) } });
      const r = await prisma.interview.updateMany({ where: { id: { in: ms.map((m) => m.interviewId) }, status: 'confirmed' }, data: { slotStartsAt: new Date(Date.now() - 2 * HOUR), slotEndsAt: new Date(Date.now() - HOUR) } });
      return { moved: r.count };
    },
    late: async (q) => {
      const w = await who(q.phone);
      const r = await prisma.appMeeting.updateMany({ where: { OR: [w.businessId ? { businessId: w.businessId } : null, w.seekerId ? { jobSeekerId: w.seekerId } : null].filter(Boolean), status: { in: ['waiting_seeker', 'accepted'] } }, data: { seekerAskedAt: new Date(Date.now() - 25 * HOUR), seekerPayBy: new Date(Date.now() - HOUR) } });
      if (AppMeetingService) await app.get(AppMeetingService).sweep();
      return { late: r.count };
    },
    sweep: async () => { if (AppMeetingService) await app.get(AppMeetingService).sweep(); await app.get(AppShopCheckService).tellResults(); return {}; },
    meetings: async () => ({ meetings: await prisma.appMeeting.findMany(), positions: await prisma.appPosition.findMany(), interests: await prisma.matchInterest.findMany() }),
    sql: async (q) => prisma.$queryRawUnsafe(q.q),
  };
  http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const act = acts[url.pathname.slice(1)];
    try {
      const out = act ? await act(Object.fromEntries(url.searchParams)) : Object.keys(acts);
      res.end(JSON.stringify(out, (_k, v) => (typeof v === 'bigint' ? Number(v) : v)));
    } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: String(e && e.message), stack: String(e && e.stack).slice(0, 900) })); }
  }).listen(4000);
  console.log('OFFICE READY');
})().catch((e) => { console.error('OFFICE FAILED', e); process.exit(1); });
