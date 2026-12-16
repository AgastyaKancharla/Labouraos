import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, searchParams, segments } from '@/test/expo-router-mock';
import { kiran, renderWithApp } from '@/test/render';
import { routeTable } from '@/test/selling-fixtures';
import { businessPage, viewOnlyPage } from '@/test/redesign-fixtures';
import BusinessScreen from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = { id: 'b-1' };
  segments.current = ['(app)', '(tabs)', 'businesses', '[id]'];
});

describe('FA08 the one business page', () => {
  it("5 Dec 2026 (owner): a business waiting for the CEO's or the Manager's check says so (an agent with no Team Lead)", async () => {
    for (const [waitingFor, text] of [['ceo', /Team Lead check.*CEO's check/], ['manager', /Team Lead check.*Manager's check/], ['team_lead', /Team Lead check.*Today/]] as const) {
      const page = businessPage({ checklist: { ...businessPage().checklist, teamLeadCheck: { state: 'waiting', at: null, waitingFor, label: null } } });
      const { route } = routeTable({ '/field-work/businesses/b-1/page': page });
      const view = await renderWithApp(<BusinessScreen />, { signedInAs: kiran, route });
      await waitFor(() => screen.getByTestId('fa08-check-tl'));
      expect(screen.getByTestId('fa08-check-tl')).toHaveTextContent(text);
      view.unmount();
    }
  });

  it('my business: checklist with Resend agreement link, each vacancy with its one next step, candidates, visit history, Record a visit and Call owner', async () => {
    const { route, calls } = routeTable({
      '/field-work/businesses/b-1/page': businessPage(),
      'POST /field-work/businesses/b-1/agreement-link': { success: true, linkSentAt: '2026-11-16T05:31:00Z', linkExpiresAt: '2026-11-17T05:31:00Z', sentToLast4: '4321' },
      'POST /vacancies/vac-1/submit-for-confirmation': { id: 'vac-1', code: 'VC-00031', status: 'awaiting_confirmation', confirmation: { otpRequestId: 'otp-9', sentToLast4: '4321', contactName: 'Manjunath' } },
    });
    await renderWithApp(<BusinessScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa08-hero'));
    expect(screen.getByTestId('fa08-hero')).toHaveTextContent(/Sri Sai Bakery.*JP Nagar · BZ-00012/);
    expect(screen.getByTestId('fa08-agent')).toHaveTextContent(/Your business.*A vacancy to check and send to the owner/);
    expect(screen.queryByTestId('fa08-view-only')).toBeNull();
    // Checklist: registered, phone confirmed, agreement waiting with Resend, Team Lead check.
    expect(screen.getByTestId('fa08-check-agreement')).toHaveTextContent(/Agreement.*Link sent to \*\*\*\*\*\*4321.*Waiting/);
    expect(screen.getByTestId('fa08-check-tl')).toHaveTextContent(/Team Lead check.*Not yet/);
    // Rev 211: "Send on WhatsApp" (SMS as backup) under the link's name, with a small "Send by SMS".
    await fireEvent.press(screen.getByTestId('fa08-resend-whatsapp'));
    await waitFor(() => expect(screen.getByTestId('fa08-resend')).toHaveTextContent(/Sent again to \*\*\*\*\*\*4321/));
    expect(calls).toContainEqual({ method: 'POST', path: '/field-work/businesses/b-1/agreement-link', body: { channel: 'whatsapp' } });
    // Vacancies: draft → Check and send to owner (then the owner's code), waiting → code or link, confirmed → candidates.
    expect(screen.getByTestId('vacancy-vac-1')).toHaveTextContent(/Cook × 2 · ₹15,000–18,000.*Draft.*Check and send to owner/);
    expect(screen.getByTestId('vacancy-vac-2')).toHaveTextContent(/Helper.*Waiting for owner.*Enter owner’s code.*Resend link/);
    expect(screen.getByTestId('vacancy-vac-3')).toHaveTextContent(/Baker.*Confirmed.*Show candidates · 3 shown/);
    await fireEvent.press(screen.getByTestId('vacancy-vac-1-send'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/businesses/vacancy/vac-1?otp=otp-9&last4=4321'));
    expect(calls).toContainEqual({ method: 'POST', path: '/vacancies/vac-1/submit-for-confirmation', body: {} });
    await fireEvent.press(screen.getByTestId('vacancy-vac-2-code'));
    expect(router.push).toHaveBeenCalledWith('/businesses/vacancy/vac-2');
    await fireEvent.press(screen.getByTestId('vacancy-vac-3-show'));
    expect(router.push).toHaveBeenCalledWith('/businesses/candidates/b-1?vacancyId=vac-3');
    await fireEvent.press(screen.getByTestId('fa08-vacancy'));
    expect(router.push).toHaveBeenCalledWith('/businesses/vacancy/new?businessId=b-1');
    // Candidates and interviews; visit history opens my own visits only.
    expect(screen.getByTestId('fa08-candidates')).toHaveTextContent(/6 · 4 by you.*3 · 1 today · 1 coming.*1 · 1 in guarantee/);
    await fireEvent.press(screen.getByTestId('fa08-visit-v-1'));
    expect(router.push).toHaveBeenCalledWith('/businesses/visit/v-1');
    (router.push as jest.Mock).mockClear();
    await fireEvent.press(screen.getByTestId('fa08-visit-v-0'));
    expect(router.push).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('fa08-visit'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/visit/start', params: { businessId: 'b-1', name: 'Sri Sai Bakery' } });
    await fireEvent.press(screen.getByTestId('fa08-call'));
    expect(router.push).toHaveBeenCalledWith('/businesses/call-owner?businessId=b-1');
  });

  it('22 Nov evening: "Where it\'s stuck" — the business\'s status in plain words and its one button; Waiting; All done', async () => {
    const { route } = routeTable({
      '/field-work/businesses/b-1/page': businessPage({ row: { status: 'no_vacancy', action: 'add_vacancy', vacancyId: null, waiting: false, done: false, group: 'needs_action' } }),
    });
    const first = await renderWithApp(<BusinessScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa08-stuck'));
    expect(screen.getByTestId('fa08-stuck')).toHaveTextContent(/Where it’s stuck.*No vacancy yet.*Add vacancy/);
    await fireEvent.press(screen.getByTestId('fa08-action-b-1'));
    expect(router.push).toHaveBeenCalledWith('/businesses/vacancy/new?businessId=b-1');
    first.unmount();

    const waiting = routeTable({ '/field-work/businesses/b-1/page': businessPage({ row: { status: 'waiting_tl', action: null, vacancyId: null, waiting: true, done: false, group: 'waiting_tl' } }) });
    const second = await renderWithApp(<BusinessScreen />, { signedInAs: kiran, route: waiting.route });
    await waitFor(() => screen.getByTestId('fa08-stuck'));
    expect(screen.getByTestId('fa08-stuck')).toHaveTextContent(/Waiting for the Team Lead’s check.*Waiting/);
    expect(screen.queryByTestId('fa08-action-b-1')).toBeNull();
    second.unmount();

    const done = routeTable({ '/field-work/businesses/b-1/page': businessPage({ row: { status: 'all_good', action: null, vacancyId: null, waiting: false, done: true, group: 'done' } }) });
    await renderWithApp(<BusinessScreen />, { signedInAs: kiran, route: done.route });
    await waitFor(() => screen.getByTestId('fa08-all-done'));
    expect(screen.getByTestId('fa08-all-done')).toHaveTextContent(/All done/);
  });

  it('a draft below the legal minimum needs the "owner told" tick before it can go', async () => {
    const page = businessPage({ vacancies: [businessPage().vacancies[0]] });
    page.vacancies[0].nextStep = { kind: 'send_to_owner', missing: [], needsMinimumWageTick: true, legalMinimumPaise: 1600000 };
    const { route, calls } = routeTable({
      '/field-work/businesses/b-1/page': page,
      'POST /vacancies/vac-1/submit-for-confirmation': { id: 'vac-1', code: 'VC-00031', status: 'awaiting_confirmation', confirmation: { error: 'sms failed' } },
    });
    await renderWithApp(<BusinessScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-vac-1-send'));
    expect(screen.getByTestId('vacancy-vac-1-send')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('vacancy-vac-1-told'));
    await fireEvent.press(screen.getByTestId('vacancy-vac-1-send'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/businesses/vacancy/vac-1'));
    expect(calls).toContainEqual({ method: 'POST', path: '/vacancies/vac-1/submit-for-confirmation', body: { ownerToldMinimumWage: true } });
  });

  it('another agent’s business is view-only: no contact, no actions, no vacancy steps', async () => {
    const { route } = routeTable({ '/field-work/businesses/b-1/page': viewOnlyPage() });
    await renderWithApp(<BusinessScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa08-view-only'));
    expect(screen.getByTestId('fa08-agent')).toHaveTextContent('Account agent: Ravi K');
    expect(screen.getByTestId('fa08-view-only')).toHaveTextContent(/View only.*belongs to another agent/);
    for (const id of ['fa08-visit', 'fa08-call', 'fa08-resend-whatsapp', 'fa08-resend-sms', 'fa08-vacancy', 'fa08-show', 'vacancy-vac-1-send', 'vacancy-vac-1-show']) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    expect(screen.getByTestId('vacancy-vac-1')).toHaveTextContent(/Cook × 2.*Confirmed/);
  });

  it('signed but no clean visit with a selfie: says why candidates are hidden', async () => {
    const page = businessPage({ status: { ...businessPage().status, canShowCandidates: false, candidatesHiddenReason: 'visit_outside_area' }, actions: { ...businessPage().actions, showCandidates: false } });
    const { route } = routeTable({ '/field-work/businesses/b-1/page': page });
    await renderWithApp(<BusinessScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa08-hidden'));
    expect(screen.getByTestId('fa08-hidden')).toHaveTextContent(/no visit with a selfie was inside the shop’s area/);
  });

  // 3 Dec (bug 12 of 2 Dec): "Signed" did not say a newer agreement exists.
  it('signed an older agreement: the checklist says a newer one is out', async () => {
    const page = businessPage({ checklist: { ...businessPage().checklist, agreement: { state: 'signed', signedAt: '2026-11-15T10:40:00.000Z', newerVersion: true } } });
    const { route } = routeTable({ '/field-work/businesses/b-1/page': page });
    await renderWithApp(<BusinessScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa08-check-agreement'));
    expect(screen.getByTestId('fa08-check-agreement')).toHaveTextContent(/Signed an older version/);
  });

  it('rev 189: a later visit to the onboarded business shows "Already onboarded" in the visit history', async () => {
    const page = businessPage();
    page.visits = [{ ...page.visits[0], id: 'v-5', outcome: 'already_onboarded' }, ...page.visits];
    const { route } = routeTable({ '/field-work/businesses/b-1/page': page });
    await renderWithApp(<BusinessScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa08-visit-v-5'));
    expect(screen.getByTestId('fa08-visit-v-5')).toHaveTextContent(/Already onboarded/);
    expect(screen.getByTestId('fa08-visit-v-1')).toHaveTextContent(/Onboarded/);
  });
  it('17 Nov: vacancy events are on the business history beside the visits, newest first', async () => {
    const page = businessPage();
    page.history = [
      { kind: 'vacancy', at: '2026-11-16T07:00:00Z', event: 'confirmed', vacancyId: 'vac-3', code: 'VC-00033', trade: 'Baker', headcount: 1, byName: null },
      { kind: 'vacancy', at: '2026-11-16T06:00:00Z', event: 'added', vacancyId: 'vac-1', code: 'VC-00031', trade: 'Cook', headcount: 2, byName: 'Kiran Kumar' },
      { kind: 'visit', at: page.visits[0].at, visit: page.visits[0] },
    ];
    const { route } = routeTable({ '/field-work/businesses/b-1/page': page });
    await renderWithApp(<BusinessScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa08-history-vac-1-added'));
    expect(screen.getByTestId('fa08-visits')).toHaveTextContent(/History/);
    expect(screen.getByTestId('fa08-history-vac-1-added')).toHaveTextContent(/Vacancy added · Cook × 2.*Kiran Kumar/);
    expect(screen.getByTestId('fa08-history-vac-3-confirmed')).toHaveTextContent(/Vacancy confirmed by the owner · Baker/);
    expect(screen.getByTestId(`fa08-visit-${page.visits[0].id}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('fa08-history-vac-1-added'));
    expect(router.push).toHaveBeenCalledWith('/businesses/vacancy/vac-1');
  });
  it('17 Nov: Shifts — the account agent sees, adds and removes the business\'s shifts; view-only shows the list only', async () => {
    const morning = { id: 'sh-1', businessId: 'b-1', name: 'Morning', startTime: '07:00', endTime: '15:00', label: 'Morning 07:00–15:00', category: 'day' };
    const { route, calls } = routeTable({
      '/field-work/businesses/b-1/page': businessPage(),
      '/businesses/b-1/shifts': [morning],
      'POST /businesses/b-1/shifts': { ...morning, id: 'sh-2', name: 'Night', startTime: '22:00', endTime: '06:00', label: 'Night 22:00–06:00', category: 'night' },
      'DELETE /businesses/b-1/shifts/sh-1': { removed: true },
    });
    await renderWithApp(<BusinessScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('shift-sh-1'));
    expect(screen.getByTestId('fa08-shifts')).toHaveTextContent(/Shifts.*Morning 7:00 AM–3:00 PM/);
    await fireEvent.press(screen.getByTestId('shift-add'));
    // 26 Nov: no name typed — it is named from the start time; times from the clock picker.
    await fireEvent.press(screen.getByTestId('add-shift-start'));
    await fireEvent.press(screen.getByTestId('add-shift-start-option-22:00'));
    await fireEvent.press(screen.getByTestId('add-shift-end'));
    await fireEvent.press(screen.getByTestId('add-shift-end-option-06:00'));
    await fireEvent.press(screen.getByTestId('add-shift-save'));
    await waitFor(() => screen.getByTestId('shift-sh-2'));
    expect(calls).toContainEqual({ method: 'POST', path: '/businesses/b-1/shifts', body: { name: 'Night', startTime: '22:00', endTime: '06:00' } });
    // Remove asks first; Cancel keeps it.
    await fireEvent.press(screen.getByTestId('shift-remove-sh-1'));
    expect(screen.getByTestId('shift-confirm-sh-1')).toHaveTextContent(/Remove Morning 7:00 AM–3:00 PM\? Vacancies that already use it keep their shift/);
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await fireEvent.press(screen.getByTestId('shift-remove-yes-sh-1'));
    await waitFor(() => expect(screen.queryByTestId('shift-sh-1')).toBeNull());
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(expect.arrayContaining(['POST /businesses/b-1/shifts', 'DELETE /businesses/b-1/shifts/sh-1']));
  });

  it('17 Nov: a vacancy on a business shift shows the shift\'s label; an older free-text shift shows as written', async () => {
    const page = businessPage();
    page.vacancies = [{ ...page.vacancies[0], shift: 'Morning 07:00–15:00' }, { ...page.vacancies[1], shift: 'Morning 6 to 2' }];
    const { route } = routeTable({ '/field-work/businesses/b-1/page': page, '/businesses/b-1/shifts': [] });
    await renderWithApp(<BusinessScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId(`vacancy-${page.vacancies[0].id}`));
    expect(screen.getByTestId(`vacancy-${page.vacancies[0].id}`)).toHaveTextContent(/Morning 7:00 AM–3:00 PM/);
    expect(screen.getByTestId(`vacancy-${page.vacancies[1].id}`)).toHaveTextContent(/Morning 6 to 2/);
  });

  it('16 Dec 2026 (one link): shows where the owner is, one Resend link, no separate vacancy link, and the first-hire card sends no separate ₹499 link', async () => {
    const base = businessPage();
    const page = businessPage({
      journey: { active: true, done: false, current: 'pay', index: 3, total: 3, ownerIsOn: 'Owner is on: Pay ₹499', canResend: true, linkState: 'live' },
      vacancies: [
        ...base.vacancies.slice(0, 1),
        { ...base.vacancies[1], nextStep: { kind: 'on_owner_link', ownerIsOn: 'Owner is on: Pay ₹499' } },
      ],
    } as never);
    const { route } = routeTable({
      '/field-work/businesses/b-1/page': page,
      '/businesses/b-1/first-hire': { required: true, agreementSigned: true, plan: 'starter', planLocked: false, firstHireFeePaise: 49900, laterHireFeePercent: 15, gstPercent: 0, paid: false, paidAt: null, paidOutside: false, payment: null, refund: { days: 15, turnDowns: 0, after: null }, firstPlacement: null },
    });
    await renderWithApp(<BusinessScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('fa08-owner-is-on'));
    expect(screen.getByTestId('fa08-owner-is-on')).toHaveTextContent('Owner is on: Pay ₹499');
    expect(screen.getByTestId('fa08-resend')).toHaveTextContent(/Resend link/);
    const second = page.vacancies[1];
    expect(screen.getByTestId(`vacancy-${second.id}-on-link`)).toHaveTextContent(/one link/);
    expect(screen.queryByTestId(`vacancy-${second.id}-link-whatsapp`)).toBeNull();
    expect(screen.getByTestId(`vacancy-${second.id}-code`)).toBeTruthy();
    await waitFor(() => screen.getByTestId('fa08-first-hire-on-link'));
    expect(screen.queryByTestId('fa08-first-hire-send-whatsapp')).toBeNull();
  });
});
