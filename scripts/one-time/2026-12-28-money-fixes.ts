/**
 * One-time money fixes of 28 Dec 2026 (plan section C). DRY RUN BY DEFAULT: it only reads and prints.
 *
 *   npx ts-node scripts/one-time/2026-12-28-money-fixes.ts                          (lists, writes nothing)
 *   npx ts-node scripts/one-time/2026-12-28-money-fixes.ts --apply --steps 1,3 --by <staff code of the CEO or Finance>
 *
 * Production writes happen ONLY with the owner's yes. Step 1: link the two bank lines that are money already recorded as paid
 * outside the app. Step 3: close the old full-fee requests (check step 2 first). Every write is audit-logged. Steps 2, 4, 5, 6
 * and 8 are decisions made on the Finance screens: the script only lists what they are about. Full UTRs are never printed.
 */
import { PrismaClient } from '@prisma/client';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { AuditService } from '../../src/common/audit/audit.service';
import { IdService } from '../../src/common/id/id.service';
import { recordStatusChange } from '../../src/common/status-history/status-history.helper';
import { FinanceBooksService } from '../../src/modules/finance/finance-books.service';
import { MonthLockService } from '../../src/modules/month-lock/month-lock.service';

const LINKS = [
  { utrEnds: '7146', paymentCode: 'PAY-00028' },
  { utrEnds: '9841', paymentCode: 'PAY-00030' },
];
const OLD_REQUESTS = [6, 7, 9, 11, 12, 14, 15, 16, 17, 18, 21].map((n) => `PAY-${String(n).padStart(5, '0')}`);
export const CLOSE_REASON = 'closed_old_499_after_99_rule';
const UNKNOWN_FULL_FEE_LINES = ['0799', '7697', '8645'];
const WRITE_STEPS = ['1', '3'];

export interface Options {
  apply: boolean;
  steps: string[];
  by: string | null;
}

export function parseArgs(argv: string[]): Options {
  const value = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? (argv[i + 1] ?? '') : null;
  };
  const known = ['--apply', '--dry-run', '--steps', '--by'];
  const stray = argv.find((a, i) => (a.startsWith('--') ? !known.includes(a) : !['--steps', '--by'].includes(argv[i - 1])));
  if (stray) throw new Error(`Unknown argument '${stray}'`);
  const apply = argv.includes('--apply');
  if (apply && argv.includes('--dry-run')) throw new Error('Choose --apply or --dry-run, not both');
  const steps = (value('--steps') ?? '').split(',').filter(Boolean);
  const by = value('--by');
  if (apply && (!by || !steps.length)) throw new Error('--apply needs --steps (1, 3 or 1,3) and --by <staff code>');
  if (steps.some((s) => !WRITE_STEPS.includes(s))) throw new Error('Only steps 1 and 3 write');
  return { apply, steps, by };
}

const rupees = (paise: number) => `Rs ${(paise / 100).toFixed(2)}`;
const last4 = (utr: string) => `…${utr.slice(-4)}`;

export async function run(prisma: PrismaService, options: Options, log: (line: string) => void = console.log): Promise<{ written: number }> {
  const ids = new IdService(prisma);
  const audit = new AuditService(prisma, ids);
  let actor: { id: string } | null = null;
  if (options.apply) {
    actor = await prisma.staff.findFirst({ where: { code: options.by!, role: { in: ['ceo', 'finance'] }, deactivatedAt: null }, select: { id: true } });
    if (!actor) throw new Error(`--by ${options.by}: not an active CEO or Finance staff code`);
  }
  const writes = (step: string) => options.apply && options.steps.includes(step);
  let written = 0;
  log(options.apply ? `APPLYING steps ${options.steps.join(', ')} as ${options.by}` : 'DRY RUN: nothing is written');

  log('\n1. Counted twice: link the bank line to the payment recorded outside the app');
  const books = new FinanceBooksService(prisma, audit, new MonthLockService(prisma));
  for (const link of LINKS) {
    const credits = await prisma.bankCredit.findMany({ where: { status: 'unmatched', bankUtr: { endsWith: link.utrEnds } } });
    const payment = await prisma.payment.findUnique({ where: { code: link.paymentCode }, include: { business: { select: { code: true } }, bankCredit: { select: { id: true } } } });
    if (credits.length !== 1 || !payment || payment.bankCredit || payment.confirmedBy !== 'recorded_outside' || payment.amount !== credits[0].amountPaise) {
      log(`  skip …${link.utrEnds} -> ${link.paymentCode}: ${credits.length} unlinked line(s) end so, or the payment is missing, linked, another amount or not recorded outside`);
      continue;
    }
    log(`  ${last4(credits[0].bankUtr)} ${rupees(credits[0].amountPaise)} -> ${payment.code} (${payment.business?.code ?? '-'})`);
    if (writes('1')) {
      await books.linkPaidOutside(credits[0].id, { paymentId: payment.id, note: 'One-time fix 28 Dec 2026: counted twice' }, actor!.id);
      written += 1;
    }
  }

  log(`\n2. Unknown full-fee lines: check against the open requests of step 3 first (bank lines ending ${UNKNOWN_FULL_FEE_LINES.join(', ')})`);
  for (const ends of UNKNOWN_FULL_FEE_LINES) {
    const lines = await prisma.bankCredit.findMany({ where: { bankUtr: { endsWith: ends } } });
    for (const c of lines) log(`  ${last4(c.bankUtr)} ${rupees(c.amountPaise)} ${c.receivedAt.toISOString().slice(0, 10)} ${c.status}`);
  }

  log('\n3. Old full-fee requests to close');
  const policy = await prisma.pricingPolicy.findFirst({ where: { effectiveFrom: { lte: new Date() } }, orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }] });
  if (!policy) throw new Error('No active PricingPolicy');
  for (const code of OLD_REQUESTS) {
    const p = await prisma.payment.findUnique({ where: { code }, include: { jobSeeker: { select: { code: true } } } });
    if (!p || p.status !== 'pending' || p.type !== 'activation' || (p.expectedAmountPaise ?? p.amount) !== policy.activationFeePaise) {
      log(`  skip ${code}: ${p ? `${p.status} ${p.type} ${rupees(p.expectedAmountPaise ?? p.amount)}` : 'not found'}`);
      continue;
    }
    const proofs = p.jobSeekerId ? await prisma.paymentProof.count({ where: { subjectType: 'job_seeker', subjectId: p.jobSeekerId } }) : 0;
    if (p.payerUtrHint || proofs) {
      log(`  skip ${code} (${p.jobSeeker?.code ?? '-'}): they gave a UTR or a screenshot, check it by hand`);
      continue;
    }
    log(`  ${code} (${p.jobSeeker?.code ?? '-'}) ${rupees(p.expectedAmountPaise ?? p.amount)} waiting since ${p.createdAt.toISOString().slice(0, 10)}`);
    if (writes('3')) {
      const closed = await prisma.$transaction(async (tx) => {
        const res = await tx.payment.updateMany({ where: { id: p.id, status: 'pending' }, data: { status: 'failed' } });
        if (res.count !== 1) return false;
        await recordStatusChange(tx, { subjectType: 'payment', subjectId: p.id, fromStatus: 'pending', toStatus: 'failed', changedByStaffId: actor!.id, reason: CLOSE_REASON });
        return true;
      });
      if (closed) {
        await audit.log({
          actorId: actor!.id, action: 'payment.request_closed', entityType: 'Payment', entityCode: p.code, city: p.city,
          before: { status: 'pending' }, after: { status: 'failed', paymentId: p.id }, changedFields: ['status'], reason: CLOSE_REASON,
        });
        written += 1;
      }
    }
  }

  log('\n4 and 5. On Finance > Match a payment: JS-00099 and JS-00101 "Link to" as their first payment; the credit paid on JS-00136\'s link goes to JS-00135, and JS-00136 gets their own link');
  for (const code of ['JS-00099', 'JS-00101', 'JS-00135', 'JS-00136']) {
    const open = await prisma.payment.findMany({ where: { jobSeeker: { code }, status: 'pending' }, select: { code: true, amount: true, expectedAmountPaise: true } });
    log(`  ${code}: waiting ${open.map((p) => `${p.code} ${rupees(p.expectedAmountPaise ?? p.amount)}`).join(', ') || 'none'}`);
  }

  log('\n6. Date-only lines of the first payment: ask these people for the UTR or a screenshot');
  const asking = await prisma.payment.findMany({ where: { status: 'pending', type: 'activation', expectedAmountPaise: { lt: policy.activationFeePaise } }, select: { code: true, jobSeeker: { select: { code: true } } }, orderBy: { code: 'asc' } });
  log(`  ${asking.length} waiting: ${asking.map((p) => p.jobSeeker?.code ?? p.code).join(', ')}`);

  log('\n7. BZ-00019\'s second full-fee line stays unlinked: waiting for the owner');

  log('\n8. Credits typed from a screenshot, bank check pending: Finance ticks each against the statement');
  const typed = await prisma.bankCredit.findMany({ where: { remark: { contains: 'bank check pending', mode: 'insensitive' } }, orderBy: { receivedAt: 'asc' } });
  for (const c of typed) log(`  ${last4(c.bankUtr)} ${rupees(c.amountPaise)} ${c.status}`);
  log(`  ${typed.length} found, ${rupees(typed.reduce((a, c) => a + c.amountPaise, 0))}`);

  log(`\nDone. ${written} change(s) written.`);
  return { written };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const prisma = new PrismaClient() as unknown as PrismaService;
  try {
    await run(prisma, options);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
