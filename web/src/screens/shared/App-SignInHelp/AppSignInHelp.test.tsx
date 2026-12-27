import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AppProviders, AppRoutes, createQueryClient } from '../../../App';
import { en } from '../../../i18n/en';
import { PORTALS, portalByKey } from '../../../portals';
import { managerSidebar } from '../../../portals/sidebars';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import AppSignInHelp from './index';

/** App sign-in help (owner's call, 25 Dec 2026): a Team Lead, Manager or the CEO after a check on a call. */
const JOIN = 'POST /customer-accounts/connect-records';
const FORGOT = 'POST /customer-accounts/pin-reset';
const PHONE = '9876543210';
const REASON = 'Checked the name on a call';
// 09:02 UTC is 2:32 PM in India.
const UNTIL = '2026-12-25T09:02:00.000Z';

const open = () => {
  signInAs('team_lead');
  return renderScreen(<AppSignInHelp />, { portal: 'team-lead', path: '/team-lead/app-sign-in-help' });
};
const form = () => within(screen.getByRole('form', { name: 'Who needs help' }));
const next = () => form().getByRole('button', { name: 'Next' });
const refusal = (status: number, code: string, message = 'server words') => ({ status, body: { statusCode: status, message, details: { statusCode: status, code, message } } });

async function fill(choice: string, over: { tick?: boolean; reason?: string } = {}) {
  await userEvent.type(form().getByLabelText(/Mobile number of the person/), PHONE);
  await userEvent.click(form().getByRole('radio', { name: choice }));
  if (over.tick !== false) await userEvent.click(form().getByRole('checkbox', { name: 'I called this number and it is them' }));
  const reason = over.reason ?? REASON;
  if (reason) await userEvent.type(form().getByLabelText(/How did you check it is them/), reason);
}

/** The whole number, in any spacing, is nowhere on the page: not as text and not in a box. */
function expectNumberGone() {
  expect((document.body.textContent ?? '').replace(/\s/g, '')).not.toContain(PHONE);
  for (const box of Array.from(document.querySelectorAll('input, textarea'))) expect((box as HTMLInputElement).value.replace(/\s/g, '')).not.toContain(PHONE);
}

describe('App sign-in help', () => {
  it('joins a call record: exact body, last 4 digits on the confirm step, then until when and what to tell the person', async () => {
    const api = mockApi({ [JOIN]: { accountId: 'acc-1', allowedUntil: UNTIL, linked: [{ kind: 'job_seeker', code: 'JS-00012' }, { kind: 'business', code: 'BZ-00003' }] } });
    open();
    expect(screen.getByText('Call the person on this number first and make sure it is them.')).toBeInTheDocument();
    await fill('Join a call record to the app', { reason: `  ${REASON} ` });
    await userEvent.click(next());

    expect(screen.getByText('Join the call record for the number ending 3210 to the app?')).toBeInTheDocument();
    expect(screen.getByText(/The old PIN stops working and every phone signed in with this number is signed out/)).toBeInTheDocument();
    expectNumberGone();
    expect(api.calls(JOIN)).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Yes, join the record' }));
    expect(await screen.findByText('The person with the number ending 3210 can set a new PIN until 25 Dec 2:32 PM (India time).')).toBeInTheDocument();
    expect(api.calls(JOIN).map((c) => c.body)).toEqual([{ phone: PHONE, reason: REASON }]);
    expect(api.calls(FORGOT)).toHaveLength(0);
    expect(screen.getByText('Joined to the app: Job seeker JS-00012, Business BZ-00003')).toBeInTheDocument();
    expect(screen.getByText('Open the Laboura app and type this mobile number.')).toBeInTheDocument();
    expect(screen.getByText('Do not tell the PIN to anyone, not even to Laboura.')).toBeInTheDocument();
    expectNumberGone();

    // The next person starts with an empty form.
    await userEvent.click(screen.getByRole('button', { name: 'Help another person' }));
    expect(form().getByLabelText(/Mobile number of the person/)).toHaveValue('');
    expect(form().getByRole('checkbox', { name: 'I called this number and it is them' })).not.toBeChecked();
    expect(next()).toBeDisabled();
  });

  it('forgot PIN: exact body on its own route', async () => {
    const api = mockApi({ [FORGOT]: { accountId: 'acc-1', allowedUntil: UNTIL } });
    open();
    await fill('They forgot their PIN');
    await userEvent.click(next());
    expect(screen.getByText('Let the person with the number ending 3210 set a new PIN?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, let them set a new PIN' }));
    expect(await screen.findByText(/can set a new PIN until 25 Dec 2:32 PM \(India time\)/)).toBeInTheDocument();
    expect(api.calls(FORGOT).map((c) => c.body)).toEqual([{ phone: PHONE, reason: REASON }]);
    expect(api.calls(JOIN)).toHaveLength(0);
    expect(screen.queryByText(/Joined to the app/)).toBeNull();
    expectNumberGone();
  });

  it('the tick and the reason (5 letters) are required, and Back keeps what was typed', async () => {
    const api = mockApi({});
    open();
    await fill('They forgot their PIN', { tick: false, reason: 'ok' });
    const tick = form().getByRole('checkbox', { name: 'I called this number and it is them' });
    const reason = form().getByLabelText(/How did you check it is them/);
    expect(next()).toBeDisabled();
    await userEvent.click(tick);
    expect(next()).toBeDisabled();
    await userEvent.type(reason, 'ay, name');
    expect(next()).toBeEnabled();
    await userEvent.click(tick);
    expect(next()).toBeDisabled();
    await userEvent.click(tick);
    await userEvent.click(next());
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(form().getByLabelText(/Mobile number of the person/)).toHaveValue(PHONE);
    expect(form().getByLabelText(/How did you check it is them/)).toHaveValue('okay, name');
    expect(api.calls(FORGOT)).toHaveLength(0);
  });

  it.each([
    ['join', refusal(404, 'PROFILE_NOT_FOUND'), 'asi.err.noRecord'],
    ['forgot', refusal(404, 'PROFILE_NOT_FOUND'), 'asi.err.noAccount'],
    ['join', refusal(409, 'NOT_ALLOWED'), 'asi.err.notActive'],
    ['forgot', refusal(409, 'NOT_ALLOWED'), 'asi.err.notActive'],
    ['join', refusal(400, 'PHONE_INVALID'), 'asi.err.phone'],
    ['forgot', refusal(400, 'VALIDATION_FAILED'), 'asi.err.reason'],
    ['join', { status: 403, body: { statusCode: 403, message: 'Forbidden resource' } }, 'asi.err.noPermission'],
    // A server without the route yet is not "no record with this number".
    ['join', { status: 404, body: { statusCode: 404, message: 'Cannot POST /customer-accounts/connect-records' } }, 'asi.err.other'],
  ] as const)('%s refused %#: plain words, no whole number, and Start again empties the number', async (action, answer, key) => {
    mockApi({ [action === 'join' ? JOIN : FORGOT]: answer });
    open();
    await fill(action === 'join' ? 'Join a call record to the app' : 'They forgot their PIN');
    await userEvent.click(next());
    await userEvent.click(screen.getByRole('button', { name: /^Yes, / }));
    expect(await screen.findByText(en[key])).toHaveAttribute('role', 'alert');
    expectNumberGone();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Start again' }));
    expect(form().getByLabelText(/Mobile number of the person/)).toHaveValue('');
    expect(next()).toBeDisabled();
  });

  it('a server problem can be tried again with the same request', async () => {
    let tries = 0;
    const api = mockApi({
      [FORGOT]: () => {
        tries += 1;
        return tries === 1 ? { status: 500, body: { statusCode: 500, message: 'Internal server error' } } : { accountId: 'acc-1', allowedUntil: UNTIL };
      },
    });
    open();
    await fill('They forgot their PIN');
    await userEvent.click(next());
    await userEvent.click(screen.getByRole('button', { name: /^Yes, / }));
    expect(await screen.findByText(en['asi.err.server'])).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/can set a new PIN until/)).toBeInTheDocument();
    expect(api.calls(FORGOT).map((c) => c.body)).toEqual([{ phone: PHONE, reason: REASON }, { phone: PHONE, reason: REASON }]);
  });
});

describe('App sign-in help: who has it', () => {
  it('only the CEO, Manager and Team Lead portals have the screen, at the same address', () => {
    const having = PORTALS.filter((p) => p.screens.some((s) => s.id === 'App-SignInHelp'));
    expect(having.map((p) => p.key)).toEqual(['ceo', 'manager', 'team-lead']);
    for (const p of having) expect(p.screens.find((s) => s.id === 'App-SignInHelp')!.path).toBe('app-sign-in-help');
  });

  it("is in the Manager's menu, right after App sign-ups", () => {
    const work = managerSidebar.sections.find((s) => s.label === 'navSection.work')!.items.map((i) => i.screen);
    expect(work[work.indexOf('MG-AppSignups') + 1]).toBe('App-SignInHelp');
    signInAs('manager');
    mockApi({});
    renderScreen(<div>page</div>, { portal: 'manager', path: '/manager/app-sign-in-help' });
    const item = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'App sign-in help' });
    expect(item).toHaveAttribute('href', '/manager/app-sign-in-help');
    expect(item).toHaveClass('active');
    expect(portalByKey('manager').sidebar).toBe(managerSidebar);
  });

  it("opens at its address with the number a person's page brought", async () => {
    signInAs('manager');
    mockApi({});
    const qc = createQueryClient();
    qc.setDefaultOptions({ queries: { retry: false } });
    render(
      <AppProviders queryClient={qc}>
        <MemoryRouter initialEntries={[{ pathname: '/manager/app-sign-in-help', state: { signInHelpPhone: PHONE } }]}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );
    expect(await screen.findByRole('heading', { name: 'App sign-in help', level: 1 }, { timeout: 4000 })).toBeInTheDocument();
    await waitFor(() => expect(form().getByLabelText(/Mobile number of the person/)).toHaveValue(PHONE));
    expect(next()).toBeDisabled();
  });
});
