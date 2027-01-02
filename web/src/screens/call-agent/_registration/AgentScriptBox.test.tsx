import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { AgentScriptBox, type AgentScriptBoxProps } from './AgentScriptBox';

// Values that appear nowhere in the text itself: if a number were written into a script, it would not follow these.
const terms = {
  activationFeePaise: 61100, placementFeePercent: 17, gstPercent: 9, jobSeekerGuaranteeDays: 41, replacementWindowDays: 73, maxFreeReplacements: 3,
  noBypassMonths: 19, noBypassPenaltyPercent: 50, firstHireFeePaise: 77700, firstHireRefundDays: 21, firstHireRefundTurnDowns: 4,
};
const show = (props: AgentScriptBoxProps, scriptTerms: Record<string, unknown> | undefined = terms) => {
  mockApi({ 'GET /screens/call-registration/options': { city: 'Bengaluru', areas: [], scriptTerms } });
  signInAs('call_agent');
  renderScreen(<AgentScriptBox {...props} />, { portal: 'call-agent', path: '/x' });
  return screen.findByTestId('agent-script-box');
};

describe('AgentScriptBox', () => {
  it('job seeker: his ID, the three steps, and every number from Settings', async () => {
    const box = await show({ kind: 'job_seeker', code: 'JS-01042' });
    await within(box).findByText('Your details are saved with Laboura. Your ID is JS-01042.');
    expect(within(box).getByText(/Step 1 — Permissions/)).toBeInTheDocument();
    expect(within(box).getByText(/Step 3 — ID check: scan the QR on your Aadhaar/)).toBeInTheDocument();
    expect(box).toHaveTextContent('You pay ₹611 only when we have found a suitable job for you. Then our promise starts: a suitable job offer within 41 days, or your ₹611 back.');
    expect(box).not.toHaveTextContent('₹499');
  });

  it('business, ₹499 first hire: fee, refund days, turn-downs, percent and GST from Settings; proofs and vacancies only when the link has them', async () => {
    const box = await show({ kind: 'business', code: 'BZ-00318', name: 'Annapoorna Mess', plan: 'starter', proofs: true, vacancies: true });
    await within(box).findByText('Annapoorna Mess is saved with Laboura. Your business ID is BZ-00318.');
    expect(box).toHaveTextContent('within 19 months, you pay 25.5% of their first month');
    expect(box).toHaveTextContent('Your first hire is ₹777, paid after you sign.');
    expect(box).toHaveTextContent('If no one is selected within 21 days you get the ₹777 back, unless you turn down 4 suitable people. Every later hire is 17% of the first month\'s salary plus 9% GST.');
    expect(within(box).getByText('Add your ID, one business proof and one address proof.')).toBeInTheDocument();
    expect(within(box).getByText('Confirm the vacancies we noted.')).toBeInTheDocument();
    expect(box).not.toHaveTextContent('₹499');
  });

  it('business, 15% with the guarantee', async () => {
    const box = await show({ kind: 'business', code: 'BZ-1', name: 'A', plan: 'guarantee' });
    await within(box).findByText(/You pay ₹777 after signing, and when you select a person, the rest of 17% of their first month's salary plus 9% GST\. If they leave within 73 days, we replace them free, up to 3 times\./);
    expect(within(box).queryByText('Add your ID, one business proof and one address proof.')).toBeNull();
    expect(within(box).queryByText('Confirm the vacancies we noted.')).toBeNull();
  });

  it('business, 15% at selection: nothing to pay now', async () => {
    const box = await show({ kind: 'business', plan: 'full_at_selection', beforeSave: true });
    await within(box).findByText(/Nothing to pay now\. When you select a person, you pay 17% of their first month's salary plus 9% GST\. If they leave within 73 days/);
    // Before it is saved: no "is saved" line.
    expect(within(box).queryByText(/is saved with Laboura/)).toBeNull();
  });

  it('a Manager has no rupee figures: the fee is named in words; no GST words with GST off', async () => {
    const { activationFeePaise: _a, firstHireFeePaise: _f, ...noMoney } = terms;
    const box = await show({ kind: 'business', plan: 'starter', code: 'BZ-1', name: 'A' }, { ...noMoney, gstPercent: 0 });
    await within(box).findByText(/Your first hire is the first-hire fee, paid after you sign\./);
    expect(box).toHaveTextContent('you get the first-hire fee back');
    expect(box).not.toHaveTextContent('₹');
    expect(box).not.toHaveTextContent('GST');
  });

  it('every line has Kannada, so the "English | ಕನ್ನಡ" switch is there; it defaults to English and changes the words on screen only', async () => {
    const user = userEvent.setup();
    const box = await show({ kind: 'business', code: 'BZ-00318', name: 'Annapoorna Mess', plan: 'full_at_selection' });
    await within(box).findByText(/Nothing to pay now/);
    const toggle = within(box).getByRole('group', { name: 'Language of this box' });
    expect(within(toggle).getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(toggle).getByRole('button', { name: 'ಕನ್ನಡ' }));
    expect(box).toHaveTextContent('Annapoorna Mess Laboura ನಲ್ಲಿ ಸೇವ್ ಆಗಿದೆ. ನಿಮ್ಮ ಬಿಸಿನೆಸ್ ಐಡಿ BZ-00318.');
    // Numbers are the same ones from Settings, in the Kannada text.
    expect(box).toHaveTextContent('17% ಜೊತೆಗೆ 9% GST');
    expect(box).toHaveTextContent('73 ದಿನಗಳ ಒಳಗೆ');
    expect(box).not.toHaveTextContent('Nothing to pay now');
    await user.click(within(toggle).getByRole('button', { name: 'English' }));
    expect(box).toHaveTextContent('Nothing to pay now');
  });

  it('28 Dec 2026: with the selfie and ID switch off, the script has no Step 2 and Step 3', async () => {
    const box = await show({ kind: 'job_seeker', code: 'JS-1' }, { ...terms, registrationSelfieId: false });
    await within(box).findByText(/Step 1 — Permissions/);
    expect(box).not.toHaveTextContent('Step 2');
    expect(box).not.toHaveTextContent('Step 3');
  });

  it('28 Dec 2026: with NUMBER_CHECK off, the business script does not speak of a code', async () => {
    mockApi({
      'GET /screens/call-registration/options': { city: 'Bengaluru', areas: [], scriptTerms: terms },
      'GET /health': { status: 'ok', noCodeProof: true, numberCheck: false },
    });
    signInAs('call_agent');
    renderScreen(<AgentScriptBox kind="business" />, { portal: 'call-agent', path: '/x' });
    const box = await screen.findByTestId('agent-script-box');
    await within(box).findByText(/Read the agreement/);
    await waitFor(() => expect(box).not.toHaveTextContent('code sent to your phone'));
  });
});
