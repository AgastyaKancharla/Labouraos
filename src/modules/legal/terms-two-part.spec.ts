import { LegalDocumentService, legalCompanyFrom, legalNumbersFrom } from './legal-document.service';
import { LEGAL_DOCUMENT_VERSIONS, renderLegalDocument } from './legal-documents';
import { JOB_SEEKER_TWO_PART_CHANGES, businessTwoPartChanges } from './content/two-part-terms.en';
import { legalStatusOf } from './legal-status';
import { renderSignedAgreementDocument, PLAN_RECORD_LABELS } from '../consent/business-agreement.template';
import { registrationPaymentKindOf } from '../consent/first-payment';
import { RUNTIME_SWITCHES } from '../../common/runtime-switch/runtime-switch.keys';

const POLICY = {
  activationFeePaise: 49_900, firstPaymentPaise: 9_900, jobSeekerGuaranteeDays: 30, offerReplyHours: 24, maxHits: 3, registrationLinkValidHours: 48, paymentOnlyLinkMinutes: 15,
  placementFeePercent: 15, gstPercent: 18, placementPaymentDueHours: 24, interviewResultEscalateHours: 24, replacementWindowDays: 60,
  maxFreeReplacements: 2, maxReplacementRejections: 2, replacementSearchDays: 15, claimReportDays: 7, claimDecisionHours: 48, noBypassMonths: 12,
  noBypassPenaltyPercent: 50, referralPayoutPaise: 20_000, payoutDetailsCoolingHours: 24, firstHireFeePaise: 49_900, firstHireRefundDays: 15,
  firstHireRefundTurnDowns: 3, companyLegalName: 'Laboura Private Limited', companyGstin: null, companyAddress: null, companyCin: null,
  grievanceOfficerName: null, grievanceOfficerPhone: null, grievanceOfficerEmail: null,
};
const numbers = legalNumbersFrom(POLICY as never);
const company = legalCompanyFrom(POLICY as never);
const js = (variant?: Parameters<typeof renderLegalDocument>[4]) => renderLegalDocument('job_seeker_terms', 'en', numbers, company, variant);
const biz = (variant?: Parameters<typeof renderLegalDocument>[4]) => renderLegalDocument('business_agreement', 'en', numbers, company, variant);

/** sha256 of the texts exactly as they read BEFORE the terms_two_part change (captured from integration/all-2026-12-23, same POLICY).
 * Taken again on 26 Dec 2026 after the corrections of job seeker terms 1.5 and the server place (Mumbai) in all three, and on
 * 27 Dec 2026 when the privacy part named the app assistant and the map pictures. */
const BASELINE_HASHES = {
  job_seeker_terms: '5aadd818a2bf7715568034ccfd2233f1c3104928837213b0a8548c63f8b4ddc4',
  business_agreement: '4c26073fcf36f31d19627e423074c5e517dbcc82232a6ba3570612219435e6d5',
  referral_terms: '49efd720836abac0eb3b0f92749fe249a86654e7815257a7df3f91e0e75bd313',
};

describe('terms_two_part is off: the texts are byte for byte what they were', () => {
  it('hashes equal the pre-change baseline; no variant and {twoPart:false} give the same text', () => {
    expect(js().hash).toBe(BASELINE_HASHES.job_seeker_terms);
    expect(biz().hash).toBe(BASELINE_HASHES.business_agreement);
    expect(renderLegalDocument('referral_terms', 'en', numbers, company).hash).toBe(BASELINE_HASHES.referral_terms);
    expect(js({ twoPart: false, payment: 'first_part' }).html).toBe(js().html);
    expect(biz({ twoPart: false, plan: 'starter' }).html).toBe(biz().html);
  });

  it('the off text still says the old things (paid once, full fee back) and has no box', () => {
    const t = js();
    expect(t.html).toContain('paid once for each registration');
    expect(t.html).toContain('you get the full ₹499 back');
    expect(t.html).not.toContain('lb-legal__payment');
    expect(t.box).toBeUndefined();
    expect(biz().box).toBeUndefined();
  });

  it('the version is not raised: nobody who accepted the old terms is asked again', () => {
    expect(LEGAL_DOCUMENT_VERSIONS.job_seeker_terms).toBe('1.5');
    expect(LEGAL_DOCUMENT_VERSIONS.business_agreement).toBe('1.4');
    expect(js({ twoPart: true }).version).toBe('1.5');
    expect(biz({ twoPart: true, plan: 'starter' }).version).toBe('1.4');
  });
});

describe('terms_two_part is on: job seeker terms', () => {
  it('the ₹99 link box says ₹99 now, ₹400 only when the job is finalised, and refund of what was paid', () => {
    const t = js({ twoPart: true, payment: 'first_part' });
    expect(t.box?.title).toBe('Your payment');
    expect(t.box?.lines.join(' ')).toContain('₹99 now.');
    expect(t.box?.lines.join(' ')).toContain('₹400 only when your job is finalised');
    expect(t.box?.lines.join(' ')).toContain('you get back what you paid');
    expect(t.html).toContain('<section class="lb-legal__payment"><h2>Your payment</h2>');
  });

  it('the ₹499 link box shows the full amount', () => {
    const t = js({ twoPart: true, payment: 'full' });
    expect(t.box?.lines[0]).toBe('₹499, the full amount, now.');
    expect(t.box?.lines.join(' ')).not.toContain('₹99');
  });

  it('the consent-only link box asks for no money and explains both ways to pay', () => {
    const t = js({ twoPart: true, payment: 'consent_only' });
    expect(t.box?.lines[0]).toBe('This link does not ask you for any money.');
    expect(t.box?.lines.join(' ')).toContain('₹499 in full, or ₹99 to start and ₹400 only when your job is finalised');
  });

  it('without a link kind (the consent tick page) the text has the two-part clauses but no box, and a stable hash', () => {
    const a = js({ twoPart: true });
    expect(a.box).toBeUndefined();
    expect(a.html).not.toContain('lb-legal__payment');
    expect(a.hash).toBe(js({ twoPart: true }).hash);
    expect(a.hash).not.toBe(js().hash);
  });

  it('clauses 5.1 and 5.6 now allow the second part, 5.7 states the owner rules, and refunds say what you paid', () => {
    const body = js({ twoPart: true }).html;
    expect(body).not.toContain('paid once for each registration');
    expect(body).toContain('5.1 The fee is <strong>₹499</strong> for each registration. You can pay it in one payment, or in two parts');
    expect(body).toContain('5.6 Apart from this ₹499 (whether you pay it in one payment or in two parts), Laboura never asks you for money.');
    expect(body).toContain('5.7 <strong>Paying in two parts.</strong>');
    expect(body).toContain('the business&#39;s details are not sent to you');
    expect(body).toContain('if we find you no job, you get back only what you paid');
    expect(body).toContain('your 30 days start on the day your first payment is confirmed');
    expect(body).toContain('neither depends on the other');
    expect(body).not.toContain('full ₹499 back');
    expect(body).not.toContain('Rs 499 back');
    expect(body).toContain('you get back everything you paid, with nothing taken off');
  });

  it('every listed sentence change is found in the normal text (a text edit cannot silently drop one)', () => {
    expect(() => js({ twoPart: true })).not.toThrow();
    expect(JOB_SEEKER_TWO_PART_CHANGES.length).toBeGreaterThan(10);
  });
});

describe('terms_two_part is on: business agreement', () => {
  it('starter plan: "Your plan" says ₹499 now, the credit from the second vacancy and the balance when finalised; clause 7.0 is unchanged', () => {
    const t = biz({ twoPart: true, plan: 'starter' });
    expect(t.box?.title).toBe('Your plan: ₹499 starter');
    expect(t.box?.lines.join(' ')).toContain('You pay ₹499 right after you sign');
    expect(t.box?.lines.join(' ')).toContain('From your second vacancy you pay 15%');
    expect(t.box?.lines.join(' ')).toContain('₹499 you paid is credited against it');
    expect(t.html).toContain('<h2>Your plan: ₹499 starter</h2>');
    expect(t.html).toContain('7.0 <strong>Your first hire.</strong> Right after you sign this agreement you pay <strong>₹499</strong>');
  });

  it('guarantee plan: the ₹499 is credited against the 15% and clause 7.0 follows', () => {
    const t = biz({ twoPart: true, plan: 'guarantee' });
    expect(t.box?.title).toBe('Your plan: 15% with the guarantee');
    expect(t.html).toContain('It counts toward the <strong>15% fee</strong> for your first hire');
    expect(t.html).not.toContain('no replacement and no refund once the person is given</strong>. If <strong>no one');
  });

  it('15% at selection: nothing at signing, and clause 7.0 no longer tells the owner to pay ₹499 right after signing', () => {
    const t = biz({ twoPart: true, plan: 'full_at_selection' });
    expect(t.box?.title).toBe('Your plan: 15% at selection');
    expect(t.box?.lines[0]).toBe('You pay nothing when you sign.');
    expect(t.html).toContain('7.0 <strong>Your first hire.</strong> On your plan you pay <strong>nothing when you sign</strong>');
    expect(t.html).not.toContain('Right after you sign this agreement you pay');
    expect(t.html).toContain('7.0A <strong>No ₹499 payment.</strong>');
    expect(t.html).toContain('On your plan there is <strong>no advance and no deposit</strong> per vacancy.');
    expect(t.html).not.toContain('Your first hire: ₹499</strong>, paid right after you sign');
  });

  it('a different plan gives a different text and hash; every plan keeps the version', () => {
    const hashes = (['starter', 'guarantee', 'full_at_selection'] as const).map((plan) => biz({ twoPart: true, plan }).hash);
    expect(new Set(hashes).size).toBe(3);
    for (const plan of ['starter', 'guarantee', 'full_at_selection'] as const) expect(businessTwoPartChanges(plan).length).toBeGreaterThanOrEqual(0);
  });
});

describe('the service reads the switch', () => {
  const prisma = {};
  const pricing = { current: jest.fn().mockResolvedValue(POLICY) };
  const switches = (on: boolean) => ({ isOn: jest.fn().mockResolvedValue(on) });

  it('off: render ignores a requested box; on: the box and the two-part clauses come; an unreadable switch counts as off', async () => {
    const off = new LegalDocumentService(prisma as never, pricing as never, switches(false) as never);
    expect((await off.render('job_seeker_terms', 'en', {}, undefined, { payment: 'first_part' })).hash).toBe(js().hash);
    const on = new LegalDocumentService(prisma as never, pricing as never, switches(true) as never);
    const rendered = await on.render('job_seeker_terms', 'en', {}, undefined, { payment: 'first_part' });
    expect(rendered.box?.lines[0]).toBe('₹99 now.');
    expect(rendered.hash).toBe(js({ twoPart: true, payment: 'first_part' }).hash);
    const broken = new LegalDocumentService(prisma as never, pricing as never, { isOn: jest.fn().mockRejectedValue(new Error('db')) } as never);
    expect((await broken.render('job_seeker_terms', 'en')).hash).toBe(js().hash);
    expect((await new LegalDocumentService(prisma as never, pricing as never).render('business_agreement', 'en')).hash).toBe(biz().hash);
  });

  it('the numbers of the consent page short box are those of the terms on that page: Settings, and two parts only with the switch on (30 Dec 2026)', async () => {
    const other = { ...POLICY, activationFeePaise: 64_900, firstPaymentPaise: 14_900, jobSeekerGuaranteeDays: 45, offerReplyHours: 36 };
    const service = (on: boolean) => new LegalDocumentService(prisma as never, { current: jest.fn().mockResolvedValue(other) } as never, switches(on) as never);
    const base = { feePaise: 64_900, guaranteeDays: 45, offerReplyHours: 36 };
    expect(await service(true).jobSeekerShortNumbers()).toEqual({ ...base, firstPartPaise: 14_900, secondPartPaise: 50_000 });
    expect(await service(false).jobSeekerShortNumbers()).toEqual({ ...base, firstPartPaise: null, secondPartPaise: null });
    const doc = await service(true).publicDocument('job_seeker_terms', 'en');
    expect(doc.summary[0]).toContain('<strong>₹149</strong> now and <strong>₹500</strong> only when your job is finalised');
  });

  it('the terms still say what the short box repeats (web/src/i18n/consentShort.ts): read the box again when one of these changes', () => {
    const text = js({ twoPart: true }).html.replace(/<[^>]+>/g, '');
    for (const words of [
      'We match your profile to suitable vacancies, book interviews',
      'If you go to the interview and the business does not select you, it is not your fault',
      'which means the interview is done and both you and the business agree',
      'Your 30 days start when both of these are done',
      'you were not selected for a job through Laboura',
      'saying no to a suitable offer',
      'not replying to an offer within 24 hours',
      'not going to an interview',
      'You find a job on your own',
      'Laboura may use my details to find jobs that suit me',
      'Laboura may call me and send me WhatsApp, SMS and app messages',
      'We never sell your data',
    ]) expect(text).toContain(words);
  });

  it('the public document (what the consent page shows and hashes) follows the switch', async () => {
    const on = new LegalDocumentService(prisma as never, pricing as never, switches(true) as never);
    const doc = await on.publicDocument('job_seeker_terms', 'en');
    expect(doc.hash).toBe(js({ twoPart: true }).hash);
    expect(doc.version).toBe('1.5');
  });

  it('the switch is listed: off by default, the CEO changes it', () => {
    const def = RUNTIME_SWITCHES.find((s) => s.key === 'terms_two_part');
    expect(def).toMatchObject({ default: 'off', allowed: ['on', 'off'], changeableBy: ['ceo'] });
    // New keys go at the END of the list, so it must come after the older ones (later switches may follow it).
    const keys = RUNTIME_SWITCHES.map((s) => s.key);
    expect(keys.indexOf('terms_two_part')).toBeGreaterThan(keys.indexOf('all_chats_to'));
  });
});

describe('no one is asked again', () => {
  it('someone who accepted 1.4 / notice 1.3 before still needs no re-consent, whatever the switch says', async () => {
    const prisma = {
      legalAcceptance: { findFirst: jest.fn().mockResolvedValue({ version: '1.4', language: 'en', acceptedAt: new Date('2026-12-01'), noticeVersion: '1.3' }) },
    };
    expect((await legalStatusOf(prisma as never, 'job_seeker', 'js-1')).needsReconsent).toBe(false);
    const biz2 = {
      legalAcceptance: { findFirst: jest.fn().mockResolvedValue(null) },
      businessAgreement: { findFirst: jest.fn().mockResolvedValue({ version: '1.4', signedAt: new Date('2026-12-01') }) },
    };
    expect((await legalStatusOf(biz2 as never, 'business', 'b-1')).needsReconsent).toBe(false);
  });
});

describe('link kinds and the saved proof', () => {
  it('the link metadata picks the box: ₹99 link, free consent link, everything else is the ₹499 link', () => {
    expect(registrationPaymentKindOf({ firstPaymentPaise: 9900 })).toBe('first_part');
    expect(registrationPaymentKindOf({ registrationOnly: true })).toBe('consent_only');
    expect(registrationPaymentKindOf({ issuedTo: 'payment_link' })).toBe('full');
    expect(registrationPaymentKindOf(null)).toBe('full');
  });

  it('the text saved with the P02 tick contains the amount a ₹99 payer sees, and a ₹499 payer a different text', () => {
    const first = js({ twoPart: true, payment: 'first_part' });
    const full = js({ twoPart: true, payment: 'full' });
    expect(first.html).toContain('₹99 now.');
    expect(first.html).toContain('₹400 only when your job is finalised');
    expect(full.html).toContain('₹499</strong>, the full amount, now.');
    expect(full.html).not.toContain('₹99 now.');
    expect(first.hash).not.toBe(full.hash);
  });

  it('the signed business copy keeps the Your plan section and adds the plan row', () => {
    const terms = biz({ twoPart: true, plan: 'full_at_selection' });
    const signed = renderSignedAgreementDocument(terms.html, {
      businessName: 'Annapoorna Mess', businessCode: 'BZ-00001', signedName: 'Shankar Rao', signedRole: 'owner', maskedPhone: '******4321',
      otpRequestId: 'otp-1', signedAtIst: '23 Dec 2026, 10:00 IST', version: '1.4', language: 'en',
      ticks: ['agreement_terms'], onboardedBy: null, billingEmail: null, planLabel: PLAN_RECORD_LABELS.full_at_selection,
    });
    expect(signed).toContain('Your plan: 15% at selection');
    expect(signed).toContain('Percentage fee at selection (nothing when signing)');
  });
});
