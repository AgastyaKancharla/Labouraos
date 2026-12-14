import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { inflateRawSync } from 'zlib';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { crc32 } from './ca-pack/zip-writer';

/** Reads a ZIP back (end-of-directory first), checking each CRC: proves the streamed file is a real ZIP. */
function readZip(buf: Buffer): Map<string, Buffer> {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const files = new Map<string, Buffer>();
  for (let i = 0; i < count; i += 1) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    const lh = offset + 30 + buf.readUInt16LE(offset + 26) + buf.readUInt16LE(offset + 28);
    const raw = buf.subarray(lh, lh + csize);
    const data = method === 8 ? inflateRawSync(raw) : raw;
    expect(crc32(data)).toBe(crc);
    files.set(name, data);
    p += 46 + nlen;
  }
  return files;
}

const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('CA month-end pack', () => {
  const MONTH = '2004-06';
  const tail = `${Date.now()}`.slice(-7);
  const PHONE = `+9197${tail}1`;
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  const paymentIds: string[] = [];
  const creditIds: string[] = [];
  let businessId = '';
  let seekerId = '';
  let partnerId = '';
  let vacancyId = '';
  let placementId = '';
  const INV_PL = `INV-CAP-${tail}-1`;
  const INV_FH = `INV-CAP-${tail}-2`;
  const server = () => app.getHttpServer();
  const as = (k: string) => ({ Authorization: `Bearer ${tokens[k]}` });
  const base = '/finance/ca-pack';
  const CSV_ROUTES = ['invoices-register.csv', 'receipts.csv', 'refunds.csv', 'payouts.csv'];

  async function staff(role: string) {
    const s = await prisma.staff.create({ data: { code: `CAP-${role}-${tail}`, name: `CAP ${role}`, email: `cap-${role}-${tail}@laboura.local`, passwordHash: 'hash', role, status: 'active' } });
    staffIds.push(s.id);
    tokens[role] = jwt.sign({ sub: s.id, email: s.email, role, code: s.code, teamLeadId: null });
  }
  async function pay(data: Record<string, unknown>) {
    const p = await prisma.payment.create({ data: { city: 'Bengaluru', subjectType: 'business', subjectId: businessId, status: 'succeeded', ...data } as never });
    paymentIds.push(p.id);
    return p;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const r of ['ceo', 'finance', 'manager', 'team_lead', 'call_agent']) await staff(r);
    const b = await prisma.business.create({ data: { code: `BZ-CAP-${tail}`, name: 'Cap Cafe', phone: PHONE, address: '12 MG Road', city: 'Bengaluru', gstNumber: '29ABCDE1234F1Z5' } });
    businessId = b.id;
    const seeker = await prisma.jobSeeker.create({ data: { code: `JS-CAP-${tail}`, name: 'Cap Seeker', phone: `+9198${tail}2`, phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'placed' } });
    seekerId = seeker.id;
    const v = await prisma.vacancy.create({ data: { code: `VC-CAP-${tail}`, businessId, tradeSkill: 'cook', headcount: 1, status: 'open', salaryMinPaise: 1500000, salaryMaxPaise: 2000000, salaryPeriod: 'monthly', shift: 'day', latitude: 12.93, longitude: 77.62 } });
    vacancyId = v.id;
    const pl = await prisma.placement.create({
      data: { code: `PL-CAP-${tail}`, vacancyId, jobSeekerId: seekerId, businessId, placementFee: 1000000, gstAmount: 180000, gstPercentAtCreation: 18, feePercentAtCreation: 15, agreedSalary: 6666700, status: 'active', paidAt: new Date('2004-06-10T06:00:00.000Z'), invoiceCode: INV_PL, invoiceFeePaise: 1000000, invoiceGstPaise: 180000 },
    });
    placementId = pl.id;
    const fee = await pay({ code: `PAY-CAP-${tail}-1`, type: 'placement_fee', amount: 1180000, placementId, businessId, confirmedAt: new Date('2004-06-10T06:00:00.000Z'), paidAt: new Date('2004-06-10T06:00:00.000Z'), bankUtr: `UTRCAP${tail}1` });
    const c1 = await prisma.bankCredit.create({ data: { bankUtr: `UTRCAP${tail}1`, amountPaise: 1180000, receivedAt: new Date('2004-06-10T05:55:00.000Z'), payerName: 'Cap Cafe', source: 'bank_feed', status: 'matched', matchedPaymentId: fee.id } });
    const c2 = await prisma.bankCredit.create({ data: { bankUtr: `UTRCAP${tail}2`, amountPaise: 12300, receivedAt: new Date('2004-06-12T05:55:00.000Z'), payerName: 'Someone', source: 'bank_feed', status: 'unmatched' } });
    creditIds.push(c1.id, c2.id);
    await pay({ code: `PAY-CAP-${tail}-2`, type: 'first_hire_fee', amount: 49900, businessId, invoiceCode: INV_FH, invoiceFeePaise: 49900, invoiceGstPaise: 0, confirmedAt: new Date('2004-06-15T06:00:00.000Z'), paidAt: new Date('2004-06-15T06:00:00.000Z') });
    await pay({ code: `PAY-CAP-${tail}-3`, type: 'refund', amount: 1000000, placementId, businessId, paidAt: new Date('2004-06-20T06:00:00.000Z'), bankUtr: `UTRCAP${tail}R` });
    const partner = await prisma.referral.create({ data: { code: `RF-CAP-${tail}`, name: 'Cap Partner', phone: `+9196${tail}3` } });
    partnerId = partner.id;
    await pay({ code: `PAY-CAP-${tail}-4`, type: 'referral_payout', amount: 20000, subjectType: 'referral', subjectId: partnerId, referralId: partnerId, businessId: undefined, paidAt: new Date('2004-06-21T06:00:00.000Z') });
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.bankCredit.deleteMany({ where: { id: { in: creditIds } } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: [...paymentIds, placementId] } } });
    await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
    await prisma.placement.deleteMany({ where: { id: { in: [placementId] } } });
    await prisma.vacancy.deleteMany({ where: { id: vacancyId } });
    await prisma.jobSeeker.deleteMany({ where: { id: seekerId } });
    await prisma.referral.deleteMany({ where: { id: partnerId } });
    await prisma.business.deleteMany({ where: { id: businessId } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const ROUTES = [...CSV_ROUTES, 'invoices.zip'];

  it.each(ROUTES)('%s: Manager, Team Lead and call agent are refused; no token is refused; a missing month is 400', async (route) => {
    for (const r of ['manager', 'team_lead', 'call_agent']) await request(server()).get(`${base}/${route}?month=${MONTH}`).set(as(r)).expect(403);
    await request(server()).get(`${base}/${route}?month=${MONTH}`).expect(401);
    await request(server()).get(`${base}/${route}`).set(as('finance')).expect(400);
    await request(server()).get(`${base}/${route}?month=June`).set(as('ceo')).expect(400);
  });

  it('invoices register: every kind of invoice with the CGST/SGST split, a total, the same invoices as the GSTR-1 data, and no phone number', async () => {
    const res = await request(server()).get(`${base}/invoices-register.csv?month=${MONTH}`).set(as('finance')).expect(200);
    expect(res.headers['content-disposition']).toContain('invoices-register-2004-06.csv');
    const text = res.text;
    expect(text).toContain(`${INV_PL},2004-06-10,Placement fee,BZ-CAP-${tail},Cap Cafe,29ABCDE1234F1Z5,B2B`);
    expect(text).toContain('10000.00,18,900.00,900.00,0.00,1800.00,11800.00');
    expect(text).toContain(`${INV_FH},2004-06-15,First hire`);
    expect(text).toMatch(/Total,.*10499\.00/);
    expect(text).not.toContain(PHONE);
    const gst = (await request(server()).get(`/finance/reports/gstr1.csv?month=${MONTH}`).set(as('ceo')).expect(200)).text;
    for (const inv of [INV_PL, INV_FH]) expect(gst).toContain(inv);
    await request(server()).get(`${base}/invoices-register.csv?month=${MONTH}`).set(as('ceo')).expect(200);
  });

  it('receipts: a payment matched to its bank credit, and a credit not matched yet', async () => {
    const text = (await request(server()).get(`${base}/receipts.csv?month=${MONTH}`).set(as('finance')).expect(200)).text;
    const line = text.split('\n').find((l) => l.includes(`PAY-CAP-${tail}-1`))!;
    expect(line).toContain(`UTRCAP${tail}1`);
    expect(line).toContain('Matched to a bank credit');
    expect(line).toContain('0.00');
    expect(text).toContain(`UTRCAP${tail}2`);
    expect(text).toContain('Bank credit not matched yet');
    expect(text).not.toContain(PHONE);
  });

  it('refunds: against the invoice, the fee and GST it covers, and the credit note position', async () => {
    const text = (await request(server()).get(`${base}/refunds.csv?month=${MONTH}`).set(as('finance')).expect(200)).text;
    const line = text.split('\n').find((l) => l.includes(`PAY-CAP-${tail}-3`))!;
    expect(line).toContain(`${INV_PL}`);
    expect(line).toContain('10000.00,10000.00,1800.00');
    expect(line).toContain('Not issued yet');
  });

  it('payouts: the referral payout paid in the month', async () => {
    const text = (await request(server()).get(`${base}/payouts.csv?month=${MONTH}`).set(as('ceo')).expect(200)).text;
    expect(text).toContain(`PAY-CAP-${tail}-4`);
    expect(text).toContain('Referral payout');
    expect(text).toContain(`RF-CAP-${tail}`);
    expect(text).not.toContain('Joining reward');
    expect(text).toContain('Total');
  });

  it('ZIP: one PDF per invoice plus the register, a real ZIP, no phone number, empty month still valid', async () => {
    const res = await request(server()).get(`${base}/invoices.zip?month=${MONTH}`).set(as('finance')).buffer(true).parse(binary).expect(200);
    expect(res.headers['content-type']).toContain('application/zip');
    expect(res.headers['content-disposition']).toContain('invoices-2004-06.zip');
    const files = readZip(res.body as Buffer);
    expect([...files.keys()].sort()).toEqual([`${INV_FH}.pdf`, `${INV_PL}.pdf`, 'invoices-register-2004-06.csv'].sort());
    const pdf = files.get(`${INV_PL}.pdf`)!;
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1')).toContain(INV_PL);
    expect(pdf.toString('latin1')).toContain('CGST 9%');
    for (const data of files.values()) expect(data.toString('latin1')).not.toContain(PHONE);
    const empty = await request(server()).get(`${base}/invoices.zip?month=2004-05`).set(as('ceo')).buffer(true).parse(binary).expect(200);
    expect([...readZip(empty.body as Buffer).keys()]).toEqual(['invoices-register-2004-05.csv']);
  });

  it('every download is audit-logged with who, which file, the month and the row count', async () => {
    const actor = await prisma.staff.findFirstOrThrow({ where: { code: `CAP-finance-${tail}` } });
    const rows = await prisma.auditLog.findMany({ where: { actorId: actor.id, action: 'finance.ca_pack_downloaded' } });
    const files = rows.map((r) => (r.after as { file: string }).file);
    for (const f of ['invoices-register', 'receipts', 'refunds', 'invoices-zip']) expect(files).toContain(f);
    const zip = rows.find((r) => (r.after as { file: string }).file === 'invoices-zip')!;
    expect(zip.after).toMatchObject({ month: MONTH, rows: 2 });
    // A refused request leaves no row.
    const manager = await prisma.staff.findFirstOrThrow({ where: { code: `CAP-manager-${tail}` } });
    expect(await prisma.auditLog.count({ where: { actorId: manager.id, action: 'finance.ca_pack_downloaded' } })).toBe(0);
  });
});
