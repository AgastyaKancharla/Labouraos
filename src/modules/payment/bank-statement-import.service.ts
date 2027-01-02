import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { normaliseUtr } from '../../common/money/utr-registry';
import { manualCreditReceivedAt, PaymentService } from './payment.service';
import { maskLongNumbers, parseStatementCsv, StatementFormatError, type ParsedStatement, type StatementRow } from './bank-statement-csv';
import { lineFingerprint, parseAuStatementPdf } from './bank-statement-pdf';
import { checkBalance, describeMissingDays, missingDaysBetween, uploadSentence, type BalanceCheck } from './bank-statement-checks';
import { PdfReadError, readPdfItems } from './statement-pdf-text';

export type PreviewStatus = 'new' | 'already_in_books' | 'repeated_in_file' | 'money_out' | 'money_out_already' | 'unreadable';

export interface PreviewRow extends StatementRow {
  status: PreviewStatus;
  /** Why it is not `new` (the reason for `unreadable`, where it is already, ...). */
  note: string | null;
}

export interface ImportRow {
  line: number;
  utr: string;
  amountPaise: number;
  result: 'added' | 'matched' | 'already_in_books' | 'failed';
  /** What matching did: the payment it confirmed, or why it stayed unmatched. */
  note: string | null;
}

/** What the screen sends: the CSV text (old way) or the file as uploaded (a PDF as downloaded, or a CSV). */
export interface StatementInput {
  csv?: unknown;
  file?: { buffer: Buffer; originalname?: string; size?: number } | null;
  /** The password of a locked PDF. Used once to open it, never stored or logged. */
  password?: unknown;
  /** Finance saw the failed balance check and still adds the lines. */
  acceptDifference?: unknown;
}

export interface StatementSummary {
  fileKind: 'pdf' | 'csv';
  fromDay: string | null;
  toDay: string | null;
  openingPaise: number | null;
  closingPaise: number | null;
  creditsPaise: number;
  debitsPaise: number;
  balance: BalanceCheck;
  /** Days no statement covers next to the earlier uploads, as `yyyy-mm-dd`, and in words ("19 and 20 Dec are missing"). */
  missingDays: string[];
  missingDaysWords: string | null;
}

export interface ImportResult {
  rows: ImportRow[];
  added: number;
  matched: number;
  alreadyInBooks: number;
  failed: number;
  /** 28 Dec 2026 (B08): the whole upload in words, and in numbers. */
  summary: string;
  lines: number;
  newCredits: number;
  linkedByThemselves: number;
  stillWaiting: number;
  newMoneyOut: number;
  unreadable: number;
  uploadId: string;
  statement: StatementSummary;
}

const isPdf = (b: Buffer) => b.length > 4 && b.subarray(0, 5).toString('latin1') === '%PDF-';
const isZip = (b: Buffer) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

/**
 * Bank statement upload (10 Dec 2026; PDF, money out, balance check and matching report added 28 Dec 2026, B08): Finance picks the
 * bank's statement (the AU PDF as downloaded, or a CSV), sees what would happen line by line, then confirms. Nothing is trusted from
 * the screen: the confirm step reads the file again and adds every `new` credit through the same path as a typed one
 * (PaymentService.recordManualBankCredit: UTR shape, one credit per UTR, month lock, matching by the UTR a customer or an agent gave
 * and by payment reference, audit row per credit). Money-out lines are kept in their own table. One line failing never stops the
 * others; the same file twice adds nothing the second time. The file itself is never kept.
 */
@Injectable()
export class BankStatementImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentService,
    private readonly audit: AuditService,
  ) {}

  private async parse(input: StatementInput): Promise<ParsedStatement> {
    const file = input.file && input.file.buffer && input.file.buffer.length > 0 ? input.file.buffer : null;
    try {
      if (file) {
        if (isPdf(file)) {
          const password = typeof input.password === 'string' && input.password ? input.password : undefined;
          return parseAuStatementPdf(await readPdfItems(file, password));
        }
        if (isZip(file)) {
          throw new BadRequestException('That is an Excel file. In Excel choose File, Save As, CSV, then upload the CSV. Or upload the PDF the bank gives.');
        }
        const text = file.length > 2 && file[0] === 0xff && file[1] === 0xfe ? file.toString('utf16le') : file.toString('utf8');
        return parseStatementCsv(text);
      }
      const csv = input.csv;
      if (typeof csv !== 'string' || csv.trim() === '') throw new BadRequestException('Choose the bank statement file (the PDF from the bank, or a CSV) first');
      return parseStatementCsv(csv);
    } catch (error) {
      if (error instanceof StatementFormatError) throw new BadRequestException(error.message);
      if (error instanceof PdfReadError) throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: `pdf_${error.code}`, message: error.message });
      throw error;
    }
  }

  /** The key a money-out line is kept under: its 12-digit UTR, or a fingerprint of the line (same line read again = same key). */
  private debitKeys(rows: StatementRow[]): Map<StatementRow, string> {
    const keys = new Map<StatementRow, string>();
    const occurrence = new Map<string, number>();
    for (const r of rows) {
      if (r.kind !== 'debit' || r.amountPaise === null || !r.receivedAt) continue;
      if (r.utr && /^\d{12}$/.test(r.utr)) {
        keys.set(r, `utr:${r.utr}`);
        continue;
      }
      const base = lineFingerprint({ receivedAt: r.receivedAt, amountPaise: r.amountPaise, balancePaise: r.balancePaise, narration: r.remark }, 0).split('#')[0];
      const n = (occurrence.get(base) ?? 0) + 1;
      occurrence.set(base, n);
      keys.set(r, `${base}#${n}`);
    }
    return keys;
  }

  private async coverage() {
    return this.prisma.bankStatementUpload.findMany({ select: { fromDay: true, toDay: true }, orderBy: { createdAt: 'desc' }, take: 400 });
  }

  async preview(input: StatementInput | unknown): Promise<{
    rows: PreviewRow[];
    columns: string[];
    counts: Record<PreviewStatus, number>;
    newTotalPaise: number;
    statement: StatementSummary;
  }> {
    const parsed = await this.parse(this.asInput(input));
    return this.plan(parsed);
  }

  private asInput(input: unknown): StatementInput {
    if (typeof input === 'string') return { csv: input };
    return (input ?? {}) as StatementInput;
  }

  private async plan(parsed: ParsedStatement) {
    const utrs = [...new Set(parsed.rows.filter((r) => r.kind === 'credit' && r.utr).map((r) => normaliseUtr(r.utr)))];
    const keyOf = this.debitKeys(parsed.rows);
    const debitKeys = [...new Set(keyOf.values())];
    const [credits, payments, debits, earlier] = await Promise.all([
      utrs.length ? this.prisma.bankCredit.findMany({ where: { OR: [{ bankUtr: { in: utrs } }, { returnedUtr: { in: utrs } }] }, select: { bankUtr: true, returnedUtr: true } }) : [],
      utrs.length ? this.prisma.payment.findMany({ where: { bankUtr: { in: utrs } }, select: { bankUtr: true, code: true } }) : [],
      debitKeys.length ? this.prisma.bankDebit.findMany({ where: { lineKey: { in: debitKeys } }, select: { lineKey: true } }) : [],
      this.coverage(),
    ]);
    const inBooks = new Map<string, string>();
    for (const c of credits) {
      inBooks.set(c.bankUtr, 'a bank credit already has this UTR');
      if (c.returnedUtr) inBooks.set(c.returnedUtr, 'this UTR is money that was returned');
    }
    for (const p of payments) if (p.bankUtr) inBooks.set(p.bankUtr, `payment ${p.code} already has this UTR`);
    const debitsInBooks = new Set(debits.map((d) => d.lineKey));
    const seen = new Set<string>();
    const counts: Record<PreviewStatus, number> = { new: 0, already_in_books: 0, repeated_in_file: 0, money_out: 0, money_out_already: 0, unreadable: 0 };
    let newTotalPaise = 0;
    const rows: PreviewRow[] = parsed.rows.map((r) => {
      let status: PreviewStatus;
      let note: string | null = null;
      if (r.kind === 'debit') {
        const lineKey = keyOf.get(r) ?? null;
        if (!lineKey) {
          status = 'unreadable';
          note = 'This money-out line has no amount or date I can use';
        } else if (seen.has(lineKey)) {
          status = 'repeated_in_file';
          note = 'The same UTR is on an earlier line of this file';
        } else if (debitsInBooks.has(lineKey)) {
          status = 'money_out_already';
          note = 'This money-out line is already kept';
        } else status = 'money_out';
        if (lineKey) seen.add(lineKey);
      } else if (r.kind === 'invalid') {
        status = 'unreadable';
        note = r.problem;
      } else {
        const utr = normaliseUtr(r.utr);
        if (seen.has(utr)) {
          status = 'repeated_in_file';
          note = 'The same UTR is on an earlier line of this file';
        } else if (inBooks.has(utr)) {
          status = 'already_in_books';
          note = inBooks.get(utr) ?? null;
        } else status = 'new';
        seen.add(utr);
      }
      counts[status] += 1;
      if (status === 'new') newTotalPaise += r.amountPaise ?? 0;
      return { ...r, status, note };
    });
    const balance = checkBalance(parsed);
    const missingDays = missingDaysBetween(earlier, { fromDay: parsed.fromDay ?? null, toDay: parsed.toDay ?? null });
    const statement: StatementSummary = {
      fileKind: parsed.fileKind ?? 'csv',
      fromDay: parsed.fromDay ?? null,
      toDay: parsed.toDay ?? null,
      openingPaise: parsed.openingPaise ?? null,
      closingPaise: parsed.closingPaise ?? null,
      creditsPaise: balance.creditsPaise,
      debitsPaise: balance.debitsPaise,
      balance,
      missingDays,
      missingDaysWords: missingDays.length ? describeMissingDays(missingDays) : null,
    };
    return { rows, columns: parsed.columns, counts, newTotalPaise, statement };
  }

  async import(input: StatementInput | unknown, actorId: string, now = new Date()): Promise<ImportResult> {
    const asInput = this.asInput(input);
    const parsed = await this.parse(asInput);
    const plan = await this.plan(parsed);
    const balance = plan.statement.balance;
    if (balance.status === 'differs' && asInput.acceptDifference !== true && asInput.acceptDifference !== 'true') {
      throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'balance_differs', message: balance.words });
    }
    const keyOf = this.debitKeys(parsed.rows);
    const earlier = await this.coverage();
    const missingDays = missingDaysBetween(earlier, { fromDay: parsed.fromDay ?? null, toDay: parsed.toDay ?? null });
    const upload = await this.prisma.bankStatementUpload.create({
      data: {
        fileKind: parsed.fileKind ?? 'csv',
        fromDay: parsed.fromDay ?? null,
        toDay: parsed.toDay ?? null,
        openingPaise: parsed.openingPaise ?? null,
        closingPaise: parsed.closingPaise ?? null,
        creditsPaise: balance.creditsPaise,
        debitsPaise: balance.debitsPaise,
        balanceStatus: balance.status,
        balanceDifferencePaise: balance.differencePaise,
        missingDays,
        lineCount: plan.rows.length,
        uploadedByStaffId: actorId,
      },
    });

    const out: ImportRow[] = [];
    for (const r of plan.rows) {
      if (r.status !== 'new' || !r.utr || r.amountPaise === null || !r.receivedAt) continue;
      try {
        const credit = await this.payments.recordManualBankCredit(
          {
            bankUtr: r.utr,
            amountPaise: r.amountPaise,
            receivedAt: r.receivedAt,
            payerName: r.payerName ?? undefined,
            remark: r.remark ?? undefined,
            paidViaApp: r.paidViaApp ?? undefined,
          },
          actorId,
          now,
        );
        const matched = credit.match?.status === 'succeeded';
        out.push({ line: r.line, utr: r.utr, amountPaise: r.amountPaise, result: matched ? 'matched' : 'added', note: matched ? 'Linked to its payment' : (credit.match?.reason ?? null) });
      } catch (error) {
        if (error instanceof ConflictException) out.push({ line: r.line, utr: r.utr, amountPaise: r.amountPaise, result: 'already_in_books', note: error.message });
        else out.push({ line: r.line, utr: r.utr, amountPaise: r.amountPaise, result: 'failed', note: error instanceof Error ? error.message : 'Could not be added' });
      }
    }

    // Money out: kept as they are (nothing here changes a payment).
    let newMoneyOut = 0;
    for (const r of parsed.rows) {
      const lineKey = keyOf.get(r);
      const planned = plan.rows.find((p) => p.line === r.line && p.kind === 'debit');
      if (!lineKey || planned?.status !== 'money_out' || r.amountPaise === null || !r.receivedAt) continue;
      try {
        await this.prisma.bankDebit.create({
          data: {
            lineKey,
            bankUtr: r.utr && /^\d{12}$/.test(r.utr) ? r.utr : null,
            amountPaise: r.amountPaise,
            paidAt: manualCreditReceivedAt(r.receivedAt, now),
            paidDateOnly: r.receivedAt.length === 10,
            payeeName: r.payeeName ? r.payeeName.slice(0, 80) : null,
            narration: r.remark ? maskLongNumbers(r.remark, r.utr ? [r.utr] : []).slice(0, 500) : null,
            balanceAfterPaise: r.balancePaise,
            uploadId: upload.id,
          },
        });
        newMoneyOut += 1;
      } catch (error) {
        // Someone else kept the same line a moment ago: it is already kept.
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      }
    }

    // Matching again for the lines that were already in the books but still wait: a UTR a customer or an agent gave since then.
    const waitingBefore = plan.rows.filter((r) => r.status === 'already_in_books' && r.utr).map((r) => normaliseUtr(r.utr));
    let linkedEarlier = 0;
    if (waitingBefore.length) {
      const unmatched = await this.prisma.bankCredit.findMany({ where: { bankUtr: { in: waitingBefore }, status: 'unmatched' }, select: { id: true } });
      for (const c of unmatched) {
        const result = await this.payments.autoLinkCreditByUtr(c.id, now);
        if (result?.status === 'succeeded') linkedEarlier += 1;
      }
    }

    const fileUtrs = [...new Set(parsed.rows.filter((r) => r.kind === 'credit' && r.utr).map((r) => normaliseUtr(r.utr)))];
    const stillWaiting = fileUtrs.length ? await this.prisma.bankCredit.count({ where: { bankUtr: { in: fileUtrs }, status: 'unmatched' } }) : 0;
    const count = (k: ImportRow['result']) => out.filter((o) => o.result === k).length;
    const newCredits = count('added') + count('matched');
    const alreadyInBooks = count('already_in_books') + plan.counts.already_in_books + plan.counts.repeated_in_file + plan.counts.money_out_already;
    const unreadable = plan.counts.unreadable + count('failed');
    const linkedByThemselves = count('matched') + linkedEarlier;
    const summary = uploadSentence({ lines: plan.rows.length, newCredits, linkedByThemselves, stillWaiting, alreadyInBooks, newMoneyOut, unreadable });
    await this.prisma.bankStatementUpload.update({
      where: { id: upload.id },
      data: { newCredits, newDebits: newMoneyOut, alreadyInBooks, linkedByThemselves, stillWaiting, unreadable },
    });
    await this.audit.log({
      actorId,
      action: 'bank_statement.imported',
      entityType: 'BankCredit',
      entityCode: 'statement-upload',
      after: { uploadId: upload.id, fileKind: parsed.fileKind ?? 'csv', lines: plan.rows.length, added: newCredits, matched: count('matched'), linkedByThemselves, stillWaiting, alreadyInBooks, failed: count('failed'), unreadable: plan.counts.unreadable, moneyOut: newMoneyOut, balanceCheck: balance.status, missingDays: missingDays.length },
    });
    return {
      rows: out,
      added: newCredits,
      matched: count('matched'),
      alreadyInBooks,
      failed: count('failed'),
      summary,
      lines: plan.rows.length,
      newCredits,
      linkedByThemselves,
      stillWaiting,
      newMoneyOut,
      unreadable,
      uploadId: upload.id,
      statement: { ...plan.statement, missingDays, missingDaysWords: missingDays.length ? describeMissingDays(missingDays) : null },
    };
  }
}
