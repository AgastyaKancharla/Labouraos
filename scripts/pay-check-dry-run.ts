/**
 * DRY RUN. Prints job seekers whose pay looks wrong so the owner can approve fixes later. It only READS and never writes.
 *   npx ts-node scripts/pay-check-dry-run.ts        (uses DATABASE_URL; do not point it at production without the owner)
 * Lists: monthly pay above ₹1,00,000, daily pay below ₹300, and the six known codes (JS-00054, 00065, 00080, 00085, 00094, 00109).
 */
import { PrismaClient } from '@prisma/client';
import { payWarning } from '../src/modules/job-seeker/pay-warning';

const KNOWN = ['JS-00054', 'JS-00065', 'JS-00080', 'JS-00085', 'JS-00094', 'JS-00109'];
const rs = (paise: number) => `Rs ${(paise / 100).toLocaleString('en-IN')}`;

async function main() {
  const prisma = new PrismaClient();
  try {
    const rows = await prisma.jobSeeker.findMany({
      select: { code: true, minSalary: true, maxSalary: true, salaryPeriod: true },
      orderBy: { code: 'asc' },
    });
    let flagged = 0;
    for (const r of rows) {
      const warn = payWarning(r.minSalary, r.maxSalary, r.salaryPeriod);
      const known = KNOWN.includes(r.code);
      if (!warn && !known) continue;
      flagged += 1;
      const period = r.salaryPeriod === 'daily' ? 'a day' : 'a month';
      console.log(`${r.code}\t${rs(r.minSalary)} - ${rs(r.maxSalary)} ${period}\t${warn ? 'CHECK THIS PAY' : 'known, pay looks fine now'}\tWOULD CHANGE: nothing (owner to approve a fix)`);
    }
    console.log(`\n${flagged} of ${rows.length} job seekers listed. Nothing was changed.`);
  } finally {
    await prisma.$disconnect();
  }
}
void main();
