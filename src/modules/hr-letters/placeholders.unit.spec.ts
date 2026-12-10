import { SEED_POLICIES, SEED_TEMPLATES } from './letter-seed';
import { renderLetterPdf } from './letter-pdf';
import { AMOUNT_IN_TEXT, isMoneyPlaceholder, namesNeeded, parseTypedValue, renderBody, rupeesText, scanBody, specOf } from './placeholders';

describe('letter placeholders and renderer (HR wave 3)', () => {
  it('fills names and keeps or drops blocks by their flags', () => {
    const body = 'Dear {{employee_first_name}}.{{#shortened_notice}} Short notice to {{effective_date}}.{{/shortened_notice}}{{^shortened_notice}} Full notice.{{/shortened_notice}}';
    const on = renderBody(body, { shortened_notice: true }, { employee_first_name: 'Deepa', effective_date: '1 January 2027' });
    expect(on).toEqual({ text: 'Dear Deepa. Short notice to 1 January 2027.', missing: [] });
    expect(renderBody(body, {}, { employee_first_name: 'Deepa' }).text).toBe('Dear Deepa. Full notice.');
  });

  it('reports a missing value instead of leaving a blank', () => {
    const r = renderBody('Join on {{joining_date}} as {{designation}}', {}, { designation: 'Call Agent' });
    expect(r.missing).toEqual(['joining_date']);
    expect(namesNeeded('A {{#replied}}on {{reply_date}}{{/replied}}', {})).toEqual([]);
    expect(namesNeeded('A {{#replied}}on {{reply_date}}{{/replied}}', { replied: true })).toEqual(['reply_date']);
  });

  it('does not read a typed value as a placeholder (no second pass)', () => {
    const r = renderBody('Name: {{employee_name}}', {}, { employee_name: '{{pay_probation_gross}}' });
    expect(r.text).toBe('Name: {{pay_probation_gross}}');
    expect(() => parseTypedValue(specOf('charge')!, 'took {{pay_probation_gross}}')).toThrow(/not allowed/);
  });

  it('refuses an unknown placeholder, an unclosed block, a flag used as a value and a leftover brace', () => {
    expect(scanBody('Hello {{nickname}}').problems).toEqual(['Unknown placeholder "nickname"']);
    expect(scanBody('{{#replied}}never closed').problems[0]).toMatch(/never closed/);
    expect(scanBody('{{replied}}').problems[0]).toMatch(/yes\/no flag/);
    expect(scanBody('{{#employee_name}}x{{/employee_name}}').problems[0]).toMatch(/not a yes\/no flag/);
    expect(scanBody('a {{ b').problems[0]).toMatch(/left over/);
    expect(scanBody('{{employee_name}} {{#replied}}x{{/replied}}').problems).toEqual([]);
  });

  it('checks typed values by kind', () => {
    expect(parseTypedValue(specOf('last_working_day')!, '2026-12-31')).toBe('31 December 2026');
    expect(() => parseTypedValue(specOf('last_working_day')!, '2026-02-30')).toThrow(/real date/);
    expect(() => parseTypedValue(specOf('last_working_day')!, '31/12/2026')).toThrow(/date like/);
    expect(parseTypedValue(specOf('notice_outcome')!, 'served')).toBe('serving the notice period');
    expect(() => parseTypedValue(specOf('notice_outcome')!, 'whatever')).toThrow();
    expect(parseTypedValue(specOf('notice_days_not_served')!, 12)).toBe('12');
    expect(() => parseTypedValue(specOf('notice_days_not_served')!, 1.5)).toThrow();
    expect(() => parseTypedValue(specOf('charge')!, 'ID 1234 5678 9012')).toThrow(/Aadhaar/);
    expect(() => parseTypedValue(specOf('replied')!, 'yes')).toThrow();
  });

  it('writes amounts as Indian rupees from integer paise', () => {
    expect(rupeesText(1_200_000)).toBe('Rs 12,000');
    expect(rupeesText(1_800_000)).toBe('Rs 18,000');
    expect(rupeesText(12_345_678)).toBe('Rs 1,23,456.78');
    expect(rupeesText(50_000)).toBe('Rs 500');
  });

  it('spots an amount of money written into text', () => {
    for (const t of ['Rs 500', 'Rs.500', '₹ 1,000', 'INR 20']) expect(AMOUNT_IN_TEXT.test(t)).toBe(true);
    expect(AMOUNT_IN_TEXT.test('Rs is not a number')).toBe(false);
  });

  describe('the drafted letters', () => {
    it('every seeded template and policy is a valid draft that uses only known placeholders', () => {
      for (const t of SEED_TEMPLATES) {
        const scanned = scanBody(t.body);
        expect({ key: t.key, problems: scanned.problems }).toEqual({ key: t.key, problems: [] });
        const money = scanned.names.filter(isMoneyPlaceholder);
        // Only the two letters that carry the pay annexure may hold a pay placeholder, and no other letter holds an amount.
        if (t.needsMoney) expect(money.length).toBeGreaterThan(0);
        else {
          expect({ key: t.key, money }).toEqual({ key: t.key, money: [] });
          expect({ key: t.key, amount: AMOUNT_IN_TEXT.test(t.body) }).toEqual({ key: t.key, amount: false });
        }
      }
      expect(SEED_TEMPLATES.filter((t) => t.needsMoney).map((t) => t.key).sort()).toEqual(['appointment_letter', 'offer_letter']);
      expect(new Set(SEED_TEMPLATES.map((t) => t.key)).size).toBe(SEED_TEMPLATES.length);
      expect(SEED_POLICIES.map((p) => p.key)).toHaveLength(10);
      for (const p of SEED_POLICIES) expect(p.appliesTo.length).toBeGreaterThan(0);
    });

    it('the appointment letter keeps the clause numbers its other letters refer to (clause 15 is ending employment)', () => {
      const appointment = SEED_TEMPLATES.find((t) => t.key === 'appointment_letter')!;
      expect(appointment.body).toMatch(/\*\*15\. Ending employment\.\*\*/);
      for (const key of ['resignation_acceptance', 'termination_on_notice']) expect(SEED_TEMPLATES.find((t) => t.key === key)!.body).toContain('clause 15');
    });
  });

  describe('the PDF', () => {
    const text = '# LABOURA PRIVATE LIMITED\nNo. 1, Road\n\nRef: REL-2026-000001 · Date: 10 December 2026\n\n**Position.** You will join as Call Agent.\n\n|* Component | Probation | Confirmed |\n| Basic pay | Rs 12,000 | Rs 18,000 |';

    it('is a PDF with the words in it, and the same text gives the same bytes', () => {
      const a = renderLetterPdf(text, 'REL-2026-000001 - Relieving letter');
      const b = renderLetterPdf(text, 'REL-2026-000001 - Relieving letter');
      expect(a.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(a.equals(b)).toBe(true);
      const raw = a.toString('latin1');
      expect(raw).toContain('(Position.)');
      expect(raw).toContain('Rs 12,000');
      expect(raw.trimEnd().endsWith('%%EOF')).toBe(true);
    });

    it('runs onto more pages for a long letter and counts them', () => {
      const long = Array.from({ length: 120 }, (_, i) => `Paragraph ${i} ${'word '.repeat(30)}`).join('\n\n');
      const pdf = renderLetterPdf(long, 'Long').toString('latin1');
      const pages = Number(/\/Count (\d+)/.exec(pdf)![1]);
      expect(pages).toBeGreaterThan(2);
      expect(pdf).toContain(`page ${pages} of ${pages}`);
    });
  });
});
