import { businessRowState, callAgentBusinessRow, callAgentSeekerRow, seekerRowState } from '../screens-field/field-people.service';

/** 1 Dec 2026: a signed business (agreement 1.3) waiting for the ₹499 shows "Send ₹499 link" on both lists. */
describe('First hire on the business lists', () => {
  const can = { canAct: true, shifts: 1, freshVacancy: true };

  it('Laboura Field: the account agent gets "Send ₹499 link"; someone else sees the status only', () => {
    expect(businessRowState({ kind: 'first_hire_unpaid' }, can)).toEqual({ status: 'first_hire_unpaid', action: 'first_hire_link', vacancyId: null, waiting: false, done: false, group: 'needs_action' });
    expect(businessRowState({ kind: 'first_hire_unpaid' }, { ...can, canAct: false })).toMatchObject({ status: 'first_hire_unpaid', action: null, group: 'active' });
  });

  it('call agent console: the ₹499 link goes to any business by phone (no lead rule, unlike the agreement link)', () => {
    const row = businessRowState({ kind: 'first_hire_unpaid' }, can);
    expect(callAgentBusinessRow(row, { canSendAgreement: false })).toMatchObject({ action: 'first_hire_link', group: 'needs_action' });
    const agreement = businessRowState({ kind: 'agreement_waiting', agreementState: 'not_sent' }, can);
    expect(callAgentBusinessRow(agreement, { canSendAgreement: false })).toMatchObject({ action: null, group: 'active' });
  });
});

describe('Job seekers on an older terms version (2 Dec 2026)', () => {
  const active = { status: 'active', stuck: null, linkSent: true, placed: false, nextInterviewAt: null, bookableVacancyId: 'vac-1' };

  it('"Send terms link" replaces "Book interview" until he accepts the new terms', () => {
    expect(seekerRowState({ ...active, termsOutdated: true })).toMatchObject({ status: 'terms_update', action: 'terms_link', group: 'needs_action' });
    expect(callAgentSeekerRow(seekerRowState({ ...active, termsOutdated: true }))).toMatchObject({ action: 'terms_link' });
    expect(seekerRowState({ ...active, termsOutdated: false })).toMatchObject({ status: 'active', action: 'book_interview', vacancyId: 'vac-1' });
  });

  it('an interview already booked or a placement still shows as before', () => {
    expect(seekerRowState({ ...active, termsOutdated: true, nextInterviewAt: new Date() })).toMatchObject({ status: 'interview_booked' });
    expect(seekerRowState({ ...active, termsOutdated: true, placed: true })).toMatchObject({ status: 'placed' });
  });
});
