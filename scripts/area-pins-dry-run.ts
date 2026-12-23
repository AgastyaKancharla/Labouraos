/**
 * DRY RUN. Prints areas with no pin and areas whose pin is far from their own PIN code (e.g. Tumkur's pin inside
 * Bengaluru), and the pin each WOULD get (the middle of its PIN code). Reads only; never writes.
 *   npx ts-node scripts/area-pins-dry-run.ts
 */
import { PrismaClient } from '@prisma/client';
import { checkAreaPin } from '../src/modules/area/area-pin-check';

async function main() {
  const prisma = new PrismaClient();
  try {
    const areas = await prisma.area.findMany({ orderBy: { name: 'asc' } });
    let n = 0;
    for (const a of areas) {
      const check = checkAreaPin(a);
      if (check.status === 'ok') continue;
      n += 1;
      if (check.status === 'no_pin') console.log(`${a.name}\t${a.pincode ?? '-'}\tNO PIN\tWOULD SET: nothing (owner picks)`);
      else console.log(`${a.name}\t${a.pincode}\tPIN ${check.distanceKm} km FROM ITS PINCODE\tWOULD SET: ${check.suggested.latitude}, ${check.suggested.longitude}`);
    }
    console.log(`\n${n} of ${areas.length} areas listed. Nothing was changed.`);
  } finally {
    await prisma.$disconnect();
  }
}
void main();
