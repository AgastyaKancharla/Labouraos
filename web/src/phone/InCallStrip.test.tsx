import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserPhone, type PhoneEngine } from './BrowserPhone';
import { usePhone } from './PhoneProvider';
import { QuickActions } from './QuickActions';
import { I18nProvider } from '../i18n/I18nProvider';
import { api, CALL_CREATED_EVENT, CALL_OUTCOME_SAVED_EVENT, CALL_PLACED_EVENT, RECORD_REGISTERED_EVENT } from '../lib/api/client';
import { outcomeGateStore } from '../phone/outcomeOwed';
import { reloadForNewVersion, resetStaleBuildForTests } from '../lib/staleBuild';
import { PortalContext } from '../portals/PortalContext';
import { portalByKey, type PortalKey } from '../portals';

vi.mock('../lib/api/client', async (orig) => {
  const real = await orig<typeof import('../lib/api/client')>();
  return { ...real, api: { ...real.api, get: vi.fn() } };
});

class FakePhone implements PhoneEngine {
  handlers = new Map<string, (d: { code?: number; state?: string }) => void>();
  login = vi.fn();
  logout = vi.fn();
  answer = vi.fn();
  reject = vi.fn();
  terminate = vi.fn();
  mute = vi.fn();
  unMute = vi.fn();
  hold = vi.fn();
  unHold = vi.fn();
  sendDtmf = vi.fn();
  transfer = vi.fn();
  merge = vi.fn();
  cancel = vi.fn();
  on(event: string, handler: (d: { code?: number; state?: string }) => void) {
    this.handlers.set(event, handler);
  }
  fire(event: string, state?: string) {
    act(() => this.handlers.get(event)?.({ code: 200, state }));
  }
}

const CALL_ID = 'call-abc-1';
const recent = [{ id: CALL_ID, direction: 'outbound', name: 'Asha Rao', personCode: 'JS-00012' }];
const RESULT_URL = `/call-work/calls/${CALL_ID}`;
/** What the calling system says became of the call (read only after it ends, on the call agent console). */
let callResult: Record<string, unknown> = { final: true, answered: true };
beforeEach(() => {
  callResult = { final: true, answered: true };
});

let latestPhone: ReturnType<typeof usePhone> = null;

function Probe() {
  const { pathname, search } = useLocation();
  const phone = usePhone();
  latestPhone = phone;
  return (
    <>
      <div data-testid="where">{pathname + search}</div>
      <div data-testid="state">{phone?.state.kind}</div>
    </>
  );
}

async function setup(portal: PortalKey = 'call-agent', path = '/call-agent') {
  const phone = new FakePhone();
  (api.get as ReturnType<typeof vi.fn>).mockImplementation(async (url: string) => {
    if (url === '/call-tab/recent') return recent;
    if (url === RESULT_URL) return callResult;
    return { enabled: true, userId: 'u1', password: 'pw', sbc: 'sbc.example' };
  });
  render(
    <I18nProvider>
      <MemoryRouter initialEntries={[path]}>
        <PortalContext.Provider value={portalByKey(portal)}>
          <BrowserPhone engineFactory={async () => phone}>
            <Probe />
            {/* Owner, 18 Dec 2026: the call's buttons live on the Call page now (the bar is one slim line). */}
            <QuickActions variant="panel" />
          </BrowserPhone>
        </PortalContext.Provider>
      </MemoryRouter>
    </I18nProvider>,
  );
  await waitFor(() => expect(phone.login).toHaveBeenCalled());
  phone.fire('login');
  return phone;
}

/** The agent presses Call: the request, its reply with the call id, the ring (answered by itself) and the other side picking up. */
async function placeCall(phone: FakePhone) {
  act(() => {
    window.dispatchEvent(new CustomEvent(CALL_PLACED_EVENT));
    window.dispatchEvent(new CustomEvent(CALL_CREATED_EVENT, { detail: { callRecordId: CALL_ID } }));
  });
  phone.fire('inComingCall');
  phone.fire('answered');
  await screen.findByTestId('quick-actions');
}

function setNarrow(narrow: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: narrow && query.includes('760px'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  });
}

const hrefs = () => within(screen.getByTestId('quick-actions')).getAllByRole('link').map((a) => a.getAttribute('href') ?? '');

describe('the in-call strip on the phone bar', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
    });
    setNarrow(false);
  });
  afterEach(() => {
    vi.clearAllMocks();
    resetStaleBuildForTests();
    window.sessionStorage.clear();
  });

  it('is not shown while the phone is only ready', async () => {
    await setup();
    expect(await screen.findByText('Phone ready')).toBeTruthy();
    expect(screen.queryByTestId('quick-actions')).toBeNull();
  });

  it('shows to a call agent while the call is ringing, with who it is with', async () => {
    const phone = await setup();
    act(() => {
      window.dispatchEvent(new CustomEvent(CALL_PLACED_EVENT));
      window.dispatchEvent(new CustomEvent(CALL_CREATED_EVENT, { detail: { callRecordId: CALL_ID } }));
    });
    phone.fire('inComingCall'); // rings (auto-answered), not live yet
    expect(await screen.findByTestId('quick-actions')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('phone-who').textContent).toContain('Asha Rao · JS-00012'));
  });

  it('shows every button to a call agent on a live call with a job seeker, and each opens the existing screen', async () => {
    const phone = await setup();
    await placeCall(phone);
    await waitFor(() => expect(hrefs()).toContain('/call-agent/interviews/book?person=JS-00012&call=call-abc-1'));
    expect(hrefs()).toEqual([
      '/call-agent/register/job-seeker',
      '/call-agent/register/business',
      '/call-agent/vacancies/new',
      '/call-agent/register/referral',
      '/call-agent/search',
      '/call-agent/calls/call-abc-1',
      '/call-agent/interviews/book?person=JS-00012&call=call-abc-1',
      '/call-agent/call',
    ]);
    for (const label of ['+ Job seeker', '+ Business', '+ Vacancy', '+ Partner', 'Find', 'Note / outcome', 'Book interview', 'Back to call']) {
      expect(screen.getByRole('link', { name: label })).toBeTruthy();
    }
  });

  it('no link holds ten digits or a prefill reference', async () => {
    const phone = await setup();
    await placeCall(phone);
    await waitFor(() => expect(hrefs().length).toBe(8));
    for (const href of hrefs()) {
      expect(href).not.toMatch(/\d{10}/);
      expect(href).not.toMatch(/prefill/i);
    }
  });

  it('opening a screen keeps the call: no sign-out, no hang-up, and the strip stays', async () => {
    const phone = await setup();
    await placeCall(phone);
    await userEvent.click(screen.getByRole('link', { name: '+ Vacancy' }));
    expect(screen.getByTestId('where').textContent).toBe('/call-agent/vacancies/new');
    await userEvent.click(screen.getByRole('link', { name: 'Find' }));
    expect(screen.getByTestId('where').textContent).toBe('/call-agent/search');
    expect(phone.logout).not.toHaveBeenCalled();
    expect(phone.terminate).not.toHaveBeenCalled();
    expect(screen.getByTestId('state').textContent).toBe('live');
    expect(screen.getByTestId('quick-actions')).toBeTruthy();
  });

  it('Back to call is not offered on the Call tab', async () => {
    const phone = await setup('call-agent', '/call-agent/call');
    await placeCall(phone);
    expect(screen.queryByRole('link', { name: 'Back to call' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Find' })).toBeTruthy();
  });

  it('a Team Lead gets only the buttons his portal has', async () => {
    const phone = await setup('team-lead', '/team-lead');
    await placeCall(phone);
    const team = portalByKey('team-lead').screens.map((s) => s.id);
    // 21 Dec 2026: a Team Lead adds vacancies for an agent, so the button shows; it only shows where the portal has the screen.
    expect(team).toContain('CA09-AddVacancy');
    expect(screen.getByRole('link', { name: '+ Vacancy' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Find' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to call' })).toBeTruthy();
  });

  it('a page outside any portal shows no strip', async () => {
    const phone = new FakePhone();
    (api.get as ReturnType<typeof vi.fn>).mockResolvedValue({ enabled: true, userId: 'u1', password: 'pw', sbc: 's' });
    render(
      <I18nProvider>
        <BrowserPhone engineFactory={async () => phone} />
      </I18nProvider>,
    );
    await waitFor(() => expect(phone.login).toHaveBeenCalled());
    phone.fire('login');
    act(() => {
      window.dispatchEvent(new CustomEvent(CALL_PLACED_EVENT));
    });
    phone.fire('inComingCall');
    phone.fire('answered');
    expect(await screen.findByRole('button', { name: 'Hang up' })).toBeTruthy();
    expect(screen.queryByTestId('quick-actions')).toBeNull();
  });

  it('an incoming call from a caller we do not know shows "Unknown caller" with the last 4 digits only', async () => {
    const phone = await setup();
    // IncomingCallWatcher tells the phone who rings (the live channel's name, code and masked number).
    act(() => latestPhone!.actions.noteIncoming({ callbackTaskId: 'task-77', known: false, name: null, code: null, maskedPhone: 'XXXXXX4321' }));
    phone.fire('inComingCall');
    expect((await screen.findByTestId('phone-who')).textContent).toContain('Unknown caller ••4321');
    expect(document.body.textContent).not.toMatch(/\d{5,}/);
    expect(latestPhone!.callContext).toEqual({ direction: 'inbound', callRecordId: null, callbackTaskId: 'task-77', startedAt: null, subject: { type: null, code: null, name: null, last4: '4321', number: null } });
  });

  it('an incoming call from an unsaved number says "Incoming call · <number>" when the ring event gave it before or after the phone rang (26 Dec 2026)', async () => {
    const phone = await setup();
    // The ring event has no callback task yet (TeleCMI's live event): the bar still shows the number.
    act(() => latestPhone!.actions.noteIncoming({ callbackTaskId: null, known: false, name: null, code: null, maskedPhone: '98765 43210' }));
    phone.fire('inComingCall');
    expect((await screen.findByTestId('phone-who')).textContent).toContain('Incoming call · 98765 43210');
    expect(document.body.textContent).not.toContain('Unknown caller');
    expect(latestPhone!.callContext).toMatchObject({ direction: 'inbound', callbackTaskId: null, subject: { type: null, code: null, name: null, last4: '3210', number: '98765 43210' } });
  });

  it('the ring event arriving after the phone already rings fills the bar in, and a later one with a task keeps its task', async () => {
    const phone = await setup();
    phone.fire('inComingCall');
    expect((await screen.findByTestId('phone-who')).textContent).toContain('Unknown caller');
    act(() => latestPhone!.actions.noteIncoming({ callbackTaskId: null, known: false, name: null, code: null, maskedPhone: '98765 43210' }));
    await waitFor(() => expect(screen.getByTestId('phone-who').textContent).toContain('Incoming call · 98765 43210'));
    act(() => latestPhone!.actions.noteIncoming({ callbackTaskId: 'task-5', known: false, name: null, code: null, maskedPhone: '98765 43210' }));
    expect(latestPhone!.callContext?.callbackTaskId).toBe('task-5');
    act(() => latestPhone!.actions.noteIncoming({ callbackTaskId: null, known: false, name: null, code: null, maskedPhone: '98765 43210' }));
    expect(latestPhone!.callContext?.callbackTaskId).toBe('task-5');
  });

  it('a known incoming caller: the context holds the code, the name and the last 4 digits, and Book interview opens his screen', async () => {
    const phone = await setup();
    act(() => latestPhone!.actions.noteIncoming({ callbackTaskId: 'task-77', known: true, name: 'Asha Rao', code: 'JS-00012', maskedPhone: 'XXXXXX4321' }));
    phone.fire('inComingCall');
    phone.fire('answered');
    await screen.findByTestId('quick-actions');
    expect(latestPhone!.callContext?.subject).toEqual({ type: 'job_seeker', code: 'JS-00012', name: 'Asha Rao', last4: '4321', number: null });
    expect(latestPhone!.callContext?.direction).toBe('inbound');
    expect(latestPhone!.callContext?.startedAt).not.toBeNull();
    expect(hrefs()).toContain('/call-agent/interviews/book?person=JS-00012');
    expect(hrefs()).toContain('/call-agent/incoming?task=task-77');
    // Nothing of the number but its last 4 digits is anywhere in the context.
    expect(JSON.stringify(latestPhone!.callContext?.subject)).not.toMatch(/\d{6,}/);
  });

  it('there is no context without a call', async () => {
    await setup();
    expect(latestPhone!.callContext).toBeNull();
    expect(latestPhone!.endedCall).toBeNull();
  });

  it('on a narrow screen the buttons fold into one "+ Add" sheet', async () => {
    setNarrow(true);
    const phone = await setup();
    await placeCall(phone);
    expect(screen.queryByRole('link', { name: '+ Vacancy' })).toBeNull();
    const add = screen.getByRole('button', { name: '+ Add' });
    expect(add.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(add);
    const sheet = screen.getByTestId('quick-actions-sheet');
    expect(within(sheet).getByRole('link', { name: '+ Vacancy' })).toBeTruthy();
    await userEvent.click(within(sheet).getByRole('link', { name: 'Find' }));
    expect(screen.getByTestId('where').textContent).toBe('/call-agent/search');
    expect(screen.queryByTestId('quick-actions-sheet')).toBeNull();
    expect(phone.terminate).not.toHaveBeenCalled();
  });
});

describe('a live call is never dropped by a reload', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
    });
    setNarrow(false);
  });
  afterEach(() => {
    vi.clearAllMocks();
    resetStaleBuildForTests();
    window.sessionStorage.clear();
  });

  const stale = new TypeError('Failed to fetch dynamically imported module: https://app.laboura.com/assets/CA09-x.js');

  it('asks before the tab is closed or reloaded while live, and not otherwise', async () => {
    const phone = await setup();
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(leave()).toBe(false);
    await placeCall(phone);
    expect(leave()).toBe(true);
    phone.fire('ended');
    expect(leave()).toBe(false);
  });

  it('also asks while the phone is ringing', async () => {
    const phone = await setup();
    phone.fire('inComingCall');
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('a new version waits until the call ends, says so, then reloads once', async () => {
    const phone = await setup();
    await placeCall(phone);
    const reload = vi.fn();
    act(() => void reloadForNewVersion(stale, Date.now(), reload));
    expect(reload).not.toHaveBeenCalled();
    expect(await screen.findByText('A new version is ready. It loads after this call.')).toBeTruthy();
    phone.fire('ended');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('A new version is ready. It loads after this call.')).toBeNull();
  });
});

describe('linking a call to the person registered from it', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
    });
    setNarrow(false);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    recent.splice(0, recent.length, { id: CALL_ID, direction: 'outbound', name: 'Asha Rao', personCode: 'JS-00012' });
    resetStaleBuildForTests();
  });
  const registered = () =>
    act(() => {
      window.dispatchEvent(new CustomEvent(RECORD_REGISTERED_EVENT, { detail: { subjectType: 'job_seeker', id: 'js-uuid-9', code: 'JS-00099' } }));
    });

  it('links a call to an unknown number to the job seeker registered during it', async () => {
    recent.splice(0, recent.length, { id: CALL_ID, direction: 'outbound' } as (typeof recent)[number]);
    const post = vi.spyOn(api, 'post').mockResolvedValue({});
    const phone = await setup();
    await placeCall(phone);
    registered();
    await waitFor(() => expect(post).toHaveBeenCalledWith(`/calls/${CALL_ID}/subject`, { subjectType: 'job_seeker', subjectId: 'js-uuid-9' }));
    await waitFor(() => expect(screen.getByTestId('phone-who').textContent).toContain('JS-00099'));
    // Registering a second person does not move the call.
    registered();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('also links after the call has ended, while the outcome is still waiting', async () => {
    recent.splice(0, recent.length, { id: CALL_ID, direction: 'outbound' } as (typeof recent)[number]);
    const post = vi.spyOn(api, 'post').mockResolvedValue({});
    const phone = await setup();
    await placeCall(phone);
    phone.fire('ended');
    await screen.findByTestId('call-ended');
    // Owner, 18 Dec 2026: the 30-second After-call work is shown running down.
    expect(screen.getByTestId('after-call-countdown').textContent).toMatch(/^After-call work · (0:30|0:2\d) left$/);
    registered();
    await waitFor(() => expect(post).toHaveBeenCalledWith(`/calls/${CALL_ID}/subject`, expect.objectContaining({ subjectId: 'js-uuid-9' })));
  });

  it('does nothing for a call that is already with a known person', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({});
    const phone = await setup();
    await placeCall(phone);
    await waitFor(() => expect(screen.getByTestId('phone-who').textContent).toContain('JS-00012'));
    registered();
    expect(post).not.toHaveBeenCalled();
  });
});

describe('Call ended · Save outcome', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
    });
    setNarrow(false);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    resetStaleBuildForTests();
  });

  it('is not shown before the call, nor for a call nobody answered', async () => {
    const phone = await setup();
    expect(screen.queryByTestId('call-ended')).toBeNull();
    act(() => {
      window.dispatchEvent(new CustomEvent(CALL_PLACED_EVENT));
    });
    phone.fire('inComingCall');
    phone.fire('ended');
    expect(screen.queryByTestId('call-ended')).toBeNull();
  });

  it('replaces the strip when the call ends and links to the note and outcome of that call', async () => {
    const phone = await setup();
    await placeCall(phone);
    await waitFor(() => expect(hrefs().length).toBe(8));
    phone.fire('ended');
    expect(screen.queryByTestId('quick-actions')).toBeNull();
    // 28 Dec: the box opens where the agent is; no link, no navigation.
    const save = await screen.findByRole('button', { name: 'Save outcome' });
    expect(screen.getByTestId('call-ended').textContent).toContain('Call ended · 0:0');
    await userEvent.click(save);
    expect(screen.getByTestId('where').textContent).toBe('/call-agent');
    expect(outcomeGateStore.get().box).toBe(CALL_ID);
    // Still there until the outcome is saved.
    expect(screen.getByTestId('call-ended')).toBeTruthy();
  });

  it('goes away when the outcome is saved, and not for another call’s outcome', async () => {
    const phone = await setup();
    await placeCall(phone);
    phone.fire('ended');
    await screen.findByTestId('call-ended');
    act(() => {
      window.dispatchEvent(new CustomEvent(CALL_OUTCOME_SAVED_EVENT, { detail: { callRecordId: 'another-call' } }));
    });
    expect(screen.getByTestId('call-ended')).toBeTruthy();
    act(() => {
      window.dispatchEvent(new CustomEvent(CALL_OUTCOME_SAVED_EVENT, { detail: { callRecordId: CALL_ID } }));
    });
    expect(screen.queryByTestId('call-ended')).toBeNull();
  });

  it('owner, 17 Dec 2026: never asks the server to keep After-call work past the minute, even while the outcome is unsaved', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ held: true });
    const phone = await setup();
    await placeCall(phone);
    phone.fire('ended');
    await screen.findByTestId('call-ended');
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(post).not.toHaveBeenCalledWith('/attendance/after-call-hold', {});
    post.mockRestore();
  });

  it('goes away by itself 10 minutes after the call, and can be dismissed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const phone = await setup();
    await placeCall(phone);
    phone.fire('ended');
    await screen.findByTestId('call-ended');
    act(() => {
      vi.advanceTimersByTime(9 * 60_000);
    });
    expect(screen.getByTestId('call-ended')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(61_000);
    });
    expect(screen.queryByTestId('call-ended')).toBeNull();

    await placeCall(phone);
    phone.fire('ended');
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(await screen.findByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('call-ended')).toBeNull();
  });

  it('a number with no record asks for the details first', async () => {
    const phone = await setup();
    (api.get as ReturnType<typeof vi.fn>).mockImplementation(async (url: string) =>
      url === RESULT_URL ? callResult : url === '/call-tab/recent' ? [{ id: CALL_ID, direction: 'outbound', name: null, personCode: null }] : { enabled: true, userId: 'u1', password: 'pw', sbc: 's' },
    );
    await placeCall(phone);
    phone.fire('ended');
    const add = await screen.findByRole('link', { name: 'Add details' });
    expect(add.getAttribute('href')).toBe('/call-agent/register/job-seeker');
  });

  it('28 Dec: says it is waiting until the calling system has the result', async () => {
    callResult = { final: false };
    const phone = await setup();
    await placeCall(phone);
    phone.fire('ended');
    expect(await screen.findByText('Call ended — waiting for the result…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save outcome' })).toBeNull();
  });

  it('28 Dec: an unanswered call is logged by itself, then the bar goes back to Phone ready', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    callResult = {
      final: true,
      answered: false,
      subjectType: 'job_seeker',
      subjectId: 'js-1',
      startedAt: '2026-12-28T08:27:00Z',
      noAnswer: { endedAt: '2026-12-28T08:28:00Z', whatsapp: { status: 'sent', at: '2026-12-28T08:28:01Z' } },
    };
    const phone = await setup();
    await placeCall(phone);
    phone.fire('ended');
    expect(await screen.findByText('No answer — logged. WhatsApp sent.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save outcome' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Save outcome' })).toBeNull();
    expect(screen.getByTestId('where').textContent).toBe('/call-agent');
    act(() => {
      vi.advanceTimersByTime(6100);
    });
    expect(screen.queryByTestId('call-ended')).toBeNull();
    expect(screen.getByText('Phone ready')).toBeTruthy();
  });

  it('does not claim a WhatsApp that did not go out', async () => {
    callResult = { final: true, answered: false, subjectType: 'business', subjectId: 'b1', noAnswer: { endedAt: '2026-12-28T08:28:00Z', whatsapp: null } };
    const phone = await setup();
    await placeCall(phone);
    phone.fire('ended');
    expect(await screen.findByText('No answer — logged.')).toBeTruthy();
  });
});
