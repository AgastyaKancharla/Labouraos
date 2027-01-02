import { businessCheckRequired } from './business-check-switch';
import { businessAccessMessage, businessCandidateAccess, AGREEMENT_NOT_SIGNED_MESSAGE, noCheckLeft, waitsForBusinessCheck } from './business-candidate-access';
import type { BusinessCandidateAccessInput } from './business-candidate-access';
import { businessStage } from './business-stage';
import { vacancyLabels } from '../matches/match-preview.rules';
import { businessStage as signupStage } from '../signup-tracker/signup-stage';
import { businessCheckNeeded } from '../../common/customer-auth/app-interviews';

/** Owner, 27 Dec 2026: with the business check off (the default), the signed agreement is the only gate. */
describe('no business check', () => {
  const before = process.env.BUSINESS_CHECK_REQUIRED;
  beforeEach(() => { delete process.env.BUSINESS_CHECK_REQUIRED; });
  afterAll(() => {
    if (before === undefined) delete process.env.BUSINESS_CHECK_REQUIRED;
    else process.env.BUSINESS_CHECK_REQUIRED = before;
  });

  const business = (over: Partial<BusinessCandidateAccessInput> = {}): BusinessCandidateAccessInput => ({
    verificationStatus: 'lead', firstHirePlan: null, agreements: [{ id: 'a' }], ...over,
  });
  const banMatch = [{ code: 'not_blocked', ok: false, detail: 'May match a permanent ban' }];

  it('the switch is off unless it says "on"', () => {
    expect(businessCheckRequired({})).toBe(false);
    expect(businessCheckRequired({ BUSINESS_CHECK_REQUIRED: 'off' })).toBe(false);
    expect(businessCheckRequired({ BUSINESS_CHECK_REQUIRED: ' ON ' })).toBe(true);
  });

  it('a signed business is allowed in every unchecked state, with no ₹499 paid', () => {
    for (const verificationStatus of ['lead', 'pending_visit', 'pending_tl_check', null]) {
      expect(businessCandidateAccess(business({ verificationStatus, firstHireRequired: true, firstHirePlan: 'starter' })))
        .toEqual({ allowed: true, basis: 'agreement_signed' });
    }
  });

  it('unsigned, or a signature that was not loaded, is blocked and says why', () => {
    for (const agreements of [[], undefined]) {
      const access = businessCandidateAccess(business({ agreements, firstHirePaidAt: new Date() }), new Date(), { allowPaidNotFieldChecked: true });
      expect(access).toEqual({ allowed: false, reason: 'not_verified', unsigned: true });
      expect(businessAccessMessage(access, 'other')).toBe(AGREEMENT_NOT_SIGNED_MESSAGE);
    }
  });

  it('suspended, paused, turned down and a possible permanent ban stay blocked although signed', () => {
    const blocked: Array<[Partial<BusinessCandidateAccessInput>, string]> = [
      [{ suspendedAt: new Date() }, 'suspended'],
      [{ pausedAt: new Date() }, 'paused'],
      [{ verificationStatus: 'rejected' }, 'not_verified'],
      [{ appCheckStatus: 'failed' }, 'not_verified'],
      [{ verificationStatus: 'pending_tl_check', autoCheckReasons: banMatch }, 'not_verified'],
    ];
    for (const [over, reason] of blocked) expect(businessCandidateAccess(business(over))).toMatchObject({ allowed: false, reason });
  });

  it('on: the same signed, unchecked business is blocked as before', () => {
    process.env.BUSINESS_CHECK_REQUIRED = 'on';
    expect(businessCandidateAccess(business({ verificationStatus: 'pending_visit' }))).toEqual({ allowed: false, reason: 'not_verified' });
    expect(noCheckLeft(business(), true)).toBe(false);
    expect(waitsForBusinessCheck(business({ verificationStatus: 'pending_tl_check' }))).toBe(true);
  });

  it('only a possible ban match still waits for a person', () => {
    expect(waitsForBusinessCheck(business({ verificationStatus: 'pending_tl_check' }))).toBe(false);
    expect(waitsForBusinessCheck(business({ verificationStatus: 'pending_tl_check', autoCheckReasons: banMatch }))).toBe(true);
  });

  it('status words and Matches labels ask for no visit or check', () => {
    const facts = { paused: false, visited: false, visitAssigned: false };
    for (const verificationStatus of ['lead', 'pending_visit', 'pending_tl_check']) {
      expect(businessStage({ ...facts, verificationStatus, agreementSigned: true }).label).toBe('Agreement signed');
    }
    expect(businessStage({ ...facts, verificationStatus: 'pending_visit', agreementSigned: false }).label).toBe('Saved by phone · agreement not signed');
    expect(businessStage({ ...facts, verificationStatus: 'pending_tl_check', agreementSigned: true, heldForBan: true }).code).toBe('check');
    expect(vacancyLabels().business_check_left).toEqual({ label: 'Agreement not signed', next: 'Owner signs' });
  });

  it('the customer app asks for no business check, whatever its own switch says', async () => {
    const switches = { isOn: jest.fn().mockResolvedValue(true) } as never;
    await expect(businessCheckNeeded(switches)).resolves.toBe(false);
    process.env.BUSINESS_CHECK_REQUIRED = 'on';
    await expect(businessCheckNeeded(switches)).resolves.toBe(true);
  });

  it('the sign-up tracker lists only the signature as missing, never a visit or an approval', () => {
    for (const household of [true, false]) {
      const facts = { household, agreementSigned: false, verified: false, visitBooked: false, visitDone: false, visitRequested: true, rejected: false };
      expect(signupStage(facts)).toMatchObject({ missing: ['agreement'], stuckReason: null });
      expect(signupStage({ ...facts, agreementSigned: true, autoCheckFailed: true })).toMatchObject({ stage: 'done', missing: [], stuckReason: null });
    }
  });
});
