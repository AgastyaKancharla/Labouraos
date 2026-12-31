import { parseIndianMobile } from '../../common/phone/indian-mobile';

/**
 * Owner, 31 Dec 2026: numbers typed by hand were saved one digit wrong, or a call was joined to a person with another number.
 * Before a registration is saved the form asks here. It only warns: nothing is refused.
 */

/** Every number one typing slip away from this one: one digit different, or two neighbours swapped. 10 digits each. */
export function oneSlipAway(mobile: string): string[] {
  const canonical = parseIndianMobile(mobile);
  if (!canonical) return [];
  const ten = canonical.slice(-10);
  const out = new Set<string>();
  for (let i = 0; i < 10; i += 1) {
    for (let d = 0; d <= 9; d += 1) out.add(ten.slice(0, i) + String(d) + ten.slice(i + 1));
    if (i < 9) out.add(ten.slice(0, i) + ten[i + 1] + ten[i] + ten.slice(i + 2));
  }
  out.delete(ten);
  return [...out].filter((n) => /^[6-9]/.test(n));
}

const words = (name: string | null | undefined) => (name ?? '').toLowerCase().replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter((w) => w.length >= 3);

/** The same name by eye: a word of one starts like a word of the other ("Meena K" and "meena.k", "Raju" and "Rajuk"). */
export function namesAlike(a: string | null | undefined, b: string | null | undefined): boolean {
  const other = words(b);
  return words(a).some((x) => other.some((y) => x.startsWith(y.slice(0, 4)) || y.startsWith(x.slice(0, 4))));
}
