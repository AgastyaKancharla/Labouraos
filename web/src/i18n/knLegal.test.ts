import { describe, expect, it } from 'vitest';
import { kannadaTermsLines, kannadaTickGist } from './knLegal';

/*
 * The server's English "In short" for job seeker terms 1.4, business agreement 1.4 and referral terms 1.0, rendered by
 * renderLegalDocument with ₹499 fees, 30 / 15 / 60 days, 24 hours, 3 hits, 15% + 18% GST, 50% no-bypass penalty, ₹200
 * reward (copied from src/modules/legal so the Kannada key points are checked against the real wording).
 */
const JOB_SEEKER = "<section class=\"lb-legal__short\"><h2>In short</h2><ul><li>You pay <strong>₹499</strong> once to register. Laboura is <strong>not your employer</strong>. The business that hires you is your employer and sets your salary.</li><li><strong>Our promise:</strong> within <strong>30 days</strong> of your registration being complete — your ₹499 in Laboura&#39;s bank <strong>and</strong> your ID verified — we give you at least <strong>one suitable job offer</strong> (a confirmed interview), <strong>or you get the full ₹499 back</strong>, with nothing taken off.</li><li><strong>Your 30 days start only after your government ID is verified.</strong> Until then your registration is paused. If your ID cannot be verified (or shows you are under 18), you can ask for the full ₹499 back. A forged or altered ID gets no refund.</li><li>&quot;Suitable&quot; means: your trade, a salary at or above the floor you saw and ticked before paying, within your travel distance, your shift, and a real business with a real interview time.</li><li><strong>Your refund ends</strong> if you say no to a suitable offer, don&#39;t reply to an offer within <strong>24 hours</strong>, don&#39;t go to a booked interview, find a job on your own, stop wanting a job, or work at a business Laboura introduced you to without going through Laboura.</li><li><strong>3 &quot;hits&quot; switch off your profile.</strong> A hit is: not picking up (a morning call, an evening call and a WhatsApp or SMS on the same day), saying no to a suitable offer, not replying in 24 hours, or not going to an interview. You can come back by paying ₹499 again.</li><li>All calls go through Laboura&#39;s number and are <strong>recorded</strong>. <strong>Businesses never see your phone number.</strong></li><li>We check your ID using your <strong>Aadhaar Secure QR</strong> or a <strong>PAN, driving licence or voter ID</strong>. We never keep your full Aadhaar number or a picture of your Aadhaar card.</li><li>You give six separate permissions (five required, one optional). You can withdraw them, but withdrawing the job permissions after paying ends your refund.</li></ul></section>";
const BUSINESS = "<section class=\"lb-legal__short\"><h2>In short</h2><ul><li>Laboura introduces verified job seekers to you. <strong>You are the employer</strong>, not Laboura.</li><li><strong>Your first hire: ₹499</strong>, paid right after you sign, before we send profiles. It covers your <strong>first person only</strong>, with <strong>no replacement and no refund</strong> once the person is given. If no one is selected within <strong>15 days</strong> of your payment, you get the ₹499 back, unless you turned down <strong>3 suitable people</strong>.</li><li><strong>Every hire after the first, or your first hire with the guarantee: 15% of the agreed first month&#39;s gross salary, plus 18% GST.</strong> Example: salary ₹20,000 → fee ₹3,540. For your first hire, the ₹499 you paid counts toward it: you pay ₹3,041 more.</li><li><strong>Pay the 15% when you select</strong> a candidate, within <strong>24 hours</strong> of the payment link, by UPI to Laboura&#39;s company account. The joining date is confirmed only after your payment reaches our bank.</li><li><strong>With the 15% fee, a 60-day guarantee</strong> from the first employee&#39;s joining date: up to <strong>2 free replacements</strong>. If we can&#39;t find a replacement within <strong>15 days</strong> of your report, you get <strong>100% of the fee back</strong>. You can add it to a ₹499 first hire while that worker is still with you.</li><li><strong>Report a worker leaving within 7 days</strong>, with a reason from the list in clause 11. Some reasons are not covered.</li><li><strong>No bypass:</strong> if you hire anyone Laboura introduced within <strong>12 months</strong> without paying Laboura, you owe <strong>22.5% of that person&#39;s first month&#39;s salary, plus 18% GST</strong>.</li><li>Candidates&#39; phone numbers are hidden, and <strong>calls go through Laboura&#39;s number and are recorded</strong>.</li><li>Keep candidates&#39; details private and use them only to hire for your vacancy.</li></ul></section>";
const REFERRAL = "<section class=\"lb-legal__short\"><h2>In short</h2><ul><li>You earn <strong>₹200</strong> when a job seeker you referred <strong>joins a job</strong> through Laboura. You earn nothing when they only register or pay.</li><li>There is <strong>no payment yet for referring businesses</strong>, and <strong>never</strong> for referring yourself.</li><li>The ₹200 is queued on the joining day, approved by the CEO or Finance, and <strong>paid daily</strong> by UPI or bank transfer from Laboura&#39;s company account, <strong>only to an account in your own name</strong>.</li><li>Changing your payout details needs an OTP, and then there is a <strong>24-hour wait</strong> before the next payout.</li><li><strong>TDS</strong> may be deducted once your yearly total crosses the legal limit, and you may need to give your PAN.</li><li>You are <strong>not a Laboura employee or agent</strong>. <strong>Never take money from job seekers</strong> and never promise anyone a job.</li><li>Calls with Laboura are <strong>recorded</strong>. We check your ID and take a selfie.</li></ul></section>";

const plain = (html: string) => html.replace(/<\/li>/g, '\n').replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');

describe('Kannada key points of the legal texts (no Kannada legal text exists; English stays official)', () => {
  it('job seeker terms: every point, with the fee, the 30 days, the reply hours and the hits from the English', () => {
    const lines = kannadaTermsLines('job_seeker_terms', plain(JOB_SEEKER), '1.4');
    expect(lines).toHaveLength(9);
    expect(lines[0]).toContain('₹499');
    expect(lines[1]).toContain('30');
    expect(lines.join(' ')).toContain('24');
    expect(lines[5]).toMatch(/^3 /);
    expect(lines.join(' ')).not.toMatch(/\{\w+\}/);
  });

  it('business agreement: the ₹499, the refund days, the percentage with GST, the guarantee and the no-bypass charge', () => {
    const lines = kannadaTermsLines('business_agreement', plain(BUSINESS), '1.4');
    expect(lines).toHaveLength(9);
    const all = lines.join(' ');
    for (const part of ['₹499', '15 ', '15% + 18% GST', '24 ', '60 ', '2 ', '7 ', '12 ', '22.5% + 18% GST', '100%']) expect(all).toContain(part);
    expect(all).not.toMatch(/\{\w+\}/);
  });

  it('with GST off the percentage carries no GST words', () => {
    const noGst = plain(BUSINESS).replace(/, plus 18% GST/g, '');
    const all = kannadaTermsLines('business_agreement', noGst, '1.4').join(' ');
    expect(all).toContain('15%.');
    expect(all).not.toContain('GST.');
  });

  it('referral terms: the reward and the waiting hours', () => {
    const lines = kannadaTermsLines('referral_terms', plain(REFERRAL), '1.0');
    expect(lines).toHaveLength(7);
    expect(lines[0]).toContain('₹200');
    expect(lines.join(' ')).toContain('24 ');
  });

  it('a point whose number is not in the English is left out, never guessed; another version gets the "not ready" line', () => {
    const lines = kannadaTermsLines('referral_terms', 'nothing here', '1.0');
    expect(lines.join(' ')).not.toContain('₹');
    expect(lines.length).toBeLessThan(7);
    expect(kannadaTermsLines('job_seeker_terms', plain(JOB_SEEKER), '9.9')).toHaveLength(1);
  });

  it('every consent box has its meaning in Kannada', () => {
    for (const purpose of ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'job_updates', 'promotions']) {
      expect(kannadaTickGist('job_seeker_terms', purpose)).toBeTruthy();
    }
    for (const purpose of ['agreement_terms', 'call_recording', 'aadhaar_verification']) expect(kannadaTickGist('referral_terms', purpose)).toBeTruthy();
    expect(kannadaTickGist('job_seeker_terms', 'unknown')).toBeNull();
  });
});

describe('terms_two_part: the Kannada key points still render with the two-part English', () => {
  const TWO_PART = plain(JOB_SEEKER)
    .replace('You pay ₹499 once to register.', 'You pay ₹499 to register: all at once, or ₹99 now and ₹400 only when your job is finalised.')
    .replace("your ₹499 in Laboura's bank", "your first payment in Laboura's bank")
    .replace('or you get the full ₹499 back', 'or you get back everything you paid')
    .replace('you can ask for the full ₹499 back', 'you can ask for everything you paid back');

  it('all nine points are there, with ₹499, ₹99 and ₹400 from the English, and no unfilled {name}', () => {
    const lines = kannadaTermsLines('job_seeker_terms', TWO_PART, '1.4');
    expect(lines).toHaveLength(9);
    expect(lines[0]).toContain('₹499');
    expect(lines[0]).toContain('₹99');
    expect(lines[0]).toContain('₹400');
    expect(lines.join(' ')).not.toMatch(/\{\w+\}/);
    expect(lines[1]).not.toContain('ಪೂರ್ತಿ ₹499');
  });

  it('the normal English still gives the normal Kannada lines', () => {
    const lines = kannadaTermsLines('job_seeker_terms', plain(JOB_SEEKER), '1.4');
    expect(lines).toHaveLength(9);
    expect(lines[0]).toContain('ಒಂದೇ ಸಲ');
  });
});
