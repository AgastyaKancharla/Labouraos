import { setV2Language, t2 } from './index';
import { shortRows, type ShortKind } from './shortRows';

/** The three app "In short" lists as the server renders them today (28 Dec 2026), bold marks left out. */
const JOB_SEEKER = [
  'Registering, looking at jobs and tapping Interested are free. You pay ₹499 once, and only when a real interview is waiting for you. It covers up to 3 interviews. Laboura is not your employer. The business that hires you is your employer and sets your salary.',
  'Our promise: if you go to your interviews and no business selects you within 30 days, you can ask for the full ₹499 back, with nothing taken off.',
  "Your ID is checked before you pay, never after. Your 30 days start when your ₹499 is in Laboura's bank. A forged or altered ID gets no refund.",
  'You choose which interviews you take. Saying no to an interview in the app, or not answering in time, is not a hit and does not end your refund.',
  "Your refund ends if you don't go to a booked interview, find a job on your own, stop wanting a job, or work at a business Laboura introduced you to without going through Laboura.",
  '3 "hits" switch off your profile. A hit is: not picking up (a morning call, an evening call and a WhatsApp or SMS on the same day), or not going to an interview. If our team offers you a suitable interview on a call, saying no or not replying in 24 hours is a hit too, and ends your refund. You can come back by paying ₹499 again.',
  "All calls go through Laboura's number and are recorded. Businesses never see your phone number.",
  'We check your ID using your Aadhaar Secure QR or a PAN, driving licence or voter ID. We never keep your full Aadhaar number or a picture of your Aadhaar card.',
  'You give six separate permissions (five required, one optional). You can withdraw them, but withdrawing the job permissions after paying ends your refund.',
];
const BUSINESS = [
  'Laboura introduces job seekers to you. You are the employer, not Laboura. Laboura does not promise that anyone will come, be selected, join or stay.',
  'Signing, posting jobs, looking at people and tapping Interested are free. You pay for a position only after you and a person both say yes. For each position you choose one of two plans.',
  "One interview: ₹499, plus 18% GST, for one person and one interview, with no replacement. The next person is a new payment. With replacement: 15% of one month's salary, plus 18% GST, for up to 3 people for that position, one after the other. Example: salary ₹20,000 → ₹3,540.",
  "Both plans are paid in full before the interview is fixed, by UPI to Laboura's company account. If the person does not come, one more interview for that position is free. If no interview can be arranged for that position, you can ask for the full amount back.",
  "With the 15% fee, a 90-day guarantee from the first employee's joining date: up to 2 free replacements. If we can't find a replacement within 15 days of your report, you get 100% of the fee back. The ₹499 plan has no guarantee.",
  'Report a worker leaving within 7 days, with a reason from the list in clause 11. Some reasons are not covered.',
  "No bypass: if you hire anyone Laboura introduced within 12 months without paying Laboura, you owe 22.5% of that person's first month's salary, plus 18% GST.",
  "Candidates' phone numbers are hidden, and calls go through Laboura's number and are recorded.",
  "Keep candidates' details private and use them only to hire for your vacancy.",
];
const PARTNER = [
  'You earn ₹150 when a job seeker you referred joins a job through Laboura. You earn nothing when they only register or pay.',
  'There is no payment yet for referring businesses, and never for referring yourself.',
  "The ₹150 is queued on the joining day, approved by the CEO or Finance, and paid daily by UPI or bank transfer from Laboura's company account, only to an account in your own name.",
  'Changing your payout details needs an OTP, and then there is a 48-hour wait before the next payout.',
  'TDS may be deducted once your yearly total crosses the legal limit, and you may need to give your PAN.',
  'You are not a Laboura employee or agent. Never take money from job seekers and never promise anyone a job.',
  'Calls with Laboura are recorded. We check your ID and take a selfie.',
];
const html = (lines: readonly string[]) => `<ul>${lines.map((line) => `<li>${line.replace(/'/g, '&#39;')}</li>`).join('')}</ul>`;

const TEXTS: [ShortKind, string[]][] = [
  ['job_seeker_terms', JOB_SEEKER],
  ['business_agreement', BUSINESS],
  ['referral_terms', PARTNER],
];

describe('the short rows above an agreed text', () => {
  afterEach(() => setV2Language('en'));

  it.each(TEXTS)('%s: every server line has a row and every number is filled, in every language', (kind, lines) => {
    const rows = shortRows(kind, html(lines));
    expect(rows).toHaveLength(7);
    for (const language of ['en', 'hi', 'kn', 'te', 'ta', 'ml'] as const) {
      setV2Language(language);
      for (const row of rows!) expect(`${t2(row.head, row.values)} ${t2(row.line, row.values)}`).not.toMatch(/[{}]/);
    }
  });

  it.each(TEXTS)('%s: one changed word, and there are no rows', (kind, lines) => {
    expect(shortRows(kind, html([lines[0]!.replace(/\w+/, 'Changed'), ...lines.slice(1)]))).toBeNull();
    expect(shortRows(kind, html([...lines, 'A new rule.']))).toBeNull();
    expect(shortRows(kind, html(lines.slice(1)))).toBeNull();
    expect(shortRows(kind, null)).toBeNull();
  });
});
