import { JOB_SEEKER_TERMS_EN } from './content/job-seeker-terms.en';

/**
 * Job seeker terms 1.4 (owner, 15 Dec 2026): the joining reward clause (old clause 10) is gone and
 * clauses 11-19 became 10-18. This spec reads the English source and checks that
 *   - Part A is numbered 1..18 with no gap, and each clause's sub-numbers run 1..n with no gap;
 *   - every "clause N(.M)" reference (in Part A and in the privacy notice, Part C) points at a
 *     clause that exists; and
 *   - every reference points at the clause it MEANS (the table below says what each one means).
 * A new or changed reference must be added to the table, so somebody reads what it points at.
 */

const body = JOB_SEEKER_TERMS_EN.body;
const partAStart = body.indexOf('## Part A: Terms');
const partBStart = body.indexOf('## Part B: Your consent');
const partCStart = body.indexOf('## Part C: Privacy notice');
const partA = body.slice(partAStart, partBStart);
const partB = body.slice(partBStart, partCStart);
const partC = body.slice(partCStart);

/** "3.2" or "9" (a whole clause) -> its text (the heading text for a whole clause). */
function clauseTexts(): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of partA.split('\n')) {
    const heading = /^### (\d+)\. (.*)$/.exec(line);
    if (heading) map.set(heading[1], heading[2]);
    const sub = /^(\d+\.\d+) (.*)$/.exec(line);
    if (sub) map.set(sub[1], sub[2]);
  }
  return map;
}
const CLAUSES = clauseTexts();

interface Ref {
  from: string;
  to: string;
}

/** Every "clause N(.M)" in the document, with the clause (or part) it is written in. */
function references(): Ref[] {
  const found: Ref[] = [];
  const scan = (text: string, startFrom: string) => {
    let from = startFrom;
    for (const line of text.split('\n')) {
      const heading = /^### (\d+)\. /.exec(line);
      const sub = /^(\d+\.\d+) /.exec(line);
      if (startFrom === 'A') from = heading ? heading[1] : sub ? sub[1] : from;
      for (const m of line.matchAll(/clause (\d+(?:\.\d+)?)/g)) found.push({ from: startFrom === 'A' ? from : startFrom, to: m[1] });
    }
  };
  scan(partA, 'A');
  scan(partB, 'B');
  scan(partC, 'C');
  return found;
}

/** from -> to: a phrase the target clause must contain (what the reference is about). */
const MEANING: Record<string, string> = {
  '3.2->9.5': 'Refund before your ID is verified',
  '4.2->12': 'ID check and selfie',
  '4.3->15': 'The Laboura app',
  '6.1->5.4': 'days start when both of these are done',
  '6.1->9': 'Refunds',
  '6.3->6.4': 'Your salary floor',
  '6.7->7.1': 'ends your right to the',
  '7.2->15.6': 'Deleting your account',
  '9.1->6.7': 'When the guarantee is met',
  '9.1->8.4': 'switch off (deactivate) your profile',
  '9.1->7': 'What ends your refund',
  '9.2->7.2': 'These also end your refund',
  '9.4->15.6': 'Deleting your account',
  '9.5->9.3': 'A person approves every refund',
  '9.5->4.4': 'Someone else paying',
  '9.5->14.4': 'Permanent ban',
  '14.4->9.5': 'Refund before your ID is verified',
  '13.4->11.2': 'Your phone number is never shown to businesses',
  'B->12': 'ID check and selfie',
  'C->12': 'ID check and selfie',
  'C->13': 'What businesses see about you',
  'C->11.2': 'Your phone number is never shown to businesses',
  'C->7.2': 'These also end your refund',
};

describe('Job seeker terms 1.4: clause numbers and cross-references', () => {
  it('has no joining reward clause or wording left', () => {
    expect(body).not.toMatch(/joining reward/i);
    expect(body).not.toContain('No joining reward');
    expect(body).not.toMatch(/rewards?\b/i);
  });

  it('numbers Part A 1..18 without a gap, and each clause 1..n without a gap', () => {
    const headings = [...partA.matchAll(/^### (\d+)\. /gm)].map((m) => Number(m[1]));
    expect(headings).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    for (const n of headings) {
      const subs = [...partA.matchAll(new RegExp(`^${n}\\.(\\d+) `, 'gm'))].map((m) => Number(m[1]));
      expect(subs.length).toBeGreaterThan(0);
      expect(subs).toEqual(Array.from({ length: subs.length }, (_, i) => i + 1));
    }
  });

  it('keeps the titles the later clauses had, one number lower', () => {
    const title = (n: number) => CLAUSES.get(String(n));
    expect(title(9)).toBe('Refunds');
    expect(title(10)).toBe('Interviews');
    expect(title(11)).toBe('Calls, messages and your phone number');
    expect(title(12)).toBe('ID check and selfie');
    expect(title(13)).toBe('What businesses see about you');
    expect(title(14)).toBe('Your conduct');
    expect(title(15)).toBe('The Laboura app');
    expect(title(16)).toBe('Liability');
    expect(title(17)).toBe('Changes to these terms');
    expect(title(18)).toBe('Complaints and law');
  });

  it('every clause reference points at a clause that exists, and at the one it means', () => {
    const refs = references();
    expect(refs.length).toBeGreaterThanOrEqual(20);
    const unknown: string[] = [];
    const wrong: string[] = [];
    for (const { from, to } of refs) {
      if (!CLAUSES.has(to)) {
        wrong.push(`${from} -> ${to}: no such clause`);
        continue;
      }
      const phrase = MEANING[`${from}->${to}`];
      if (!phrase) {
        unknown.push(`${from} -> ${to} (${CLAUSES.get(to)})`);
        continue;
      }
      if (!CLAUSES.get(to)!.includes(phrase)) wrong.push(`${from} -> ${to}: expected "${phrase}", found "${CLAUSES.get(to)}"`);
    }
    expect(wrong).toEqual([]);
    expect(unknown).toEqual([]);
  });

  it('has no entry in the table that no reference uses (so the table cannot go stale)', () => {
    const used = new Set(references().map((r) => `${r.from}->${r.to}`));
    expect(Object.keys(MEANING).filter((k) => !used.has(k))).toEqual([]);
  });

  it('"Part C, section 7" is still the retention section', () => {
    expect(partA).toContain('(Part C, section 7)');
    expect(partC).toMatch(/^### 7\. How long we keep it$/m);
  });

  it('the version row of the header says 1.5, and the header comment is not a second source', () => {
    expect(body).toContain('| **Version** | 1.5 |');
    expect(body).not.toContain('| **Version** | 1.3 |');
  });
});
