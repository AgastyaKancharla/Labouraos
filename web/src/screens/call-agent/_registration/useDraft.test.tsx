import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { AppProviders, createQueryClient } from '../../../App';
import { signInAs } from '../../../test/utils';
import { listRecords } from './draftStore';
import { clearDraft, draftKey, openOnNextVisit, readDraft, useDraft, withoutOtp } from './useDraft';

interface Form {
  name: string;
  otp: string;
  otpRequestId: string | null;
  referredBy: { code: string; name: string } | null;
}
const EMPTY: Form = { name: '', otp: '', otpRequestId: null, referredBy: null };

function DraftForm({ onClear }: { onClear?: (clear: () => string) => void }) {
  const [form, setForm, draft] = useDraft<Form>('test-form', EMPTY);
  onClear?.(draft.clear);
  return (
    <div>
      <label>
        Name
        <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
      </label>
      <button type="button" onClick={() => setForm((f) => ({ ...f, otp: '482913', otpRequestId: 'req-1', referredBy: { code: 'RF-0012', name: 'Asha' } }))}>
        fill otp
      </button>
      {draft.restored && <p>restored</p>}
    </div>
  );
}

function mount(onClear?: (clear: () => string) => void) {
  return render(
    <AppProviders queryClient={createQueryClient()}>
      <MemoryRouter>
        <DraftForm onClear={onClear} />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('registration drafts', () => {
  afterEach(() => vi.useRealTimers());

  it('survive closing the tab (localStorage), never keep an OTP, and are cleared on submit', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const staff = signInAs('call_agent');
    const first = mount();
    await userEvent.type(screen.getByLabelText('Name'), 'Ramesh');
    await userEvent.click(screen.getByRole('button', { name: 'fill otp' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    const [record] = listRecords(staff.id);
    const saved = record!.data;
    expect(saved).toEqual({ name: 'Ramesh', referredBy: { code: 'RF-0012', name: 'Asha' } });
    expect(JSON.stringify(record)).not.toContain('482913');
    first.unmount();

    // The tab is closed: sessionStorage is gone, the draft is not.
    sessionStorage.clear();
    let clear: () => string = () => '';
    openOnNextVisit('test-form', staff.id, `id:${record!.id}`);
    mount((c) => (clear = c));
    expect(screen.getByLabelText('Name')).toHaveValue('Ramesh');
    expect(screen.getByText('restored')).toBeInTheDocument();
    act(() => void clear());
    expect(listRecords(staff.id)).toEqual([]);
  });

  it('keeps every form typed, with no limit, and a new visit opens empty', async () => {
    const staff = signInAs('call_agent');
    for (let i = 1; i <= 12; i += 1) {
      sessionStorage.clear(); // a new visit, not a reload of the same form
      const view = mount();
      expect(screen.getByLabelText('Name')).toHaveValue('');
      await userEvent.type(screen.getByLabelText('Name'), `Person ${i}`);
      view.unmount(); // at once: the 400 ms wait has not passed
    }
    expect(listRecords(staff.id)).toHaveLength(12);
    sessionStorage.clear();
    mount().unmount(); // opened and left untouched: no draft
    expect(listRecords(staff.id)).toHaveLength(12);
  });

  it('strips OTP fields at any depth but keeps record codes', () => {
    expect(withoutOtp({ code: '1234', otpCode: '1', mobileOtp: 'x', mobile_otp: 'y', OTP: 'z', verificationCode: 'v', notPresent: true, partner: { code: 'RF-0012' }, rows: [{ otpRequestId: 'r', name: 'a' }] })).toEqual({
      notPresent: true,
      partner: { code: 'RF-0012' },
      rows: [{ name: 'a' }],
    });
  });

  it('picks up a draft the earlier version kept in the tab, and clears both', () => {
    const key = draftKey('job-seeker', 'staff-ca');
    sessionStorage.setItem(key, JSON.stringify({ name: 'Old', otpRequestId: 'r1' }));
    expect(readDraft(key)).toEqual({ name: 'Old' });
    clearDraft(key);
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('keeps the form working when storage is blocked', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      expect(readDraft('laboura.draft.x.y')).toBeNull();
      const staff = signInAs('call_agent');
      const view = mount();
      expect(screen.getByLabelText('Name')).toHaveValue('');
      expect(() => view.unmount()).not.toThrow();
      expect(listRecords(staff.id)).toEqual([]);
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });
});
