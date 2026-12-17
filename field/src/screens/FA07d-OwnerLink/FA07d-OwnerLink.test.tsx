import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, searchParams, segments } from '@/test/expo-router-mock';
import { kiran, renderWithApp } from '@/test/render';
import { routeTable } from '@/test/selling-fixtures';
import { agreementStatus, businessPage, journeyView, legalDoc } from '@/test/redesign-fixtures';
import OwnerLinkScreen from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = { businessId: 'b-1', visitId: 'v-1' };
  segments.current = ['(app)', '(tabs)', '(visits)', 'visit', 'owner-link'];
});

const legal = {
  '/legal/documents/business_agreement': (_: RequestInit, url: string) => ({ status: 200, body: legalDoc('business_agreement', new URL(url).searchParams.get('lang') ?? 'en') }),
};
// One open vacancy only, so the page is calm; the default fixture has a draft and a waiting one too.
const calmPage = (over = {}) => {
  const p = businessPage(over);
  return { ...p, vacancies: p.vacancies.filter((v) => v.id === 'vac-3') };
};

describe('FA07d owner link, step 5 of 5', () => {
  it('shows a checklist from the server plan, one Resend link, and folds the long text and the in-person options', async () => {
    const { route, calls } = routeTable({
      '/businesses/b-1/journey': journeyView({
        current: 'proofs',
        index: 2,
        total: 4,
        steps: [{ key: 'sign', done: true }, { key: 'proofs', done: false }, { key: 'vacancies', done: false }, { key: 'pay', done: false }],
      }),
      '/field-work/businesses/b-1/agreement': agreementStatus({ state: 'signed', signedAt: '2026-11-16T05:50:00Z', signedByName: 'Manjunath', linkOpenedAt: '2026-11-16T05:40:00Z', canResend: false }),
      '/field-work/businesses/b-1/page': calmPage({ status: { ...businessPage().status, canShowCandidates: false, candidatesHiddenReason: 'not_verified' } }),
      '/businesses/b-1/first-hire': { firstHireFeePaise: 49900 },
      'POST /field-work/businesses/b-1/agreement-link': { success: true, linkSentAt: '2026-11-16T05:55:00Z', linkExpiresAt: '2026-11-17T05:55:00Z', sentToLast4: '4321' },
      ...legal,
    });
    await renderWithApp(<OwnerLinkScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('ol-checklist'));
    expect(screen.getByTestId('step-counter')).toHaveTextContent('Step 5 of 5 · owner\'s link');
    expect(screen.getByTestId('ol-link')).toHaveTextContent(/Link sent to \*\*\*\*\*\*4321/);
    expect(screen.getByTestId('ol-opened')).toHaveTextContent(/Opened \(/);
    expect(screen.getByTestId('ol-signed')).toHaveTextContent(/Signed by Manjunath.*Done/);
    expect(screen.getByTestId('ol-proofs')).toHaveTextContent(/ID and proofs.*Waiting/);
    expect(screen.getByTestId('ol-vacancies')).toHaveTextContent(/Vacancies confirmed/);
    expect(screen.getByTestId('ol-paid')).toHaveTextContent(/₹499 paid/);
    // Folded: nothing long on top.
    expect(screen.queryByTestId('ol-in-short')).toBeNull();
    expect(screen.queryByTestId('ol-here')).toBeNull();
    expect(calls.some((c) => c.path.startsWith('/legal/'))).toBe(false);
    await fireEvent.press(screen.getByTestId('ol-read-short'));
    await waitFor(() => expect(screen.getByTestId('ol-in-short')).toHaveTextContent(/You pay only when you select someone: 50%/));
    // Resend works after signing too (the journey is not finished).
    await fireEvent.press(screen.getByTestId('ol-resend-whatsapp'));
    await waitFor(() => expect(screen.getByTestId('ol-resend')).toHaveTextContent(/Link sent to \*\*\*\*\*\*4321 ✓/));
    expect(calls).toContainEqual({ method: 'POST', path: '/field-work/businesses/b-1/agreement-link', body: { channel: 'whatsapp' } });
    expect(screen.getByTestId('ol-hidden')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('finish-later'));
    expect(router.dismissTo).toHaveBeenCalledWith('/visits');
  });

  it('only the steps the server plans appear (no proofs, no vacancies, no payment)', async () => {
    const { route } = routeTable({
      '/businesses/b-1/journey': journeyView(),
      '/field-work/businesses/b-1/agreement': agreementStatus(),
      '/field-work/businesses/b-1/page': calmPage(),
    });
    await renderWithApp(<OwnerLinkScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('ol-checklist'));
    expect(screen.getByTestId('ol-signed')).toHaveTextContent(/Signed.*Waiting/);
    expect(screen.queryByTestId('ol-proofs')).toBeNull();
    expect(screen.queryByTestId('ol-vacancies')).toBeNull();
    expect(screen.queryByTestId('ol-paid')).toBeNull();
  });

  it('"Owner is here with you?" opens the in-person options: the owner\'s code for a waiting vacancy and the QR', async () => {
    const page = businessPage();
    const { route, calls } = routeTable({
      '/businesses/b-1/journey': journeyView({ current: 'vacancies', steps: [{ key: 'sign', done: true }, { key: 'vacancies', done: false }, { key: 'pay', done: false }] }),
      '/field-work/businesses/b-1/agreement': agreementStatus({ state: 'signed', canResend: false }),
      '/field-work/businesses/b-1/page': { ...page, vacancies: page.vacancies.filter((v) => v.id === 'vac-2') },
      '/businesses/b-1/first-hire': { firstHireFeePaise: 49900 },
      'POST /businesses/b-1/first-hire/payment-request': { sentBy: null, amountPaise: 49900, qrSvg: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', status: {} },
    });
    await renderWithApp(<OwnerLinkScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('ol-here-toggle'));
    expect(screen.queryByTestId('ol-here')).toBeNull();
    await fireEvent.press(screen.getByTestId('ol-here-toggle'));
    await fireEvent.press(await screen.findByTestId('vacancy-vac-2-code'));
    expect(router.push).toHaveBeenCalledWith('/visit/vacancy/vac-2');
    await fireEvent.press(screen.getByTestId('ol-qr-button'));
    await waitFor(() => screen.getByTestId('ol-qr'));
    expect(calls.some((c) => c.method === 'POST' && c.path === '/businesses/b-1/first-hire/payment-request')).toBe(true);
  });

  it('candidates may be shown: a big button per confirmed vacancy, then Done', async () => {
    const { route } = routeTable({
      '/businesses/b-1/journey': journeyView({ done: true, active: false, current: 'done', canResend: false, steps: [{ key: 'sign', done: true }] }),
      '/field-work/businesses/b-1/agreement': agreementStatus({ state: 'signed', signedByName: 'Manjunath', canResend: false }),
      '/field-work/businesses/b-1/page': calmPage(),
    });
    await renderWithApp(<OwnerLinkScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('ol-all-done'));
    expect(screen.queryByTestId('ol-resend')).toBeNull();
    expect(screen.queryByTestId('ol-here-toggle')).toBeNull();
    await fireEvent.press(screen.getByTestId('ol-show-vac-3'));
    expect(router.push).toHaveBeenCalledWith('/visit/candidates/b-1?vacancyId=vac-3');
    await fireEvent.press(screen.getByTestId('ol-done'));
    expect(router.dismissTo).toHaveBeenCalledWith('/visits');
  });

  it('the first link failed and resending too soon: says so', async () => {
    searchParams.current = { businessId: 'b-1', linkFailed: '1' };
    const { route } = routeTable({
      '/businesses/b-1/journey': journeyView({ linkState: 'not_sent', linkSentAt: null }),
      '/field-work/businesses/b-1/agreement': agreementStatus({ state: 'not_sent', linkSentAt: null }),
      '/field-work/businesses/b-1/page': calmPage(),
      'POST /field-work/businesses/b-1/agreement-link': () => ({ status: 429, body: { statusCode: 429, code: 'AGREEMENT_RESEND_TOO_SOON', retryAt: '2026-11-16T05:45:00Z', message: 'too soon' } }),
    });
    await renderWithApp(<OwnerLinkScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('ol-first-failed'));
    expect(screen.getByTestId('ol-link')).toHaveTextContent(/No link has gone yet/);
    await fireEvent.press(screen.getByTestId('ol-resend-sms'));
    await waitFor(() => expect(screen.getByTestId('ol-resend-error')).toHaveTextContent('Too many links just now. Try again at 11:15 AM.'));
  });

  it('25 Nov (B1): before the owner signs, the agent takes the owner photos', async () => {
    const { route } = routeTable({
      '/businesses/b-1/journey': journeyView(),
      '/field-work/businesses/b-1/agreement': agreementStatus({ ownerPhotos: { needed: true, selfie: false, shop: false, shopKinds: ['shop_board', 'workspace'], smallBusiness: true } }),
      '/field-work/businesses/b-1/page': calmPage(),
    });
    await renderWithApp(<OwnerLinkScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa07b-owner-photos'));
    expect(screen.getByTestId('fa07b-take-selfie')).toBeTruthy();
  });

  it('"You are now its account agent" shows only after a verification visit that made him so', async () => {
    searchParams.current = { businessId: 'b-1', visitId: 'v-1', accountAgent: 'new' };
    const { route } = routeTable({
      '/businesses/b-1/journey': journeyView(),
      '/field-work/businesses/b-1/agreement': agreementStatus(),
      '/field-work/businesses/b-1/page': calmPage(),
    });
    await renderWithApp(<OwnerLinkScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('ol-account-agent'));
  });
});
