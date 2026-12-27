import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../test/utils';
import { ManualHitButton, type ProfileHit } from './ManualHitButton';

const mine = (over: Partial<ProfileHit> = {}): ProfileHit => ({
  id: 'h1', reason: 'no_pickup', note: 'did not pick up twice', manual: true, recordedBy: 'staff-call-agent', recordedByName: 'Asha Rao', recordedByCode: 'CA-0001',
  recordedAt: new Date().toISOString(), reversedAt: null, supersededAt: null, ...over,
});
const auto = (): ProfileHit => ({ id: 'h2', reason: 'interview_no_show', note: null, manual: false, recordedBy: 'system', recordedAt: '2026-12-01T05:00:00Z', reversedAt: null, supersededAt: null });
const SW = { outcomeGate: true, inboxScreen: false, floodMode: false, automaticHits: false };

function show(role: Parameters<typeof signInAs>[0], routes: Record<string, unknown>) {
  const staff = signInAs(role);
  const api = mockApi({ 'GET /runtime-switches/mine': SW, ...routes });
  renderScreen(<ManualHitButton jobSeekerId="js1" code="JS-00012" />);
  return { api, staff };
}

describe('ManualHitButton', () => {
  it.each(['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'] as const)('shows the Add hit button for %s', async (role) => {
    show(role, { 'GET /job-seekers/js1/hits': [] });
    expect(await screen.findByTestId('manual-hit-button')).toHaveTextContent('Add hit');
  });

  it.each(['finance', 'hr', 'quality_auditor'] as const)('shows nothing for %s', async (role) => {
    show(role, { 'GET /job-seekers/js1/hits': [] });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('manual-hit')).not.toBeInTheDocument();
  });

  it('needs a reason and a note of 5 letters before it can be saved, then posts to the manual-hit route', async () => {
    const { api } = show('call_agent', { 'GET /job-seekers/js1/hits': [], 'POST /job-seekers/js1/manual-hit': { id: 'h9' } });
    await userEvent.click(await screen.findByTestId('manual-hit-button'));
    const save = await screen.findByTestId('manual-hit-save');
    expect(save).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText(/Why/), 'no_pickup');
    await userEvent.type(screen.getByLabelText(/Note/), 'abcd');
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Note/), 'e');
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() => expect(api.calls('POST /job-seekers/js1/manual-hit')).toHaveLength(1));
    expect(api.calls('POST /job-seekers/js1/manual-hit')[0].body).toEqual({ reason: 'no_pickup', note: 'abcde' });
  });

  it('says the hit rules are paused while the switch is off, and the plain rule when it is on', async () => {
    show('ceo', { 'GET /job-seekers/js1/hits': [] });
    await userEvent.click(await screen.findByTestId('manual-hit-button'));
    const text = await screen.findByTestId('manual-hit-confirm');
    expect(text).toHaveTextContent('This counts as 1 hit on JS-00012. 3 hits switch a profile off when the owner turns the rule back on.');
    expect(text).toHaveTextContent('Hit rules are paused, this hit is recorded but will not switch the profile off.');
  });

  it('with automatic hits on it does not say the rules are paused', async () => {
    signInAs('manager');
    mockApi({ 'GET /runtime-switches/mine': { ...SW, automaticHits: true }, 'GET /job-seekers/js1/hits': [] });
    renderScreen(<ManualHitButton jobSeekerId="js1" code="JS-00012" />);
    await userEvent.click(await screen.findByTestId('manual-hit-button'));
    await waitFor(() => expect(screen.getByTestId('manual-hit-confirm')).toHaveTextContent('This counts as 1 hit on JS-00012. 3 hits switch a profile off.'));
    expect(screen.getByTestId('manual-hit-confirm')).not.toHaveTextContent('paused');
  });

  it('lists hits with the manual tag, who pressed it, the reason and the note', async () => {
    show('team_lead', { 'GET /job-seekers/js1/hits': [mine(), auto()] });
    const list = await screen.findByTestId('manual-hit-list');
    const row = within(list).getByTestId('hit-h1');
    expect(row).toHaveTextContent('No pickup');
    expect(row).toHaveTextContent('manual');
    expect(row).toHaveTextContent('by Asha Rao');
    expect(row).toHaveTextContent('did not pick up twice');
    expect(within(list).getByTestId('hit-h2')).not.toHaveTextContent('manual');
  });

  it('a Team Lead can undo any hit; the reason is required', async () => {
    const { api } = show('team_lead', { 'GET /job-seekers/js1/hits': [auto()], 'POST /job-seeker-hits/h2/reverse': { id: 'h2' } });
    await userEvent.click(await screen.findByTestId('hit-undo-h2'));
    const save = await screen.findByTestId('manual-hit-undo-save');
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Why \(required\)/), 'checked with him');
    await userEvent.click(save);
    await waitFor(() => expect(api.calls('POST /job-seeker-hits/h2/reverse')).toHaveLength(1));
    expect(api.calls('POST /job-seeker-hits/h2/reverse')[0].body).toEqual({ reversalReason: 'checked with him' });
  });

  it('an agent can undo only his own manual hit from today', async () => {
    const staff = signInAs('call_agent');
    mockApi({
      'GET /runtime-switches/mine': SW,
      'GET /job-seekers/js1/hits': [
        mine({ id: 'own', recordedBy: staff.id }),
        mine({ id: 'other', recordedBy: 'someone-else' }),
        mine({ id: 'old', recordedBy: staff.id, recordedAt: '2026-12-01T05:00:00Z' }),
        { ...auto(), id: 'sys' },
      ],
    });
    renderScreen(<ManualHitButton jobSeekerId="js1" code="JS-00012" />);
    expect(await screen.findByTestId('hit-undo-own')).toBeInTheDocument();
    expect(screen.queryByTestId('hit-undo-other')).not.toBeInTheDocument();
    expect(screen.queryByTestId('hit-undo-old')).not.toBeInTheDocument();
    expect(screen.queryByTestId('hit-undo-sys')).not.toBeInTheDocument();
  });

  it('a removed hit has no Undo button', async () => {
    show('ceo', { 'GET /job-seekers/js1/hits': [mine({ reversedAt: '2026-12-26T05:00:00Z' })] });
    await screen.findByTestId('hit-h1');
    expect(screen.queryByTestId('hit-undo-h1')).not.toBeInTheDocument();
  });
});
