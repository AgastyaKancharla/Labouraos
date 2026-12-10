import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { normaliseUtr } from '../../common/money/utr-registry';
import { PaymentService } from './payment.service';
import { parseStatementCsv, StatementFormatError, type StatementRow } from './bank-statement-csv';

export type PreviewStatus = 'new' | 'already_in_books' | 'repeated_in_file' | 'money_out' | 'unreadable';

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

/**
 * Bank statement upload (10 Dec 2026): Finance picks the bank's CSV, sees what would happen line by line, then confirms.
 * Nothing is trusted from the screen: the confirm step reads the file again and adds every `new` credit through the same
 * path as a typed one (PaymentService.recordManualBankCredit: UTR shape, one credit per UTR, month lock, automatic matching
 * by payment reference, audit row per credit). One line failing never stops the others.
 */
@Injectable()
export class BankStatementImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentService,
    private readonly audit: AuditService,
  ) {}

  private parse(csv: unknown) {
    if (typeof csv !== 'string' || csv.trim() === '') throw new BadRequestException('Choose the bank statement file (CSV) first');
    try {
      return parseStatementCsv(csv);
    } catch (error) {
      if (error instanceof StatementFormatError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  async preview(csv: unknown): Promise<{ rows: PreviewRow[]; columns: string[]; counts: Record<PreviewStatus, number>; newTotalPaise: number }> {
    const parsed = this.parse(csv);
    const utrs = [...new Set(parsed.rows.filter((r) => r.kind === 'credit' && r.utr).map((r) => normaliseUtr(r.utr)))];
    const [credits, payments] = await Promise.all([
      utrs.length ? this.prisma.bankCredit.findMany({ where: { OR: [{ bankUtr: { in: utrs } }, { returnedUtr: { in: utrs } }] }, select: { bankUtr: true, returnedUtr: true } }) : [],
      utrs.length ? this.prisma.payment.findMany({ where: { bankUtr: { in: utrs } }, select: { bankUtr: true, code: true } }) : [],
    ]);
    const inBooks = new Map<string, string>();
    for (const c of credits) {
      inBooks.set(c.bankUtr, 'a bank credit already has this UTR');
      if (c.returnedUtr) inBooks.set(c.returnedUtr, 'this UTR is money that was returned');
    }
    for (const p of payments) if (p.bankUtr) inBooks.set(p.bankUtr, `payment ${p.code} already has this UTR`);
    const seen = new Set<string>();
    const counts: Record<PreviewStatus, number> = { new: 0, already_in_books: 0, repeated_in_file: 0, money_out: 0, unreadable: 0 };
    let newTotalPaise = 0;
    const rows: PreviewRow[] = parsed.rows.map((r) => {
      let status: PreviewStatus;
      let note: string | null = null;
      if (r.kind === 'debit') status = 'money_out';
      else if (r.kind === 'invalid') {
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
    return { rows, columns: parsed.columns, counts, newTotalPaise };
  }

  async import(csv: unknown, actorId: string): Promise<{ rows: ImportRow[]; added: number; matched: number; alreadyInBooks: number; failed: number }> {
    const plan = await this.preview(csv);
    const out: ImportRow[] = [];
    for (const r of plan.rows) {
      if (r.status !== 'new' || !r.utr || r.amountPaise === null || !r.receivedAt) continue;
      try {
        const credit = await this.payments.recordManualBankCredit(
          { bankUtr: r.utr, amountPaise: r.amountPaise, receivedAt: r.receivedAt, payerName: r.payerName ?? undefined, remark: r.remark ?? undefined },
          actorId,
        );
        const matched = credit.match?.status === 'succeeded';
        out.push({ line: r.line, utr: r.utr, amountPaise: r.amountPaise, result: matched ? 'matched' : 'added', note: matched ? 'Matched to its payment by the reference in the narration' : (credit.match?.reason ?? null) });
      } catch (error) {
        if (error instanceof ConflictException) out.push({ line: r.line, utr: r.utr, amountPaise: r.amountPaise, result: 'already_in_books', note: error.message });
        else out.push({ line: r.line, utr: r.utr, amountPaise: r.amountPaise, result: 'failed', note: error instanceof Error ? error.message : 'Could not be added' });
      }
    }
    const count = (k: ImportRow['result']) => out.filter((o) => o.result === k).length;
    const summary = { rows: out, added: count('added') + count('matched'), matched: count('matched'), alreadyInBooks: count('already_in_books') + plan.counts.already_in_books + plan.counts.repeated_in_file, failed: count('failed') };
    await this.audit.log({
      actorId,
      action: 'bank_statement.imported',
      entityType: 'BankCredit',
      entityCode: 'statement-upload',
      after: { lines: plan.rows.length, added: summary.added, matched: summary.matched, alreadyInBooks: summary.alreadyInBooks, failed: summary.failed, unreadable: plan.counts.unreadable, moneyOut: plan.counts.money_out },
    });
    return summary;
  }
}
