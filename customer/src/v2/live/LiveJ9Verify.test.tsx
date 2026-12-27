import { Linking } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import { PIN_PROOF, type LegalDocumentView, type ProfileDetails, type ProfileSummary } from '@/api/types';
import { router, searchParams } from '@/test/expo-router-mock';
import { readToEnd } from '@/test/readToEnd';
import { account, bizProfile, jsHome, jsProfile, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { mockStepsApi } from '@/verify/mockSteps';
import { PAGE_PASS_REQUEST_ID, type StepsApi } from '@/verify/stepsApi';
import { StepsApiProvider } from '@/verify/StepsApiProvider';
import { V2Provider } from '../store';
import LiveJ9Verify, { kindOf } from './LiveJ9Verify';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const TOKEN = 'b'.repeat(64);
/** The server's switch for paying in the app (GET /config `appPayments`). */
let payOn = false;

/** What the server has of him (made up), for the ID card. */
const details: ProfileDetails = {
  profileId: 'p-js', kind: 'job_seeker', code: 'JS-1234', canEdit: true, locked: {},
  values: { name: 'Ravi K', locality: 'BTM Layout', travelDistanceKm: 5, trades: [{ trade: 'Cook', years: 4 }], minSalary: 1_600_000, salaryPeriod: 'monthly', shiftPreference: 'day', jobType: 'full_time', spokenLanguages: ['Kannada', 'Hindi'] },
};

/** No page of this visit says a word about a fee (his ID card may say the salary he wants). */
const noFee = () => expect(screen.queryByText(/\bfee\b|₹499|to pay\b|UPI/i)).toBeNull();

function spied(withoutCode = true): jest.Mocked<StepsApi> {
  const steps = mockStepsApi(0, undefined, { withoutCode });
  for (const key of Object.keys(steps) as (keyof StepsApi)[]) jest.spyOn(steps, key);
  return steps as jest.Mocked<StepsApi>;
}

async function draw(kind: 'job_seeker' | 'business' | 'referral_partner', steps: StepsApi, sheetLink: () => Promise<{ url: string }> = async () => ({ url: `https://app.test/p/x/${TOKEN}` }), more: Parameters<typeof fakeApi>[0] = {}, own: Partial<ProfileSummary> = {}, extra: Record<string, string> = {}) {
  searchParams.current = { ...(kind === 'job_seeker' ? {} : { for: kind }), ...extra };
  const profile = { ...(kind === 'job_seeker' ? jsProfile : kind === 'business' ? bizProfile : refProfile), ...own };
  const api = fakeApi({ sheetLink, profileDetails: async () => details, requestCallback: async () => ({ id: 'cb-1' }), ...(payOn ? { config: async () => ({ googleSignIn: true, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: true, appPayments: true }) } : {}), ...more });
  await renderWithApp(
    <V2Provider>
      <StepsApiProvider api={steps}>
        <LiveJ9Verify />
      </StepsApiProvider>
    </V2Provider>,
    { api, account: account({ pinSet: true, phoneVerified: false, profiles: [profile] }), activeProfileId: profile.id },
  );
  return api;
}

async function scan(text: string) {
  await fireEvent.press(await screen.findByTestId('id-scan'));
  const start = screen.queryByTestId('qr-start'); // the scanner's first page
  if (start) await fireEvent.press(start);
  await screen.findByTestId('qr-scanner');
  await act(async () => {
    (globalThis as unknown as { __scanQr: (value: string) => void }).__scanQr(text);
  });
  await fireEvent.press(await screen.findByTestId('id-continue'));
}

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

describe('connected "Finish your sign-up" (LiveJ9Verify)', () => {
  it('job seeker: permission, selfie and ID check with no code, and never a payment', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const steps = spied();
    const api = await draw('job_seeker', steps);
    await waitFor(() => expect(api.sheetLink).toHaveBeenCalledWith('p-js', 'registration'));

    // The server opened his own link without a code: straight to the permission step.
    expect(await screen.findByTestId('reg-consent')).toBeTruthy();
    expect(screen.queryByTestId('reg-code')).toBeNull();
    expect(screen.getByTestId('reg-consent-agree')).toBeDisabled();
    const required = ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'agreement_terms'];
    await readToEnd('reg-consent-legal-full');
    for (const p of required) await fireEvent.press(screen.getByTestId(`reg-consent-tick-${p}`));
    await fireEvent.press(screen.getByTestId('reg-consent-agree'));
    await waitFor(() => expect(steps.submitConsent).toHaveBeenCalledWith(TOKEN, PAGE_PASS_REQUEST_ID, required, 'mock-hash'));

    await fireEvent.press(await screen.findByTestId('reg-selfie-camera-take'));
    await fireEvent.press(await screen.findByTestId('reg-selfie-camera-use'));
    await waitFor(() => expect(steps.registrationSelfie).toHaveBeenCalledTimes(1));

    // The server's next step is the fee: this build goes on to the ID check instead.
    expect(await screen.findByTestId('reg-id')).toBeTruthy();
    expect(screen.queryByTestId('reg-pay')).toBeNull();
    // The e-Aadhaar PDF opens a web page that goes on to the payment: not offered here.
    expect(screen.queryByTestId('id-pdf')).toBeNull();
    await scan('<qr text>');
    await waitFor(() => expect(steps.registrationAadhaarQr).toHaveBeenCalledWith(TOKEN, PAGE_PASS_REQUEST_ID, '<qr text>'));

    // The end says that nothing more is needed: not a word about a fee, with the switches off as on an old server.
    expect(await screen.findByTestId('j9-later')).toHaveTextContent(/Your ID check is done.*Nothing more is needed from you now/);
    noFee();
    // His own card, from the server's details, verified only now.
    expect(await screen.findByText('Ravi K')).toBeTruthy();
    expect(screen.getByText('Cook · 4 years')).toBeTruthy();
    expect(screen.getByText('BTM Layout · up to 5 km from home')).toBeTruthy();
    expect(screen.getByText('Verified')).toBeTruthy();
    for (const call of [steps.acceptRegistrationTerms, steps.registrationTerms, steps.paymentSummary, steps.utrHint, steps.sendPaymentOnlyLink, steps.sendLinkOtp]) expect(call).not.toHaveBeenCalled();
    expect(openURL).not.toHaveBeenCalled();

    expect(screen.queryByTestId('j9-call')).toBeNull();
    await fireEvent.press(screen.getByTestId('j9-home'));
    expect(router.replace).toHaveBeenCalledWith('/v2/J2Home');
  });

  it('job seeker: someone who comes back sees what is done and why each step is there, and no word about a fee', async () => {
    const steps = spied();
    await steps.submitConsent(TOKEN, PAGE_PASS_REQUEST_ID, []);
    await steps.registrationSelfie(TOKEN, PAGE_PASS_REQUEST_ID, { uri: 'file:///s.jpg', name: 'selfie.jpg', type: 'image/jpeg' });
    await draw('job_seeker', steps);
    expect(await screen.findByTestId('reg-resume')).toHaveTextContent(/1\. Take a selfie.*Done.*2\. Show your ID.*To do.*It shows you are a real person/);
    expect(screen.getByText('One short step')).toBeTruthy();
    noFee();
    await fireEvent.press(screen.getByTestId('reg-resume-continue'));
    expect(await screen.findByTestId('reg-id')).toBeTruthy();
    expect(screen.getByText('Step 2 of 2')).toBeTruthy();
    noFee();
  });

  it('"Do it later" goes home, and nothing is sent', async () => {
    const steps = spied();
    await steps.submitConsent(TOKEN, PAGE_PASS_REQUEST_ID, []);
    await draw('job_seeker', steps);
    await fireEvent.press(await screen.findByTestId('j9-do-later'));
    expect(router.replace).toHaveBeenCalledWith('/v2/J2Home');
    expect(steps.registrationSelfie).not.toHaveBeenCalled();
  });

  it('a genuine Aadhaar with a different name: the page says that the team is checking it, with the way home', async () => {
    const steps = spied();
    await steps.submitConsent(TOKEN, PAGE_PASS_REQUEST_ID, []);
    await steps.registrationSelfie(TOKEN, PAGE_PASS_REQUEST_ID, { uri: 'file:///s.jpg', name: 'selfie.jpg', type: 'image/jpeg' });
    const status = steps.registrationStatus.getMockImplementation()!;
    steps.registrationAadhaarQr.mockImplementation(async () => {
      steps.registrationStatus.mockImplementation(async (...args) => {
        const now = await status(...args);
        return now.otpRequired ? now : { ...now, idCheck: { waitingForTeamLead: true, lastResult: 'name_mismatch' as const, partlyVerified: true } };
      });
      return { verificationId: 'v-9', method: 'aadhaar_qr', status: 'failed', result: 'name_mismatch', verifiedByUidai: true, nameMatches: false, isAdult: true, phoneLinked: 'unknown', maskedReference: null, person: null, failureReason: null, offerOtherId: true } as never;
    });
    await draw('job_seeker', steps);
    await fireEvent.press(await screen.findByTestId('reg-resume-continue'));
    await fireEvent.press(await screen.findByTestId('id-scan'));
    const start = screen.queryByTestId('qr-start'); // the scanner's first page
    if (start) await fireEvent.press(start);
    await screen.findByTestId('qr-scanner');
    await act(async () => {
      (globalThis as unknown as { __scanQr: (value: string) => void }).__scanQr('<qr text>');
    });
    expect(await screen.findByTestId('reg-id-partly')).toHaveTextContent(/Your Aadhaar is genuine.*Our team is checking your name/);
    expect(screen.queryByTestId('id-qr-problem')).toBeNull();
    expect(screen.queryByTestId('id-number')).toBeNull();
    await fireEvent.press(screen.getByTestId('id-home'));
    expect(router.replace).toHaveBeenCalledWith('/v2/J2Home');
  });

  it('another ID: the kind, the number and a photo of the card go to the team, and the page says so', async () => {
    const steps = spied();
    await steps.submitConsent(TOKEN, PAGE_PASS_REQUEST_ID, []);
    await steps.registrationSelfie(TOKEN, PAGE_PASS_REQUEST_ID, { uri: 'file:///s.jpg', name: 'selfie.jpg', type: 'image/jpeg' });
    await draw('job_seeker', steps);
    await fireEvent.press(await screen.findByTestId('reg-resume-continue'));
    await fireEvent.press(await screen.findByTestId('id-other'));
    expect(screen.getByText('Use another ID')).toBeTruthy();
    expect(screen.getByTestId('id-next')).toBeDisabled();
    await fireEvent.press(screen.getByText('Voter ID'));
    await fireEvent.changeText(screen.getByTestId('id-number'), 'abc1234567');
    await fireEvent.press(screen.getByTestId('id-next'));
    await fireEvent.press(await screen.findByTestId('id-card-camera-take'));
    await fireEvent.press(await screen.findByTestId('id-card-camera-use'));
    await waitFor(() => expect(steps.registrationOtherId).toHaveBeenCalledWith(TOKEN, PAGE_PASS_REQUEST_ID, 'voter_id', 'ABC1234567', expect.objectContaining({ type: 'image/jpeg' }), 'nonce'));
    expect(await screen.findByTestId('id-pending')).toHaveTextContent(/We have your ID/);
    // Not checked yet: nothing says verified.
    expect(screen.queryByText('Verified')).toBeNull();
  });

  it('new terms are read and accepted here with the PIN, then the steps go on', async () => {
    const legal = { documentKey: 'job_seeker_terms' as const, currentVersion: '1.5', acceptedVersion: '1.4', needsReconsent: true };
    const home = jest.fn().mockResolvedValueOnce({ ...jsHome(), legal }).mockResolvedValue({ ...jsHome(), legal: { ...legal, acceptedVersion: '1.5', needsReconsent: false } });
    const doc: LegalDocumentView = { version: '1.5', title: 'Terms', summary: ['One new line.'], bodyHtml: '<p>Full.</p>', hash: 'h-15', consents: [{ purpose: 'job_matching', required: true, title: 'Job matching', description: 'Use my details.' }] };
    const pin = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, signInMode: 'pin' as const });
    const api = await draw('job_seeker', spied(), undefined, { home, config: pin, legalDocument: async () => doc, acceptTerms: async () => ({ version: '1.5' }) });
    expect(await screen.findByText(/One new line/)).toBeTruthy();
    expect(screen.queryByTestId('reg-consent')).toBeNull();
    await fireEvent.press(screen.getByTestId('terms-tick-job_matching'));
    await fireEvent.changeText(await screen.findByTestId('terms-otp-pin'), '4821');
    await fireEvent.press(screen.getByTestId('terms-otp-pin-confirm'));
    await waitFor(() => expect(api.acceptTerms).toHaveBeenCalledWith('p-js', { purposes: ['job_matching'], language: 'en', otp: { requestId: PIN_PROOF, code: '4821' }, textHash: 'h-15' }));
    expect(await screen.findByTestId('reg-consent')).toBeTruthy();
  });

  it('business: someone who is not the owner is not sent into steps that end in a refusal', async () => {
    const api = await draw('business', spied(), undefined, {}, { businessRole: 'manager' });
    expect(await screen.findByTestId('j9-owner')).toHaveTextContent(/Only the owner of the business can take the photos and sign/);
    expect(api.sheetLink).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('j9-owner-call'));
    await waitFor(() => expect(api.requestCallback).toHaveBeenCalledWith(expect.objectContaining({ profileId: 'p-biz', topic: 'registration' })));
  });

  it('when the server still asks for a code, the code step shows and nothing opens without it', async () => {
    const steps = spied(false);
    await draw('job_seeker', steps);
    expect(await screen.findByTestId('reg-code')).toBeTruthy();
    expect(screen.queryByTestId('reg-consent')).toBeNull();
  });

  it('partner: terms, selfie and ID check with no code; the payout details are never asked', async () => {
    const steps = spied();
    const api = await draw('referral_partner', steps);
    await waitFor(() => expect(api.sheetLink).toHaveBeenCalledWith('p-ref', 'referral_registration'));
    await screen.findByTestId('rp-terms');
    await readToEnd('rp-terms-legal-full');
    for (const tick of ['terms', 'recording', 'id']) await fireEvent.press(screen.getByTestId(`rp-terms-tick-${tick}`));
    await fireEvent.press(screen.getByTestId('rp-terms-agree'));
    await waitFor(() => expect(steps.acceptPartnerTerms).toHaveBeenCalledWith(TOKEN, PAGE_PASS_REQUEST_ID));
    await fireEvent.press(await screen.findByTestId('rp-selfie-camera-take'));
    await fireEvent.press(await screen.findByTestId('rp-selfie-camera-use'));
    await screen.findByTestId('rp-id');
    await scan('<partner qr>');
    expect(await screen.findByTestId('j9-later')).toHaveTextContent(/Only your payout details are left/);
    expect(screen.queryByTestId('rp-upi-id')).toBeNull();
    expect(steps.partnerPayout).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('j9-home'));
    expect(router.replace).toHaveBeenCalledWith('/v2/R2Home');
  });

  it('business: both photos, the name and three ticks, then "Sign the agreement" signs with no code', async () => {
    const steps = spied();
    const api = await draw('business', steps);
    await waitFor(() => expect(api.sheetLink).toHaveBeenCalledWith('p-biz', 'business_agreement'));
    await screen.findByTestId('agree');
    expect(screen.queryByTestId('agree-otp-send')).toBeNull();
    expect(screen.getByTestId('agree-sign')).toBeDisabled();
    await fireEvent.press(await screen.findByTestId('owner-selfie-take'));
    await fireEvent.press(await screen.findByTestId('owner-selfie-use'));
    await screen.findByTestId('owner-selfie-done');
    await fireEvent.press(await screen.findByTestId('owner-shop-take'));
    await fireEvent.press(await screen.findByTestId('owner-shop-use'));
    await screen.findByTestId('owner-shop-done');
    await fireEvent.changeText(screen.getByTestId('agree-name'), 'Test Owner');
    await readToEnd('agree-legal-full');
    for (const tick of ['terms', 'authority', 'recording']) await fireEvent.press(screen.getByTestId(`agree-tick-${tick}`));
    await fireEvent.press(screen.getByTestId('agree-sign'));
    await waitFor(() => expect(steps.signAgreementWithoutCode).toHaveBeenCalledWith(TOKEN, 'Test Owner'));
    expect(await screen.findByTestId('agree-signed')).toHaveTextContent(/Nothing is paid here/);
    // The first-hire payment is not offered in this build.
    expect(screen.queryByTestId('agree-first-hire')).toBeNull();
    expect(screen.queryByTestId('j9-first-hire')).toBeNull();
    await fireEvent.press(screen.getByTestId('j9-home'));
    expect(router.replace).toHaveBeenCalledWith('/v2/B2Home');
  });

  it('a link that could not be made says so, and can be tried again', async () => {
    const sheetLink = jest.fn().mockRejectedValueOnce(new ApiError({ status: 500, messages: ['boom'] })).mockResolvedValue({ url: `https://app.test/p/x/${TOKEN}` });
    await draw('job_seeker', spied(), sheetLink);
    const retry = await screen.findByText('Try again');
    expect(screen.queryByText('boom')).toBeNull();
    await fireEvent.press(retry);
    expect(await screen.findByTestId('reg-consent')).toBeTruthy();
    expect(sheetLink).toHaveBeenCalledTimes(2);
  });

  describe('with paying switched on', () => {
    beforeEach(() => {
      process.env.EXPO_PUBLIC_V2 = '1';
      payOn = true;
    });
    afterEach(() => {
      delete process.env.EXPO_PUBLIC_V2;
      payOn = false;
    });

    it("job seeker: after the selfie comes the server's own payment step, and only the bank makes it paid", async () => {
      const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
      const steps = spied();
      await steps.submitConsent(TOKEN, PAGE_PASS_REQUEST_ID, []);
      await steps.registrationSelfie(TOKEN, PAGE_PASS_REQUEST_ID, { uri: 'file:///s.jpg', name: 'selfie.jpg', type: 'image/jpeg' });
      await draw('job_seeker', steps, undefined, {}, {}, { pay: '1' });
      expect(await screen.findByTestId('reg-resume')).toHaveTextContent(/Confirm your interview.*₹499, paid once, for up to 3 interviews/);
      await fireEvent.press(screen.getByTestId('reg-resume-continue'));

      // The terms and the amount are the server's; there is nothing to pay with before the tick.
      await waitFor(() => expect(screen.getByTestId('reg-pay')).toHaveTextContent(/₹499/));
      expect(steps.registrationTerms).toHaveBeenCalledWith(TOKEN, PAGE_PASS_REQUEST_ID);
      expect(steps.acceptRegistrationTerms).not.toHaveBeenCalled();
      expect(screen.queryByTestId('reg-pay-qr')).toBeNull();
      expect(screen.queryByTestId('j9-later')).toBeNull();

      await fireEvent.press(await screen.findByTestId('reg-pay-agree'));
      await waitFor(() => expect(steps.acceptRegistrationTerms).toHaveBeenCalledWith(TOKEN, PAGE_PASS_REQUEST_ID));
      await fireEvent.press(await screen.findByTestId('reg-pay-upi'));
      expect(openURL).toHaveBeenCalledTimes(1);
      expect(await screen.findByTestId('reg-confirming')).toBeTruthy();
      expect(screen.queryByTestId('reg-paid')).toBeNull();
    });

    it('job seeker without an interview that waits: the steps end with the ID check, and no fee is named or asked', async () => {
      const steps = spied();
      await steps.submitConsent(TOKEN, PAGE_PASS_REQUEST_ID, []);
      await steps.registrationSelfie(TOKEN, PAGE_PASS_REQUEST_ID, { uri: 'file:///s.jpg', name: 'selfie.jpg', type: 'image/jpeg' });
      await draw('job_seeker', steps);
      expect(await screen.findByTestId('reg-resume')).toBeTruthy();
      noFee();
      await fireEvent.press(screen.getByTestId('reg-resume-continue'));
      await scan('<qr text>');
      expect(await screen.findByTestId('j9-later')).toBeTruthy();
      noFee();
      expect(screen.queryByTestId('reg-pay')).toBeNull();
      expect(steps.acceptRegistrationTerms).not.toHaveBeenCalled();
    });

    it('paid interviews: the ID check comes before the fee, on the list and on the page', async () => {
      const steps = spied();
      await steps.submitConsent(TOKEN, PAGE_PASS_REQUEST_ID, []);
      await steps.registrationSelfie(TOKEN, PAGE_PASS_REQUEST_ID, { uri: 'file:///s.jpg', name: 'selfie.jpg', type: 'image/jpeg' });
      const config = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, appPayments: true, appInterviews: true });
      await draw('job_seeker', steps, undefined, { config }, {}, { pay: '1' });
      expect(await screen.findByTestId('reg-resume')).toHaveTextContent(/1\. Take a selfie.*2\. Show your ID.*3\. Confirm your interview.*₹499/);
      await fireEvent.press(screen.getByTestId('reg-resume-continue'));
      expect(await screen.findByTestId('reg-id')).toBeTruthy();
      expect(screen.queryByTestId('reg-pay')).toBeNull();
      expect(steps.acceptRegistrationTerms).not.toHaveBeenCalled();
    });

    it('job seeker who already gave the reference number: it is being checked, and the QR code does not come back by itself', async () => {
      const steps = spied();
      await steps.submitConsent(TOKEN, PAGE_PASS_REQUEST_ID, []);
      await steps.registrationSelfie(TOKEN, PAGE_PASS_REQUEST_ID, { uri: 'file:///s.jpg', name: 'selfie.jpg', type: 'image/jpeg' });
      await steps.acceptRegistrationTerms(TOKEN, PAGE_PASS_REQUEST_ID);
      await steps.utrHint('mock-pay', '431212008877');
      await draw('job_seeker', steps, undefined, {}, {}, { pay: '1' });
      expect(await screen.findByTestId('reg-confirming')).toHaveTextContent(/do not pay again/);
      expect(screen.queryByTestId('reg-pay-qr')).toBeNull();
      expect(screen.queryByTestId('reg-resume')).toBeNull();
    });

    it('business: after signing, no fee is asked: a business pays after a match', async () => {
      const steps = spied();
      await draw('business', steps);
      await fireEvent.press(await screen.findByTestId('owner-selfie-take'));
      await fireEvent.press(await screen.findByTestId('owner-selfie-use'));
      await screen.findByTestId('owner-selfie-done');
      await fireEvent.press(await screen.findByTestId('owner-shop-take'));
      await fireEvent.press(await screen.findByTestId('owner-shop-use'));
      await screen.findByTestId('owner-shop-done');
      await fireEvent.changeText(screen.getByTestId('agree-name'), 'Test Owner');
      await readToEnd('agree-legal-full');
      for (const tick of ['terms', 'authority', 'recording']) await fireEvent.press(screen.getByTestId(`agree-tick-${tick}`));
      await fireEvent.press(screen.getByTestId('agree-sign'));
      expect(await screen.findByTestId('j9-later')).toHaveTextContent(/Your agreement is signed/);
      expect(screen.queryByTestId('j9-first-hire')).toBeNull();
      expect(router.push).not.toHaveBeenCalled();
      expect(screen.queryByTestId('agree-first-hire')).toBeNull();
      expect(router.replace).not.toHaveBeenCalledWith('/first-hire');
    });

    it('partner: the payout details are still never asked', async () => {
      const steps = spied();
      await draw('referral_partner', steps);
      await screen.findByTestId('rp-terms');
      await readToEnd('rp-terms-legal-full');
      for (const tick of ['terms', 'recording', 'id']) await fireEvent.press(screen.getByTestId(`rp-terms-tick-${tick}`));
      await fireEvent.press(screen.getByTestId('rp-terms-agree'));
      await fireEvent.press(await screen.findByTestId('rp-selfie-camera-take'));
      await fireEvent.press(await screen.findByTestId('rp-selfie-camera-use'));
      await screen.findByTestId('rp-id');
      await scan('<partner qr>');
      expect(await screen.findByTestId('j9-later')).toHaveTextContent(/Only your payout details are left/);
      expect(screen.queryByTestId('rp-upi-id')).toBeNull();
    });
  });

  it('business, paid interviews on: the agreement names the two plans paid before the interview, not a fee after selecting', async () => {
    const config = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, appPayments: true, appInterviews: true });
    await draw('business', spied(), undefined, { config });
    expect(await screen.findByText('One interview: ₹499')).toBeTruthy();
    expect(screen.getByText("With replacement: 15% of one month's salary")).toBeTruthy();
    expect(screen.getByText('For one person and one interview, with no replacement. The next person is a new payment.')).toBeTruthy();
    // The rows on top only: the full text under them comes from the server.
    expect(screen.queryByText('Our fee')).toBeNull();
    expect(screen.queryByText('Your first hire')).toBeNull();
  });

  it("Laboura's terms changed: the new terms come before every step, the payment included", async () => {
    const steps = spied();
    const legal = { documentKey: 'job_seeker_terms', currentVersion: '1.5', acceptedVersion: '1.4', needsReconsent: true };
    await draw('job_seeker', steps, undefined, {
      home: async () => ({ ...jsHome(), legal }) as never,
      legalDocument: (async () => ({ version: '1.5', title: 'Terms', summary: ['New'], bodyHtml: '<p>New</p>', hash: 'h', consents: [] })) as never,
    });
    expect(await screen.findByTestId('updated-terms')).toBeTruthy();
    expect(screen.queryByTestId('reg-consent')).toBeNull();
    expect(steps.acceptRegistrationTerms).not.toHaveBeenCalled();
  });

  it('reads who the steps are for; anything else is the job seeker', () => {
    expect(kindOf('business')).toBe('business');
    expect(kindOf('referral_partner')).toBe('referral_partner');
    expect(kindOf('x')).toBe('job_seeker');
    expect(kindOf(undefined)).toBe('job_seeker');
  });
});
