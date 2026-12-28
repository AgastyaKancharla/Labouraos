import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen } from '../../test/utils';
import { DateField } from './DateField';
import { MobileField } from './MobileField';
import { MoneyField, formatMoneyTyping } from './MoneyField';
import { OtpInput } from './OtpInput';
import { OtpVerification } from './OtpVerification';
import { PincodeField } from './PincodeField';
import { SearchSelect } from './SearchSelect';
import { SelectField } from './TextField';

function Controlled<T>({ initial, render }: { initial: T; render: (v: T, set: (v: T) => void) => React.ReactNode }) {
  const [v, set] = useState<T>(initial);
  return <>{render(v, set)}</>;
}

describe('MobileField', () => {
  it('keeps +91 fixed and exactly 10 digits', async () => {
    const onChange = vi.fn();
    renderScreen(<Controlled initial="" render={(v, set) => <MobileField value={v} onChange={(d) => { set(d); onChange(d); }} />} />);
    const input = screen.getByLabelText('Mobile number');
    expect(screen.getByText('+91')).toBeInTheDocument();
    await userEvent.type(input, '98a765432109');
    expect(input).toHaveValue('9876543210');
    expect(onChange).toHaveBeenLastCalledWith('9876543210');
  });

  it('explains an invalid number after leaving the box', async () => {
    renderScreen(<Controlled initial="" render={(v, set) => <MobileField value={v} onChange={set} />} />);
    await userEvent.type(screen.getByLabelText('Mobile number'), '12345');
    await userEvent.tab();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the 10-digit mobile number.');
    expect(screen.getByLabelText('Mobile number')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('MoneyField', () => {
  it('adds Indian commas while typing and reports paise', async () => {
    const onChange = vi.fn();
    renderScreen(<Controlled<number | null> initial={null} render={(v, set) => <MoneyField label="Salary" value={v} onChange={(p) => { set(p); onChange(p); }} />} />);
    const input = screen.getByLabelText('Salary');
    await userEvent.type(input, '412600.5');
    expect(input).toHaveValue('4,12,600.5');
    expect(onChange).toHaveBeenLastCalledWith(41260050);
    expect(screen.getByText('₹')).toBeInTheDocument();
  });

  it('formats typing safely', () => {
    expect(formatMoneyTyping('00015000')).toBe('15,000');
    expect(formatMoneyTyping('12.3456')).toBe('12.34');
    expect(formatMoneyTyping('abc')).toBe('');
    expect(formatMoneyTyping('.5')).toBe('0.5');
  });

  it('offers the per month / per day choice', async () => {
    const onPeriod = vi.fn();
    renderScreen(<MoneyField label="Salary" value={1500000} onChange={() => {}} period="month" onPeriodChange={onPeriod} />);
    expect(screen.getByLabelText('Salary')).toHaveValue('15,000');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Paid' }), 'day');
    expect(onPeriod).toHaveBeenCalledWith('day');
  });

  // BUG-FIN-01: typing "-499" must never be silently turned into a saved ₹499,
  // and ₹0 must explain itself instead of just greying out the button.
  describe('mustBePositive (BUG-FIN-01)', () => {
    it('never turns a typed minus into a positive amount, and explains why', async () => {
      const onChange = vi.fn();
      renderScreen(
        <Controlled<number | null>
          initial={null}
          render={(v, set) => <MoneyField label="Amount credited" value={v} onChange={(p) => { set(p); onChange(p); }} mustBePositive required />}
        />,
      );
      const input = screen.getByLabelText(/^Amount credited/);
      await userEvent.type(input, '-499');
      // The box may show the digits, but it must never hand a positive amount to the caller.
      expect(onChange).not.toHaveBeenCalledWith(49900);
      expect(onChange).toHaveBeenLastCalledWith(null);
      expect(screen.getByRole('alert')).toHaveTextContent('Amount must be more than ₹0.');
    });

    it('explains why ₹0 cannot be saved instead of only greying out the button', async () => {
      const onChange = vi.fn();
      renderScreen(
        <Controlled<number | null>
          initial={null}
          render={(v, set) => <MoneyField label="Amount (₹)" value={v} onChange={(p) => { set(p); onChange(p); }} mustBePositive required />}
        />,
      );
      await userEvent.type(screen.getByLabelText(/^Amount \(₹\)/), '0');
      expect(onChange).toHaveBeenLastCalledWith(0);
      expect(screen.getByRole('alert')).toHaveTextContent('Enter an amount more than ₹0.');
    });

    it('clears the negative message once a valid positive amount is typed', async () => {
      renderScreen(<Controlled<number | null> initial={null} render={(v, set) => <MoneyField label="Amount credited" value={v} onChange={set} mustBePositive required />} />);
      const input = screen.getByLabelText(/^Amount credited/);
      await userEvent.type(input, '-499');
      expect(screen.getByRole('alert')).toHaveTextContent('Amount must be more than ₹0.');
      await userEvent.clear(input);
      await userEvent.type(input, '499');
      expect(input).toHaveValue('499');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('does not apply to a field where ₹0 is a real value (no mustBePositive)', async () => {
      const onChange = vi.fn();
      renderScreen(<Controlled<number | null> initial={null} render={(v, set) => <MoneyField label="Reward" value={v} onChange={(p) => { set(p); onChange(p); }} required />} />);
      await userEvent.type(screen.getByLabelText(/^Reward/), '0');
      expect(onChange).toHaveBeenLastCalledWith(0);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });
});

describe('DateField', () => {
  it('blocks dates of birth under 18', () => {
    renderScreen(<DateField label="Date of birth" mode="dob" value="2010-01-01" onChange={() => {}} />, { now: new Date('2026-11-11T06:00:00Z') });
    const input = screen.getByLabelText(/^Date of birth/);
    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveValue('01-01-2010');
    expect(screen.getByRole('alert')).toHaveTextContent('Must be 18 or older.');
  });

  it('types the date of birth as numbers and adds the dashes (21 Nov)', async () => {
    const onChange = vi.fn();
    renderScreen(
      <Controlled initial="" render={(v, set) => <DateField label="Date of birth" mode="dob" value={v} onChange={(d) => { set(d); onChange(d); }} />} />,
      { now: new Date('2026-11-11T06:00:00Z') },
    );
    const input = screen.getByLabelText(/^Date of birth/);
    expect(input).toHaveAttribute('inputmode', 'numeric');
    await userEvent.type(input, '2209');
    expect(input).toHaveValue('22-09');
    expect(onChange).not.toHaveBeenCalledWith(expect.stringMatching(/\d/));
    await userEvent.type(input, '2006');
    expect(input).toHaveValue('22-09-2006');
    // Stored exactly as before: the ISO day.
    expect(onChange).toHaveBeenLastCalledWith('2006-09-22');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('refuses a day that does not exist and a date in the future', async () => {
    const onChange = vi.fn();
    renderScreen(
      <Controlled initial="" render={(v, set) => <DateField label="Date of birth" mode="dob" value={v} onChange={(d) => { set(d); onChange(d); }} />} />,
      { now: new Date('2026-11-11T06:00:00Z') },
    );
    const input = screen.getByLabelText(/^Date of birth/);
    await userEvent.type(input, '31022000');
    expect(input).toHaveValue('31-02-2000');
    expect(screen.getByRole('alert')).toHaveTextContent('not a real date');
    expect(onChange).not.toHaveBeenCalledWith('2000-02-31');
    await userEvent.clear(input);
    await userEvent.type(input, '01012030');
    expect(screen.getByRole('alert')).toHaveTextContent('can’t be in the future');
  });

  it('still refuses under 18 when typed, with the same message', async () => {
    renderScreen(
      <Controlled initial="" render={(v, set) => <DateField label="Date of birth" mode="dob" value={v} onChange={set} />} />,
      { now: new Date('2026-11-11T06:00:00Z') },
    );
    await userEvent.type(screen.getByLabelText(/^Date of birth/), '12112008');
    expect(screen.getByRole('alert')).toHaveTextContent('Must be 18 or older.');
  });

  const hiddenCalendar = () => document.querySelector('input[type="date"]') as HTMLInputElement;

  it('opens the browser calendar straight away from the 📅 button, with no second visible box', async () => {
    const showPicker = vi.fn();
    const original = HTMLInputElement.prototype.showPicker;
    HTMLInputElement.prototype.showPicker = showPicker;
    try {
      renderScreen(<Controlled initial="" render={(v, set) => <DateField label="Date of birth" mode="dob" value={v} onChange={set} />} />, { now: new Date('2026-11-11T06:00:00Z') });
      expect(screen.queryByLabelText('Date of birth (calendar)')).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Pick the date of birth from a calendar' }));
      expect(showPicker).toHaveBeenCalledTimes(1);
      const hidden = hiddenCalendar();
      expect(hidden).toHaveAttribute('aria-hidden', 'true');
      expect(hidden).toHaveAttribute('max', '2008-11-11');
      expect(hidden).toHaveAttribute('min', '1940-01-01');
    } finally {
      HTMLInputElement.prototype.showPicker = original;
    }
  });

  it('falls back to focusing and clicking the hidden date box when showPicker is missing or throws', async () => {
    const original = HTMLInputElement.prototype.showPicker;
    const click = vi.spyOn(HTMLInputElement.prototype, 'click');
    try {
      renderScreen(<Controlled initial="" render={(v, set) => <DateField label="Date of birth" mode="dob" value={v} onChange={set} />} />, { now: new Date('2026-11-11T06:00:00Z') });
      // Missing.
      (HTMLInputElement.prototype as { showPicker?: unknown }).showPicker = undefined;
      await userEvent.click(screen.getByRole('button', { name: 'Pick the date of birth from a calendar' }));
      expect(click.mock.instances).toContain(hiddenCalendar());
      // Throws.
      click.mockClear();
      HTMLInputElement.prototype.showPicker = () => {
        throw new DOMException('not allowed', 'NotAllowedError');
      };
      await userEvent.click(screen.getByRole('button', { name: 'Pick the date of birth from a calendar' }));
      expect(click.mock.instances).toContain(hiddenCalendar());
    } finally {
      click.mockRestore();
      HTMLInputElement.prototype.showPicker = original;
    }
  });

  it('a day picked in the calendar fills the typed DD-MM-YYYY text', () => {
    const onChange = vi.fn();
    renderScreen(
      <Controlled initial="" render={(v, set) => <DateField label="Date of birth" mode="dob" value={v} onChange={(d) => { set(d); onChange(d); }} />} />,
      { now: new Date('2026-11-11T06:00:00Z') },
    );
    fireEvent.change(hiddenCalendar(), { target: { value: '1999-05-04' } });
    expect(onChange).toHaveBeenLastCalledWith('1999-05-04');
    expect(screen.getByLabelText(/^Date of birth/)).toHaveValue('04-05-1999');
  });
});

describe('PincodeField', () => {
  it('accepts 6 digits and asks to fill the city', async () => {
    const onComplete = vi.fn();
    renderScreen(<Controlled initial="" render={(v, set) => <PincodeField value={v} onChange={set} onComplete={onComplete} />} />);
    await userEvent.type(screen.getByLabelText('Pincode'), '56a00789');
    expect(screen.getByLabelText('Pincode')).toHaveValue('560078');
    expect(onComplete).toHaveBeenCalledWith('560078');
  });
});

describe('OtpInput', () => {
  it('fills every box from a pasted code and moves with the keyboard', async () => {
    const onComplete = vi.fn();
    renderScreen(<Controlled initial="" render={(v, set) => <OtpInput value={v} onChange={set} label="Login code" onComplete={onComplete} />} />);
    const boxes = screen.getAllByRole('textbox');
    expect(boxes).toHaveLength(6);
    await userEvent.click(boxes[0]);
    await userEvent.paste('481906');
    expect(boxes.map((b) => (b as HTMLInputElement).value).join('')).toBe('481906');
    expect(onComplete).toHaveBeenCalledWith('481906');
    expect(screen.getByRole('group', { name: 'Login code' })).toBeInTheDocument();
  });

  it('types forward and backspaces back', async () => {
    renderScreen(<Controlled initial="" render={(v, set) => <OtpInput value={v} onChange={set} label="Code" />} />);
    const boxes = screen.getAllByRole('textbox');
    await userEvent.click(boxes[0]);
    await userEvent.keyboard('12');
    expect(boxes[2]).toHaveFocus();
    await userEvent.keyboard('{Backspace}');
    expect(boxes[1]).toHaveFocus();
    expect((boxes[0] as HTMLInputElement).value + (boxes[1] as HTMLInputElement).value).toBe('1');
  });
});

describe('OtpVerification', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /**
   * The 30 s countdown starts in an effect, which can run after "Code sent" is already on screen (seen on a busy CI
   * machine). Time moved before then is never counted, so wait for the countdown itself before moving the clock.
   * Call after vi.useFakeTimers().
   */
  const watchCountdown = () => {
    const spy = vi.spyOn(globalThis, 'setInterval');
    return (count: number) => waitFor(() => expect(spy.mock.calls.filter(([, ms]) => ms === 1000)).toHaveLength(count));
  };

  it('sends, waits 30 s before resend, allows at most 3 resends and verifies', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const countdownStarted = watchCountdown();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    let n = 0;
    const onSend = vi.fn(async () => ({ requestId: `req-${++n}` }));
    const onVerify = vi.fn(async () => {});
    const onVerified = vi.fn();
    renderScreen(<OtpVerification mobile="9876543210" onSend={onSend} onVerify={onVerify} onVerified={onVerified} />);

    await user.click(screen.getByRole('button', { name: 'Send OTP' }));
    expect(await screen.findByText('Code sent to ******3210')).toBeInTheDocument();
    expect(screen.getByText(/Resend in 30 s/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resend OTP' })).not.toBeInTheDocument();

    for (let i = 0; i < 3; i++) {
      await countdownStarted(i + 1);
      await act(async () => {
        vi.advanceTimersByTime(31_000);
      });
      await user.click(await screen.findByRole('button', { name: 'Resend OTP' }));
      await screen.findByText(/Resend in|No resends left/);
    }
    expect(onSend).toHaveBeenCalledTimes(4);
    expect(onSend).toHaveBeenLastCalledWith('9876543210', 'req-3');
    await countdownStarted(4);
    await act(async () => {
      vi.advanceTimersByTime(31_000);
    });
    expect(screen.getByText('No resends left. Try again later.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resend OTP' })).not.toBeInTheDocument();

    const boxes = screen.getAllByRole('textbox');
    await user.click(boxes[0]);
    await user.paste('123456');
    await waitFor(() => expect(onVerified).toHaveBeenCalledWith('req-4'));
    expect(onVerify).toHaveBeenCalledWith('req-4', '123456');
    expect(screen.getByText(/Number verified/)).toBeInTheDocument();
  });

  it.each([
    [false, 'hides "Send by SMS" while SMS is off on the server (production: WhatsApp only)'],
    [true, 'offers "Send by SMS" after 30 s when the server has SMS (the test server)'],
  ])('smsCodes %s: %s', async (smsCodes) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const countdownStarted = watchCountdown();
    const api = mockApi({ 'GET /health': { status: 'ok', smsCodes, cardPayments: false } });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderScreen(<OtpVerification mobile="9876543210" onSend={async () => ({ requestId: 'req-1' })} onVerify={vi.fn()} onVerified={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Send OTP' }));
    await screen.findByText('Code sent to ******3210');
    await countdownStarted(1);
    await act(async () => {
      vi.advanceTimersByTime(31_000);
    });
    await screen.findByRole('button', { name: 'Resend OTP' });
    await waitFor(() => expect(api.calls('GET /health')).toHaveLength(1));
    if (smsCodes) expect(await screen.findByRole('button', { name: 'Send by SMS' })).toBeInTheDocument();
    else {
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.queryByRole('button', { name: 'Send by SMS' })).not.toBeInTheDocument();
    }
  });

  it('cannot send until the number has 10 valid digits', () => {
    renderScreen(<OtpVerification mobile="98765" onSend={vi.fn()} onVerify={vi.fn()} onVerified={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Send OTP' })).toBeDisabled();
  });

  it('opens the existing record instead of creating a duplicate', async () => {
    const onAlready = vi.fn();
    renderScreen(
      <OtpVerification
        mobile="9876543210"
        onSend={async () => ({ alreadyRegistered: true as const, type: 'job_seeker', code: 'JS-00203' })}
        onVerify={vi.fn()}
        onVerified={vi.fn()}
        onAlreadyRegistered={onAlready}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send OTP' }));
    // Names the kind of record (job seeker, business or referral partner) and its code.
    const open = await screen.findByRole('button', { name: /Already registered — open it · the job seeker · JS-00203/ });
    await userEvent.click(open);
    expect(onAlready).toHaveBeenCalledWith({ type: 'job_seeker', code: 'JS-00203' });
  });

  it('an answer with neither requestId nor alreadyRegistered shows a clear error next to the button', async () => {
    renderScreen(<OtpVerification mobile="9876543210" onSend={async () => ({}) as never} onVerify={vi.fn()} onVerified={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Send OTP' }));
    expect(await screen.findByText('The code was not sent: the server gave no answer. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send OTP' })).toBeInTheDocument();
  });

  it('a business number says it is the business', async () => {
    renderScreen(
      <OtpVerification mobile="9876543210" onSend={async () => ({ alreadyRegistered: true as const, type: 'business', code: 'BZ-00009' })} onVerify={vi.fn()} onVerified={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send OTP' }));
    expect(await screen.findByRole('button', { name: /open it · the business · BZ-00009/ })).toBeInTheDocument();
  });

  it('shows the API error when the code is wrong', async () => {
    const { ApiError } = await import('../../lib/api/errors');
    renderScreen(
      <OtpVerification
        mobile="9876543210"
        onSend={async () => ({ requestId: 'r1' })}
        onVerify={async () => {
          throw new ApiError({ status: 400, messages: ['Wrong code or inactive request.'] });
        }}
        onVerified={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Send OTP' }));
    await userEvent.click((await screen.findAllByRole('textbox'))[0]);
    await userEvent.paste('000000');
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong code or inactive request.');
  });
});

describe('SelectField search (owner, 17 Dec 2026: type to find an area)', () => {
  const areas = ['Koramangala', 'JP Nagar', 'Jayanagar', 'BTM Layout', 'HSR Layout', 'Madiwala', 'Bellandur', 'Whitefield', 'Indiranagar', 'Hebbal', 'Banashankari'].map((a) => ({ value: a, label: a }));
  it('a long list gets a search box; typing pops up the matches and a click picks one', async () => {
    const user = userEvent.setup();
    const picked: string[] = [];
    renderScreen(<SelectField label="Area" value="" onChange={(v) => picked.push(v)} options={areas} />);
    const search = screen.getByRole('combobox', { name: 'Type to search…' });
    await user.type(search, 'lay');
    const list = screen.getByRole('listbox', { name: 'Matches' });
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['BTM Layout', 'HSR Layout']);
    await user.click(within(list).getByRole('option', { name: 'HSR Layout' }));
    expect(picked.at(-1)).toBe('HSR Layout');
    expect(screen.queryByRole('listbox', { name: 'Matches' })).not.toBeInTheDocument();
    await user.type(search, 'kor{Enter}');
    expect(picked.at(-1)).toBe('Koramangala');
  });
  it('with an Other option, text that matches nothing can be used as it is', async () => {
    const user = userEvent.setup();
    const others: string[] = [];
    renderScreen(<SelectField label="Trade" value="" onChange={() => undefined} options={[...areas, { value: 'other', label: 'Other' }]} otherValue="other" onOtherText={(text) => others.push(text)} />);
    await user.type(screen.getByRole('combobox', { name: 'Type to search…' }), 'Welder');
    await user.click(screen.getByRole('option', { name: 'Use “Welder” (new)' }));
    expect(others).toEqual(['Welder']);
  });
  it('a new trade added from the box shows in the box (owner, 18 Dec 2026: it looked as if it was not taken)', async () => {
    const user = userEvent.setup();
    function Trade() {
      const [value, setValue] = useState('');
      const [other, setOther] = useState('');
      return (
        <SelectField
          label="Trade"
          value={value}
          onChange={(v) => setValue(v)}
          options={[...areas, { value: 'other', label: 'Other' }]}
          otherValue="other"
          otherText={other}
          onOtherText={(text) => {
            setValue('other');
            setOther(text);
          }}
        />
      );
    }
    renderScreen(<Trade />);
    const box = screen.getByRole('combobox', { name: 'Type to search…' });
    await user.type(box, 'Wall painter');
    await user.click(screen.getByRole('option', { name: 'Use “Wall painter” (new)' }));
    expect(box).toHaveValue('Wall painter');
  });
  it('owner, 20 Dec 2026: typing another name finds the trade ("cleaner" → Housekeeping), and no "+ Add" for it', async () => {
    const user = userEvent.setup();
    const picked: string[] = [];
    const others: string[] = [];
    const trades = [
      { value: 'Cook', label: 'Cook', keywords: 'chef, commis' },
      { value: 'Housekeeping', label: 'Housekeeping', keywords: 'cleaner, office cleaner, sweeper' },
      { value: 'Driver', label: 'Driver' },
      { value: 'Waiter', label: 'Waiter' },
      { value: 'Plumber', label: 'Plumber' },
      { value: 'Painter', label: 'Painter' },
      { value: 'other', label: 'Other' },
    ];
    renderScreen(<SelectField label="Trade" value="" onChange={(v) => picked.push(v)} options={trades} otherValue="other" onOtherText={(text) => others.push(text)} />);
    await user.type(screen.getByRole('combobox', { name: 'Type to search…' }), 'cleaner');
    expect(screen.queryByRole('option', { name: /Use “cleaner”/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'Housekeeping (cleaner)' }));
    expect(picked).toEqual(['Housekeeping']);
    expect(others).toEqual([]);
  });
  it('a short list has no search box', () => {
    renderScreen(<SelectField label="Shift" value="" onChange={() => undefined} options={areas.slice(0, 3)} />);
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });
});

describe('SelectField as one box (owner, 18 Dec 2026)', () => {
  const AREAS = ['Jayanagar', 'JP Nagar', 'Banashankari', 'BTM Layout', 'Koramangala', 'HSR Layout', 'Kumaraswamy Layout'].map((a) => ({ value: a, label: a }));
  function Area({ onAdd }: { onAdd: (text: string) => void }) {
    const [value, setValue] = useState('');
    return <SelectField label="Area" value={value} onChange={(v) => setValue(v)} options={AREAS} onOtherText={onAdd} otherLabel={(text) => `+ Add area “${text}”`} />;
  }

  it('click the box: the whole list drops down; typing narrows it; a pick shows in the box', async () => {
    renderScreen(<Area onAdd={() => undefined} />);
    const box = screen.getByRole('combobox', { name: 'Type to search…' });
    await userEvent.click(box);
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(AREAS.length);
    await userEvent.type(box, 'ja');
    expect(within(screen.getByRole('listbox')).getAllByRole('option')[0]).toHaveTextContent('Jayanagar');
    await userEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Jayanagar' }));
    expect(box).toHaveValue('Jayanagar');
  });

  it('nothing found says so and offers to add what was typed', async () => {
    const added: string[] = [];
    renderScreen(<Area onAdd={(text) => added.push(text)} />);
    const box = screen.getByRole('combobox', { name: 'Type to search…' });
    await userEvent.click(box);
    await userEvent.type(box, 'JP Nagar 8th Phase');
    expect(screen.getByTestId('combo-no-match')).toHaveTextContent('Nothing found for “JP Nagar 8th Phase”');
    await userEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: '+ Add area “JP Nagar 8th Phase”' }));
    expect(added).toEqual(['JP Nagar 8th Phase']);
  });

  it('a short list (5 or fewer) stays a plain dropdown', () => {
    renderScreen(<SelectField label="Shift" value="" onChange={() => undefined} options={AREAS.slice(0, 5)} />);
    expect(screen.queryByRole('combobox', { name: 'Type to search…' })).toBeNull();
  });
});

describe('SearchSelect: a dropdown in a filter bar (owner, 28 Dec 2026)', () => {
  const trades = ['Cook', 'Driver', 'Electrician', 'Helper', 'Waiter'];
  const draw = (onChange: (v: string) => void, list = trades) =>
    renderScreen(
      <label>
        Trade
        <SearchSelect defaultValue="" onChange={(e) => onChange(e.target.value)}>
          <option value="">All trades</option>
          {list.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </SearchSelect>
      </label>,
    );

  it('narrows as you type and Enter picks; the caller gets the same change as from a plain dropdown', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    draw(onChange);
    const box = screen.getByRole('combobox', { name: 'Search Trade' });
    await user.type(box, 'coo');
    expect(screen.getAllByRole('option', { name: 'Cook' }).length).toBeGreaterThan(0);
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('Cook');
    expect(box).toHaveValue('Cook');
  });

  it('Enter on an untouched list changes nothing, Esc closes it, and four options or fewer stay plain', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { unmount } = draw(onChange);
    const box = screen.getByRole('combobox', { name: 'Search Trade' });
    await user.click(box);
    await user.keyboard('{Enter}');
    await user.click(box);
    await user.keyboard('{Escape}');
    expect(box).toHaveAttribute('aria-expanded', 'false');
    expect(onChange).not.toHaveBeenCalled();
    unmount();
    draw(onChange, ['Cook', 'Driver', 'Helper']);
    expect(screen.queryByRole('combobox', { name: 'Search Trade' })).toBeNull();
  });
});
