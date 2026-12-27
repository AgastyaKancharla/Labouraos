import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { auSamplePdf, SAMPLE_ACCOUNT, upiCredit, type SampleLine } from '../../test-support/au-statement-sample';
import { makePdf } from '../../test-support/statement-pdf';

/**
 * The AU statement PDF as downloaded (owner, 28 Dec 2026, money build 2), against a real database. The sample is made up in the real
 * layout: invented numbers, invented UTRs, an invented account. Nothing here is a real bank line.
 */
describe('bank statement upload: the AU PDF with no hand work (B08)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const six = `${Date.now()}`.slice(-6);
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const paymentIds: string[] = [];
  const phones: string[] = [];
  const tokens: Record<string, string> = {};
  /** A 12-digit UTR unique to this run. */
  const U = (n: number) => `9${six}${String(n).padStart(5, '0')}`;
  const as = (k: string) => ({ Authorization: `Bearer ${tokens[k]}` });
  const server = () => app.getHttpServer();
  const allUtrs = () => Array.from({ length: 60 }, (_, i) => U(i));

  const FIRST: SampleLine[] = [
    upiCredit('01 Dec 2026', U(1), 9_900, 'PhonePe'),
    upiCredit('01 Dec 2026', U(2), 9_900, 'Google Pay'),
    { date: '02 Dec 2026', narration: `UPI/CR/${U(3)}/MEENA K/ICIC/${SAMPLE_ACCOUNT}/UPI`, reference: U(3), creditPaise: 49_900 },
    { date: '02 Dec 2026', narration: `UPI/DR/${U(4)}/RAVI T/CNRB/${SAMPLE_ACCOUNT}/Payment from PhonePe`, reference: U(4), debitPaise: 9_900 },
    { date: '03 Dec 2026', narration: `Debit Card Fee FY26-27 XX${six.slice(0, 4)}`, reference: `99${six}${six}${six}0`, debitPaise: 4_118 },
    upiCredit('03 Dec 2026', U(5), 9_900, 'Paytm'),
  ];
  const pdfOf = (lines: SampleLine[], from: string, to: string, extra: Record<string, unknown> = {}) => auSamplePdf({ openingPaise: 100_000, periodFrom: from, periodTo: to, lines, ...extra }).pdf;
  const send = (path: string, who: string, pdf: Buffer, fields: Record<string, string> = {}) => {
    let r = request(server()).post(path).set(as(who)).attach('file', pdf, { filename: 'statement.pdf', contentType: 'application/pdf' });
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    return r;
  };
  const PREVIEW = '/payments/bank-credits/statement/preview';
  const IMPORT = '/payments/bank-credits/statement/import';

  async function make(role: string, key: string) {
    const staff = await prisma.staff.create({ data: { code: `BSP-${key}-${six}`, name: `BSP ${key}`, email: `bsp-${key}-${six}@laboura.local`, passwordHash: 'hash', role, status: 'active' } });
    staffIds.push(staff.id);
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role, code: staff.code });
    return staff;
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
    // Earlier uploads left by other specs would make days look missing here.
    await prisma.bankStatementUpload.deleteMany({});
  }, 120000);

  afterAll(async () => {
    try {
      const credits = await prisma.bankCredit.findMany({ where: { bankUtr: { in: allUtrs() } }, select: { id: true } });
      await prisma.reviewFlag.deleteMany({ where: { subjectId: { in: [...paymentIds, ...seekerIds, ...credits.map((c) => c.id)] } } });
      await prisma.paymentProof.deleteMany({ where: { subjectId: { in: seekerIds } } });
      await prisma.bankCredit.updateMany({ where: { bankUtr: { in: allUtrs() } }, data: { matchedPaymentId: null } });
      await prisma.statusHistory.deleteMany({ where: { subjectId: { in: [...seekerIds, ...paymentIds] } } });
      await prisma.bankCredit.deleteMany({ where: { bankUtr: { in: allUtrs() } } });
      const uploads = await prisma.bankStatementUpload.findMany({ where: { uploadedByStaffId: { in: staffIds } }, select: { id: true } });
      await prisma.bankDebit.deleteMany({ where: { uploadId: { in: uploads.map((u) => u.id) } } });
      await prisma.bankStatementUpload.deleteMany({ where: { uploadedByStaffId: { in: staffIds } } });
      await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: [...allUtrs(), ...paymentIds] } }] } });
      await prisma.messageLog.deleteMany({ where: { subjectId: { in: seekerIds } } });
      await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
      await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
      await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    } finally {
      if (app) await app.close();
    }
  });

  it('is for Finance and the CEO only (a Manager and an agent are refused, and so is a call with no sign-in)', async () => {
    const pdf = pdfOf(FIRST, '01 Dec 2026', '03 Dec 2026');
    for (const key of ['manager', 'agent']) {
      expect((await send(PREVIEW, key, pdf)).status).toBe(403);
      expect((await send(IMPORT, key, pdf)).status).toBe(403);
      expect((await request(server()).get('/finance/bank/statements').set(as(key))).status).toBe(403);
    }
    expect((await request(server()).post(PREVIEW).attach('file', pdf, 'statement.pdf')).status).toBe(401);
    expect((await request(server()).get('/finance/bank/statements')).status).toBe(401);
  });

  it('previews the PDF line by line without adding anything, with the balance check in words', async () => {
    const res = await send(PREVIEW, 'finance', pdfOf(FIRST, '01 Dec 2026', '03 Dec 2026')).expect(200);
    expect(res.body.counts).toEqual({ new: 4, already_in_books: 0, repeated_in_file: 0, money_out: 2, money_out_already: 0, unreadable: 0 });
    expect(res.body.newTotalPaise).toBe(9_900 * 3 + 49_900);
    expect(res.body.statement).toMatchObject({ fileKind: 'pdf', fromDay: '2026-12-01', toDay: '2026-12-03', openingPaise: 100_000, creditsPaise: 79_600, debitsPaise: 14_018, missingDays: [] });
    expect(res.body.statement.balance).toMatchObject({ status: 'ok', differencePaise: 0 });
    expect(res.body.statement.balance.words).toMatch(/^Balance check passed/);
    expect(await prisma.bankCredit.count({ where: { bankUtr: { in: allUtrs() } } })).toBe(0);
    expect(await prisma.bankDebit.count({ where: { bankUtr: { in: allUtrs() } } })).toBe(0);
  });

  it('adds the lines: LABOURA is not the payer, the app has its own field, money out is kept, and a payment proof links by UTR + amount', async () => {
    // A job seeker whose ₹99 request waits, and who gave the UTR of the first line (a payment proof from build 1).
    const agent = await prisma.staff.findFirstOrThrow({ where: { code: `BSP-agent-${six}` } });
    const phone = `+9173${six}01`;
    phones.push(phone);
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-BSP-${six}`, name: 'Statement Seeker', phone, status: 'lead', city: 'Bengaluru', phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: agent.id },
    });
    seekerIds.push(seeker.id);
    const code = `PAY-9${six}A`;
    const payment = await prisma.payment.create({
      data: { code, type: 'activation', status: 'pending', amount: 9_900, expectedAmountPaise: 9_900, method: 'upi_direct', upiReference: `${code}-abcd1234`, subjectType: 'job_seeker', subjectId: seeker.id, jobSeekerId: seeker.id, createdAt: new Date(Date.now() - 20 * 60_000) },
    });
    paymentIds.push(payment.id);
    await prisma.paymentProof.create({ data: { subjectType: 'job_seeker', subjectId: seeker.id, utr: U(1), utrLast4: U(1).slice(-4), amountPaise: 9_900, source: 'agent_form', status: 'hint' } });

    const res = await send(IMPORT, 'finance', pdfOf(FIRST, '01 Dec 2026', '03 Dec 2026')).expect(200);
    expect(res.body).toMatchObject({ lines: 6, newCredits: 4, linkedByThemselves: 1, stillWaiting: 3, newMoneyOut: 2, unreadable: 0, added: 4, matched: 1, failed: 0 });
    // The answer in words.
    expect(res.body.summary).toBe('6 lines: 4 new, 1 linked by themselves, 3 still waiting (2 money out kept)');
    expect(res.body.statement.balance.status).toBe('ok');

    const credits = await prisma.bankCredit.findMany({ where: { bankUtr: { in: [U(1), U(2), U(3), U(5)] } }, orderBy: { bankUtr: 'asc' } });
    expect(credits.map((c) => [c.bankUtr.slice(-1), c.amountPaise, c.payerName, c.paidViaApp, c.remark, c.status, c.source])).toEqual([
      ['1', 9_900, null, 'PhonePe', 'Paid via PhonePe', 'matched', 'finance_manual'],
      ['2', 9_900, null, 'Google Pay', 'Paid via Google Pay', 'unmatched', 'finance_manual'],
      // A real payer keeps their name; the long number in the note is hidden.
      ['3', 49_900, 'MEENA K', null, expect.stringContaining('••••4444'), 'unmatched', 'finance_manual'],
      ['5', 9_900, null, 'Paytm', 'Paid via Paytm', 'unmatched', 'finance_manual'],
    ]);
    for (const c of credits) expect(JSON.stringify(c)).not.toContain(SAMPLE_ACCOUNT);
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'succeeded', confirmedBy: 'utr_hint' });

    // Money out is kept in its own table, with the long numbers hidden.
    const debits = await prisma.bankDebit.findMany({ where: { uploadId: res.body.uploadId }, orderBy: { amountPaise: 'asc' } });
    expect(debits.map((d) => [d.amountPaise, d.bankUtr ? d.bankUtr.slice(-1) : null, d.payeeName, d.status])).toEqual([
      [4_118, null, null, 'unlinked'],
      [9_900, '4', 'RAVI T', 'unlinked'],
    ]);
    for (const d of debits) expect(JSON.stringify(d)).not.toContain(SAMPLE_ACCOUNT);

    // The upload is recorded with the statement's own balances, and its audit row has counts only: no UTR, no file name.
    const upload = await prisma.bankStatementUpload.findUniqueOrThrow({ where: { id: res.body.uploadId } });
    expect(upload).toMatchObject({ fileKind: 'pdf', fromDay: '2026-12-01', toDay: '2026-12-03', openingPaise: 100_000, balanceStatus: 'ok', balanceDifferencePaise: 0, lineCount: 6, newCredits: 4, newDebits: 2, linkedByThemselves: 1, stillWaiting: 3, missingDays: [] });
    expect(upload.closingPaise).toBe(100_000 + 79_600 - 14_018);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'bank_statement.imported', actorId: staffIds[0] }, orderBy: { createdAt: 'desc' } });
    for (const u of allUtrs()) expect(JSON.stringify(audit.after)).not.toContain(u);
  });

  it('the same file twice adds nothing: no new lines, no new money-out lines, and the words say so', async () => {
    const before = { credits: await prisma.bankCredit.count({ where: { bankUtr: { in: allUtrs() } } }), debits: await prisma.bankDebit.count({ where: { uploadId: { not: null } } }) };
    const pdf = pdfOf(FIRST, '01 Dec 2026', '03 Dec 2026');
    const preview = await send(PREVIEW, 'ceo', pdf).expect(200);
    expect(preview.body.counts).toMatchObject({ new: 0, already_in_books: 4, money_out: 0, money_out_already: 2 });
    const res = await send(IMPORT, 'ceo', pdf).expect(200);
    expect(res.body).toMatchObject({ lines: 6, newCredits: 0, newMoneyOut: 0, linkedByThemselves: 0, stillWaiting: 3, alreadyInBooks: 6, added: 0, failed: 0 });
    expect(res.body.summary).toBe('6 lines: 0 new, 0 linked by themselves, 3 still waiting (6 already in the books)');
    expect(await prisma.bankCredit.count({ where: { bankUtr: { in: allUtrs() } } })).toBe(before.credits);
    expect(await prisma.bankDebit.count({ where: { uploadId: { not: null } } })).toBe(before.debits);
    // Uploading it again is not "missing days": the days are the same days.
    expect(res.body.statement.missingDays).toEqual([]);
  });

  it('a line already in the books that waits is linked by the matching of a later upload, when its UTR has been given since', async () => {
    const agent = await prisma.staff.findFirstOrThrow({ where: { code: `BSP-agent-${six}` } });
    const phone = `+9173${six}02`;
    phones.push(phone);
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-BSP2-${six}`, name: 'Statement Seeker Two', phone, status: 'lead', city: 'Bengaluru', phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: agent.id },
    });
    seekerIds.push(seeker.id);
    const code = `PAY-9${six}B`;
    const payment = await prisma.payment.create({
      data: { code, type: 'activation', status: 'pending', amount: 9_900, expectedAmountPaise: 9_900, method: 'upi_direct', upiReference: `${code}-abcd1234`, subjectType: 'job_seeker', subjectId: seeker.id, jobSeekerId: seeker.id, createdAt: new Date(Date.now() - 20 * 60_000) },
    });
    paymentIds.push(payment.id);
    // The number is given after the line is in the books (here straight into the table, as the agent's form would after the first upload).
    await prisma.paymentProof.create({ data: { subjectType: 'job_seeker', subjectId: seeker.id, utr: U(2), utrLast4: U(2).slice(-4), amountPaise: 9_900, source: 'agent_form', status: 'hint' } });
    const res = await send(IMPORT, 'finance', pdfOf(FIRST, '01 Dec 2026', '03 Dec 2026')).expect(200);
    expect(res.body).toMatchObject({ newCredits: 0, linkedByThemselves: 1, stillWaiting: 2 });
    expect(res.body.summary).toBe('6 lines: 0 new, 1 linked by themselves, 2 still waiting (6 already in the books)');
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({ status: 'succeeded', confirmedBy: 'utr_hint' });
  });

  it('a statement that does not add up is refused with a clear warning, and added only when Finance says so', async () => {
    const lines = [upiCredit('06 Dec 2026', U(11), 9_900), upiCredit('06 Dec 2026', U(12), 9_900)];
    const bad = pdfOf(lines, '06 Dec 2026', '07 Dec 2026', { closingOverridePaise: 777_777 });
    const preview = await send(PREVIEW, 'finance', bad).expect(200);
    expect(preview.body.statement.balance).toMatchObject({ status: 'differs' });
    expect(preview.body.statement.balance.words).toMatch(/Balance check FAILED.*should give/);
    const refused = await send(IMPORT, 'finance', bad).expect(409);
    expect(refused.body).toMatchObject({ code: 'balance_differs' });
    expect(refused.body.message).toMatch(/Balance check FAILED/);
    expect(await prisma.bankCredit.count({ where: { bankUtr: { in: [U(11), U(12)] } } })).toBe(0);
    const accepted = await send(IMPORT, 'finance', bad, { acceptDifference: 'true' }).expect(200);
    expect(accepted.body).toMatchObject({ newCredits: 2 });
    expect(accepted.body.statement.balance.status).toBe('differs');
    expect(await prisma.bankStatementUpload.findUniqueOrThrow({ where: { id: accepted.body.uploadId } })).toMatchObject({ balanceStatus: 'differs' });
  });

  it('says in words which days are missing next to the earlier uploads: "10 and 11 Dec are missing"', async () => {
    // The uploads so far cover 1 to 3 Dec and 6 to 7 Dec.
    const next = pdfOf([upiCredit('08 Dec 2026', U(21), 9_900)], '08 Dec 2026', '09 Dec 2026');
    expect((await send(PREVIEW, 'finance', next).expect(200)).body.statement.missingDays).toEqual([]);
    const done = await send(IMPORT, 'finance', next).expect(200);
    expect(done.body.statement.missingDays).toEqual([]);
    expect(done.body.statement.missingDaysWords).toBeNull();
    const gap = pdfOf([upiCredit('12 Dec 2026', U(22), 9_900)], '12 Dec 2026', '13 Dec 2026');
    const preview = await send(PREVIEW, 'finance', gap).expect(200);
    expect(preview.body.statement.missingDays).toEqual(['2026-12-10', '2026-12-11']);
    expect(preview.body.statement.missingDaysWords).toBe('10 and 11 Dec are missing');
    const res = await send(IMPORT, 'finance', gap).expect(200);
    expect(res.body.statement.missingDaysWords).toBe('10 and 11 Dec are missing');
    expect(await prisma.bankStatementUpload.findUniqueOrThrow({ where: { id: res.body.uploadId } })).toMatchObject({ missingDays: ['2026-12-10', '2026-12-11'] });
    // The Bank page: every gap between the uploads so far (a gap that a later upload fills is gone).
    const list = await request(server()).get('/finance/bank/statements').set(as('finance')).expect(200);
    expect(list.body.missingDays).toEqual(['2026-12-04', '2026-12-05', '2026-12-10', '2026-12-11']);
    expect(list.body.missingDaysWords).toBe('4 and 5 Dec, 10 and 11 Dec are missing');
    expect(list.body.uploads[0]).toMatchObject({ fileKind: 'pdf', fromDay: '2026-12-12', toDay: '2026-12-13', openingPaise: 100_000, balanceStatus: 'ok' });
    expect(JSON.stringify(list.body)).not.toContain(SAMPLE_ACCOUNT);
  });

  it('the tile "Lines in the statement" is the same count as the list it opens', async () => {
    const q = { fromDate: '2026-12-01T00:00:00+05:30', toDate: '2026-12-31T23:59:59+05:30' };
    const tile = await request(server()).get('/finance/money-in').query(q).set(as('finance')).expect(200);
    const list = await request(server()).get('/finance/money-in').query({ ...q, lines: 'statement' }).set(as('finance')).expect(200);
    const inDb = await prisma.bankCredit.count({ where: { status: { not: 'void' }, receivedAt: { gte: new Date(q.fromDate), lte: new Date(q.toDate) } } });
    expect(tile.body.summary.statementLinesCount).toBe(list.body.rows.length);
    expect(tile.body.summary.statementLinesCount).toBe(inDb);
    expect(list.body.rows.every((r: { kind: string }) => r.kind === 'bank_credit')).toBe(true);
    // Mine are in it: 4 + 2 + 1 + 1 lines at least.
    expect(tile.body.summary.statementLinesCount).toBeGreaterThanOrEqual(8);
    // The money-out lines kept by the uploads are counted beside it, not inside it.
    expect(tile.body.summary.statementMoneyOutCount).toBeGreaterThanOrEqual(2);
    expect(tile.body.summary.statementMoneyOutPaise).toBeGreaterThanOrEqual(14_018);
  });

  it('refuses a PDF that is not an AU statement, an Excel file and an empty form, in plain words', async () => {
    const letter = makePdf([[{ x: 40, y: 800, text: 'Dear sir, this is a letter' }]]);
    const notAu = await send(PREVIEW, 'finance', letter).expect(400);
    expect(notAu.body.message).toMatch(/AU Small Finance Bank/);
    const excel = await request(server()).post(PREVIEW).set(as('finance')).attach('file', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]), 'statement.xlsx').expect(400);
    expect(excel.body.message).toMatch(/Excel file.*CSV/);
    const broken = await send(PREVIEW, 'finance', Buffer.from('%PDF-1.4 not really a pdf')).expect(400);
    expect(broken.body.code).toBe('pdf_unreadable');
    const empty = await request(server()).post(PREVIEW).set(as('finance')).send({}).expect(400);
    expect(empty.body.message).toMatch(/Choose the bank statement file/);
  });

  it('a CSV still works, as text or as a file, and LABOURA is not the payer there either', async () => {
    const csv = ['Txn Date,Description,Chq/Ref No,Withdrawal Amt,Deposit Amt,Balance', `14/12/2026,"UPI/CR/${U(31)}/LABOURA/AUBL/${SAMPLE_ACCOUNT}/Paid via CRED",${U(31)},,99.00,5099.00`].join('\n');
    const asFile = await request(server()).post(IMPORT).set(as('finance')).attach('file', Buffer.from(csv), 'statement.csv').expect(200);
    expect(asFile.body).toMatchObject({ newCredits: 1, lines: 1 });
    expect(await prisma.bankCredit.findUniqueOrThrow({ where: { bankUtr: U(31) } })).toMatchObject({ payerName: null, paidViaApp: 'CRED', remark: 'Paid via CRED' });
    const asText = await request(server()).post(IMPORT).set(as('finance')).send({ csv }).expect(200);
    expect(asText.body).toMatchObject({ newCredits: 0, alreadyInBooks: 1 });
  });
});
