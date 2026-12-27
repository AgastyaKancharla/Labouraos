import { legalCompanyFrom, legalNumbersFrom, LegalDocumentService } from './legal-document.service';
import { LEGAL_DOCUMENT_VERSIONS, renderLegalDocument } from './legal-documents';

const POLICY = {
  activationFeePaise: 49_900, firstPaymentPaise: 9_900, jobSeekerGuaranteeDays: 30, offerReplyHours: 24, maxHits: 3, registrationLinkValidHours: 48, paymentOnlyLinkMinutes: 15,
  placementFeePercent: 15, gstPercent: 18, placementPaymentDueHours: 24, interviewResultEscalateHours: 24, replacementWindowDays: 60,
  maxFreeReplacements: 2, maxReplacementRejections: 2, replacementSearchDays: 15, claimReportDays: 7, claimDecisionHours: 48, noBypassMonths: 12,
  noBypassPenaltyPercent: 50, referralPayoutPaise: 20_000, payoutDetailsCoolingHours: 24, firstHireFeePaise: 49_900, firstHireRefundDays: 15,
  firstHireRefundTurnDowns: 3, companyLegalName: 'Laboura Private Limited', companyGstin: null, companyAddress: null, companyCin: null,
  grievanceOfficerName: null, grievanceOfficerPhone: null, grievanceOfficerEmail: null,
  appSeekerInterviews: 3, appSeekerPayHours: 24, appFullPlanPeople: 3, appFreeRebookings: 1,
};
const render = (key: 'job_seeker_terms' | 'business_agreement', app: boolean) =>
  renderLegalDocument(key, 'en', legalNumbersFrom(POLICY as never), legalCompanyFrom(POLICY as never), { twoPart: false, app });

describe("the app's own terms wording (paid interviews)", () => {
  it('job seeker: free to register, paid once when an interview waits, ID before the fee', () => {
    const t = render('job_seeker_terms', true);
    expect(t.summary[0]).toContain('Registering, looking at jobs and tapping Interested are free.');
    expect(t.summary[0]).toContain('up to <strong>3 interviews</strong>');
    expect(t.html).toContain('24 hours');
    for (const old of ['once to register', 'at least <strong>one suitable job offer</strong>', 'comes after the payment', 'registration is paused. If your ID']) expect(t.summaryHtml + t.bodyHtml).not.toContain(old);
    expect(t.html).not.toMatch(/\{\{|unlock/i);
    // Saying no in the app costs nothing: no offer rule from a call may read as if it did.
    expect(t.summaryHtml).toContain('is not a hit and does not end your refund');
    expect(t.summaryHtml).not.toContain('if you say no to a suitable offer');
    expect(t.bodyHtml).toContain('letting its time pass, is not a hit');
  });

  it('business: pays after a match, one interview or up to 3 people with replacement', () => {
    const t = render('business_agreement', true);
    expect(t.summaryHtml).toContain('₹499, plus 18% GST');
    expect(t.summaryHtml).toContain('up to 3 people');
    expect(t.bodyHtml).toContain('Before your first payment');
    expect(t.html).not.toContain('paid right after you sign');
    expect(t.html).not.toMatch(/\{\{/);
  });

  it('business: nothing is promised that the app or the team does not do (legal check, 27 Dec 2026)', () => {
    const { html } = render('business_agreement', true);
    for (const promise of [
      'attends your first interview', 'No candidates are shown until', 'by 8 PM the same day', 'Kannada, Hindi and English', 'by OTP', 'enters the OTP',
      '2 or 3 matching candidates', 'verified job seekers', 'checked online', 'a GST invoice is created', 'plus GST)', 'only on our instructions',
    ]) expect(html).not.toContain(promise);
    for (const said of ['What Laboura does not promise', 'Data Protection Board of India', 'only the <strong>owner</strong>', 'Accepting in the Laboura app', 'TeleCMI']) expect(html).toContain(said);
    // The agreement staff send is as it was.
    expect(render('business_agreement', false).html).toContain('attends your first interview');
  });

  it('the version is not raised, and the normal text is untouched', () => {
    for (const key of ['job_seeker_terms', 'business_agreement'] as const) {
      expect(render(key, true).version).toBe(LEGAL_DOCUMENT_VERSIONS[key]);
      expect(render(key, true).hash).not.toBe(render(key, false).hash);
    }
    expect(render('job_seeker_terms', false).html).toContain('once to register');
  });

  it('used only for the app, and only while the switch is on', async () => {
    const service = (on: boolean) => new LegalDocumentService({} as never, { current: async () => POLICY } as never, { isOn: async (key: string) => on && key === 'app_interviews' } as never);
    const normal = render('job_seeker_terms', false).hash;
    expect((await service(true).publicDocument('job_seeker_terms', 'en')).hash).toBe(normal);
    expect((await service(false).publicDocument('job_seeker_terms', 'en', true)).hash).toBe(normal);
    expect((await service(true).publicDocument('job_seeker_terms', 'en', true)).hash).toBe(render('job_seeker_terms', true).hash);
  });
});
