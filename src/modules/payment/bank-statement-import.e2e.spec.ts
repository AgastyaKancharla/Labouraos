import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

/** Bank statement upload (10 Dec 2026) against a real database. */
describe('bank statement upload', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`.slice(-8);
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  const utr = (n: number) => `77${stamp}${n}0`.slice(0, 12).padEnd(12, '0').replace(/.$/, String(n));
  const U1 = utr(1);
  const U2 = utr(2);
  const U3 = utr(3);
  const as = (k: string) => ({ Authorization: `Bearer ${tokens[k]}` });
  const server = () => app.getHttpServer();

  const csv = () =>
    [
      'Account statement',
      'Txn Date,Description,Chq/Ref No,Withdrawal Amt,Deposit Amt,Balance',
      `04/12/2026,"UPI/CR/${U1}/ASHA K/okaxis/Laboura",${U1},,499.00,1000.00`,
      `05/12/2026,UPI/DR/500000000001/Tea,500000000001,120.00,,880.00`,
      `06/12/2026,"UPI/CR/${U2}/RAVI/okaxis",${U2},,"1,499.50",2379.50`,
      `07/12/2026,Interest,,,10.00,2389.50`,
      `08/12/2026,"UPI/CR/${U1}/ASHA K/okaxis/again",${U1},,499.00,2888.50`,
    ].join('\n');

  async function make(role: string, key: string) {
    const staff = await prisma.staff.create({ data: { code: `BSI-${key}-${stamp}`, name: `BSI ${key}`, email: `bsi-${key}-${stamp}@laboura.local`, passwordHash: 'hash', role, status: 'active' } });
    staffIds.push(staff.id);
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role, code: staff.code });
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await make('finance', 'finance');
    await make('ceo', 'ceo');
    await make('manager', 'manager');
    await make('call_agent', 'agent');
  }, 120000);

  afterAll(async () => {
    await prisma.bankCredit.deleteMany({ where: { bankUtr: { in: [U1, U2, U3] } } });
    await prisma.bankDebit.deleteMany({ where: { bankUtr: '500000000001' } });
    await prisma.bankStatementUpload.deleteMany({ where: { uploadedByStaffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is for Finance and the CEO only', async () => {
    for (const key of ['manager', 'agent']) {
      expect((await request(server()).post('/payments/bank-credits/statement/preview').set(as(key)).send({ csv: csv() })).status).toBe(403);
      expect((await request(server()).post('/payments/bank-credits/statement/import').set(as(key)).send({ csv: csv() })).status).toBe(403);
    }
    expect((await request(server()).post('/payments/bank-credits/statement/preview').send({ csv: csv() })).status).toBe(401);
  });

  it('previews line by line without adding anything', async () => {
    const res = await request(server()).post('/payments/bank-credits/statement/preview').set(as('finance')).send({ csv: csv() });
    expect(res.status).toBe(200);
    expect(res.body.counts).toEqual({ new: 2, already_in_books: 0, repeated_in_file: 1, money_out: 1, money_out_already: 0, unreadable: 1 });
    expect(res.body.newTotalPaise).toBe(49900 + 149950);
    expect(res.body.rows.map((r: { line: number; status: string }) => [r.line, r.status])).toEqual([[3, 'new'], [4, 'money_out'], [5, 'new'], [6, 'unreadable'], [7, 'repeated_in_file']]);
    expect(await prisma.bankCredit.count({ where: { bankUtr: { in: [U1, U2] } } })).toBe(0);
  });

  it('adds the new credits through the usual path, audits the upload, and a second upload adds nothing', async () => {
    const res = await request(server()).post('/payments/bank-credits/statement/import').set(as('finance')).send({ csv: csv() });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ added: 2, matched: 0, failed: 0 });
    const credits = await prisma.bankCredit.findMany({ where: { bankUtr: { in: [U1, U2] } }, orderBy: { amountPaise: 'asc' } });
    expect(credits.map((c) => [c.bankUtr, c.amountPaise, c.source, c.status, c.receivedDateOnly])).toEqual([[U1, 49900, 'finance_manual', 'unmatched', true], [U2, 149950, 'finance_manual', 'unmatched', true]]);
    expect(credits[0].payerName).toBe('ASHA K');
    expect(await prisma.auditLog.count({ where: { action: 'bank_credit.recorded', entityCode: { in: [U1, U2] } } })).toBe(2);
    expect(await prisma.auditLog.count({ where: { action: 'bank_statement.imported' } })).toBeGreaterThanOrEqual(1);
    const again = await request(server()).post('/payments/bank-credits/statement/import').set(as('ceo')).send({ csv: csv() });
    expect(again.body).toMatchObject({ added: 0, failed: 0 });
    expect((await request(server()).post('/payments/bank-credits/statement/preview').set(as('ceo')).send({ csv: csv() })).body.counts).toMatchObject({ new: 0, already_in_books: 2 });
    expect(await prisma.bankCredit.count({ where: { bankUtr: { in: [U1, U2] } } })).toBe(2);
    // B08: the money-out line is kept once (it was skipped before), and the repeat keeps nothing more.
    expect(await prisma.bankDebit.count({ where: { bankUtr: '500000000001' } })).toBe(1);
    expect(again.body).toMatchObject({ newMoneyOut: 0 });
  });

  it('refuses an empty or unreadable file with a plain message', async () => {
    const empty = await request(server()).post('/payments/bank-credits/statement/preview').set(as('finance')).send({});
    expect(empty.status).toBe(400);
    const junk = await request(server()).post('/payments/bank-credits/statement/preview').set(as('finance')).send({ csv: 'hello,world\n1,2' });
    expect(junk.status).toBe(400);
    expect(junk.body.message).toMatch(/heading line/);
  });

  it('a line with a future date fails alone and the rest still go in', async () => {
    const future = ['Date,Narration,Credit', `04/12/2026,x ${U3},10.00`, `01/01/2099,y ${utr(4)},10.00`].join('\n');
    const res = await request(server()).post('/payments/bank-credits/statement/import').set(as('finance')).send({ csv: future });
    expect(res.body).toMatchObject({ added: 1, failed: 1 });
    await prisma.bankCredit.deleteMany({ where: { bankUtr: { in: [utr(4)] } } });
  });
});
