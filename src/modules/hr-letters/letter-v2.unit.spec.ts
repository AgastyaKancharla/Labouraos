import { writeFileSync } from 'node:fs';
import { renderLetterPdf } from './letter-pdf';
import { SEED_TEMPLATE_VERSIONS, SEED_TEMPLATES } from './letter-seed';
import { namesNeeded, renderBody, scanBody } from './placeholders';

/**
 * The final offer and appointment letters (version 2, 15 Dec 2026): the lawyer's comments are in, the field-agent
 * lines appear only for a field agent, and the PDF is printed on the company letterhead.
 */
const v2 = (key: string) => {
  const t = SEED_TEMPLATE_VERSIONS.find((v) => v.key === key);
  if (!t) throw new Error(`no version 2 of ${key}`);
  return t;
};

const VALUES: Record<string, string> = {
  ref_no: 'OFFER-2026-000001',
  issue_date: '15 December 2026',
  employee_name: 'Ravi Kumar',
  employee_first_name: 'Ravi',
  employee_code: 'FA-00012',
  employee_address: '12, 3rd Cross, JP Nagar, Bengaluru 560078',
  designation: 'Field Sales Executive',
  team_lead_name: 'Agastya Chowdary',
  joining_date: '21 December 2026',
  offer_date: '16 December 2026',
  offer_valid_until: '19 December 2026',
  issuer_name: 'Agastya Chowdary',
  issuer_designation: 'Director',
  pay_probation_gross: 'Rs 20,000',
  pay_confirmed_gross: 'Rs 25,000',
  pay_petrol: 'Rs 2,500',
};

describe('final offer and appointment letters (version 2)', () => {
  it.each(['offer_letter', 'appointment_letter'])('%s version 2 is valid, carries pay and names no Act', (key) => {
    const t = v2(key);
    expect(t.version).toBe(2);
    expect(SEED_TEMPLATES.find((s) => s.key === key)?.needsMoney).toBe(true);
    expect(scanBody(t.body).problems).toEqual([]);
    // Lawyer, 15 Dec 2026: no Act reference in the working hours clause.
    expect(t.body).not.toMatch(/Shops and Commercial Establishments|Act, 19\d\d/i);
    // Lawyer, 14 Dec 2026: the incentive cap and 9 hours / 48 hours with overtime.
    expect(t.body).toContain('limited to a maximum revenue of Rs. 15,00,000 (Rupees Fifteen Lakhs) per month');
    expect(t.body).toMatch(/nine \(9\) hours in a day or forty-eight \(48\) hours in a week/);
    expect(t.body).toMatch(/overtime/);
    // No draft leftovers.
    expect(t.body).not.toMatch(/Note for lawyer|Draft|\[[A-Z ]+\]|Artemus/);
  });

  it('keeps the lawyer\'s removal clause and closing paragraph', () => {
    expect(v2('appointment_letter').body).toContain('where you commit a material breach of this letter or the Company\'s policies, misconduct, fraud, or wilful neglect of duties');
    expect(v2('offer_letter').body).toContain('We are excited about your joining Laboura and look forward to a beneficial and productive relationship.');
  });

  it.each(['offer_letter', 'appointment_letter'])('%s: field-agent lines only for a field agent', (key) => {
    const body = v2(key).body;
    const field = renderBody(body, { field_role: true }, VALUES);
    const office = renderBody(body, { field_role: false }, VALUES);
    expect(field.missing).toEqual([]);
    expect(office.missing).toEqual([]);
    expect(field.text).toContain('Rs 2,500');
    expect(office.text).not.toContain('Rs 2,500');
    expect(office.text).not.toMatch(/petrol|two-wheeler|records your location/i);
    expect(namesNeeded(body, { field_role: false })).not.toContain('pay_petrol');
    expect(namesNeeded(body, { field_role: true })).toContain('pay_petrol');
    expect(field.text).not.toMatch(/\{\{|\}\}/);
  });

  it('numbers the appointment letter\'s clause 14 correctly for both kinds of staff', () => {
    const body = v2('appointment_letter').body;
    const field = renderBody(body, { field_role: true }, VALUES).text;
    const office = renderBody(body, { field_role: false }, VALUES).text;
    expect(field).toMatch(/14\.3 The Company's field application records your location/);
    expect(field).toMatch(/14\.4 By accepting this letter/);
    expect(office).toMatch(/14\.3 By accepting this letter/);
    expect(office).not.toMatch(/14\.4/);
  });

  it('prints on the company letterhead, never the old address', () => {
    const text = renderBody(v2('offer_letter').body, { field_role: true }, VALUES).text;
    const pdf = renderLetterPdf(text, 'OFFER-2026-000001 - Offer letter').toString('latin1');
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('/Subtype /Image');
    expect(pdf).toContain('/Logo Do');
    expect(pdf).toContain('CIN: U78100KA2026PTC232414');
    expect(pdf).toContain('Registered office: No. 17, 18, Kh. No. 307, Prashanthnagar');
    // An old version-1 body starts with its own letterhead block and a wrong address: it is not printed.
    const old = renderLetterPdf('# LABOURA PRIVATE LIMITED\nNo. 1718, Artemus Heights, Prashant Nagar, Bengaluru 560011\n\nDear Ravi,\n\nBody text.', 'x').toString('latin1');
    expect(old).not.toContain('Artemus');
    expect(old).toContain('Body text.');
    if (process.env.LETTER_PDF_OUT) {
      for (const [key, field] of [['offer_letter', true], ['offer_letter', false], ['appointment_letter', true], ['appointment_letter', false]] as const) {
        const t = renderBody(v2(key).body, { field_role: field }, { ...VALUES, employee_code: field ? 'FA-00012' : 'CA-00031' }).text;
        writeFileSync(`${process.env.LETTER_PDF_OUT}/${key}-${field ? 'field' : 'call'}.pdf`, renderLetterPdf(t, `${key} sample`));
      }
    }
  });
});

describe('offer and appointment letters version 3 (16 Dec 2026: no insurance)', () => {
  const v = (key: string, version: number) => {
    const t = SEED_TEMPLATE_VERSIONS.find((s) => s.key === key && s.version === version);
    if (!t) throw new Error(`no version ${version} of ${key}`);
    return t;
  };

  it.each(['offer_letter', 'appointment_letter'])('%s version 3 mentions no insurance and is otherwise valid', (key) => {
    const t = v(key, 3);
    expect(t.body).not.toMatch(/insur/i);
    expect(scanBody(t.body).problems).toEqual([]);
    expect(t.body).toContain('limited to a maximum revenue of Rs. 15,00,000 (Rupees Fifteen Lakhs) per month');
  });

  it('offer version 3 differs from version 2 only in clause 7', () => {
    expect(v('offer_letter', 3).body).toContain('## 7. Leave and holidays\n\nLeave, including the Company\'s paid menstrual leave');
    expect(v('offer_letter', 3).body.replace(/## 7\.[\s\S]*?## 8\./, '')).toBe(v('offer_letter', 2).body.replace(/## 7\.[\s\S]*?## 8\./, ''));
  });

  it('appointment version 3 numbers its clauses 1 to 20 in order and points at the right clauses', () => {
    const body = v('appointment_letter', 3).body;
    const headings = [...body.matchAll(/^## (\d+)\. /gm)].map((m) => Number(m[1]));
    expect(headings).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    for (const n of headings) {
      const subs = [...body.matchAll(new RegExp(`(?:^|\\}\\})(${n})\\.(\\d+) `, 'gm'))];
      for (const s of subs) expect(body.indexOf(`## ${n}. `)).toBeLessThan(body.indexOf(`${n}.${s[2]} `, body.indexOf(`## ${n}. `)) + 1);
    }
    expect(body).toMatch(/^## 10\. Company policies and code of conduct/m);
    expect(body).toMatch(/^## 17\. Notice and termination/m);
    expect(body).toContain('in accordance with Clause 17.');
    expect(body).toContain('Clause 12 (Confidentiality and data protection) and Clause 13 (Call recording and monitoring)');
    expect(body).toMatch(/^12\.4 You consent to the Company collecting, storing and using your own personal information and documents for purposes connected with your employment, such as payroll, statutory compliance/m);
    expect(body).toMatch(/\{\{#field_role\}\}13\.3 The Company's field application/);
    expect(body).toMatch(/\{\{\^field_role\}\}13\.3 By accepting this letter/);
    expect(body).not.toMatch(/^21\./m);
    for (const role of [true, false]) expect(renderBody(body, { field_role: role }, VALUES).missing).toEqual([]);
  });
});
