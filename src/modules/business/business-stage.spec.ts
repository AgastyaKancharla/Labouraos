import { businessStage, type BusinessStageFacts } from './business-stage';

// These cases follow the rule with the business check on. The rule with it off (the default since
// 27 Dec 2026) is covered in business/no-business-check*.spec.ts.
process.env.BUSINESS_CHECK_REQUIRED = 'on';

/** 18 Dec 2026 (owner): the business list's status pill says what is really happening. */
describe('businessStage', () => {
  const facts = (over: Partial<BusinessStageFacts>): BusinessStageFacts => ({
    verificationStatus: 'lead', paused: false, agreementSigned: false, visited: false, visitAssigned: false, ...over,
  });

  it('a lead or pending visit that a field agent visited, owner not signed: "Visited · waiting for owner to sign"', () => {
    expect(businessStage(facts({ visited: true }))).toEqual({ code: 'visited_waiting_sign', label: 'Visited · waiting for owner to sign' });
    expect(businessStage(facts({ verificationStatus: 'pending_visit', visited: true }))).toMatchObject({ code: 'visited_waiting_sign' });
    expect(businessStage(facts({ verificationStatus: null, visited: true, visitAssigned: true }))).toMatchObject({ code: 'visited_waiting_sign' });
  });

  it('not visited: "Saved by phone · agreement not signed", "Visit needed", or "Visit assigned" once a field agent has it', () => {
    expect(businessStage(facts({}))).toEqual({ code: 'lead_visit_needed', label: 'Saved by phone · agreement not signed' });
    expect(businessStage(facts({ verificationStatus: 'pending_visit' }))).toEqual({ code: 'visit_needed', label: 'Visit needed' });
    expect(businessStage(facts({ verificationStatus: 'pending_visit', visitAssigned: true }))).toEqual({ code: 'visit_assigned', label: 'Visit assigned' });
    expect(businessStage(facts({ visitAssigned: true }))).toMatchObject({ code: 'visit_assigned' });
  });

  it('signed, not verified yet', () => {
    expect(businessStage(facts({ agreementSigned: true }))).toEqual({ code: 'signed_not_verified', label: 'Signed · not verified yet' });
    expect(businessStage(facts({ agreementSigned: true, visited: true }))).toMatchObject({ code: 'signed_not_verified' });
    expect(businessStage(facts({ verificationStatus: 'pending_visit', agreementSigned: true }))).toEqual({ code: 'visit_needed', label: 'Signed · visit needed' });
    expect(businessStage(facts({ verificationStatus: 'pending_visit', agreementSigned: true, visitAssigned: true }))).toEqual({ code: 'visit_assigned', label: 'Signed · visit assigned' });
  });

  it('verified, rejected, paused and the check keep their words', () => {
    expect(businessStage(facts({ verificationStatus: 'verified', agreementSigned: true }))).toEqual({ code: 'verified', label: 'Verified' });
    expect(businessStage(facts({ verificationStatus: 'rejected' }))).toEqual({ code: 'rejected', label: 'Rejected' });
    expect(businessStage(facts({ verificationStatus: 'verified', paused: true }))).toEqual({ code: 'paused', label: 'Paused' });
    expect(businessStage(facts({ verificationStatus: 'pending_tl_check' }))).toEqual({ code: 'check', label: 'Team Lead check' });
    expect(businessStage(facts({ verificationStatus: 'pending_tl_check', checkWaitingFor: 'Waiting for the CEO’s check' }))).toEqual({ code: 'check', label: 'Waiting for the CEO’s check' });
    expect(businessStage(facts({ verificationStatus: 'something_new' }))).toEqual({ code: 'other', label: 'something new' });
  });
});
