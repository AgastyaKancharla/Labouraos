import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { WhatsAppOverview } from './WhatsAppOverview';

describe('Team Lead WhatsApp widget (rev 202)', () => {
  it('shows what waits, for how long and with whom, and hands one to a teammate', async () => {
    const api = mockApi({
      'GET /whatsapp/overview': {
        open: 4, waiting: 2, waitingOver15: 1, unassigned: 1, closedLast24h: 6, referralLeadsOpen: 3, referralLeadsUnassigned: 1, onShift: 2,
        agents: [
          { id: 'a1', code: 'CA-00002', name: 'Kavya', onShift: true, open: 2, waiting: 1 },
          { id: 'a2', code: 'CA-00003', name: 'Arun', onShift: false, open: 0, waiting: 0 },
        ],
        waitingList: [
          { id: 'w1', name: 'Ravi Kumar (JS-00012)', waitingWorkMinutes: 22, waitingSince: '2026-11-11T05:00:00Z', assignedTo: { id: 'a1', code: 'CA-00002', name: 'Kavya' } },
          { id: 'w2', name: 'New contact ···9911', waitingWorkMinutes: 4, waitingSince: '2026-11-11T05:30:00Z', assignedTo: null },
        ],
      },
      'POST /whatsapp/conversations/w2/assign': { assigned: true },
    });
    signInAs('team_lead');
    renderScreen(<WhatsAppOverview />, { portal: 'team-lead', path: '/team-lead' });
    expect(await screen.findByText('2 waiting for a reply')).toBeInTheDocument();
    expect(screen.getByText('1 over 15 min')).toBeInTheDocument();
    expect(screen.getByText('22 min')).toBeInTheDocument();
    expect(screen.getByText('Not assigned')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Hand New contact ···9911 to'), 'a2');
    await userEvent.click(screen.getAllByRole('button', { name: 'Assign' })[1]!);
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w2/assign')[0]!.body).toEqual({ staffId: 'a2' }));
  });

  it('lists every team call agent; the one who has the chat is shown but cannot be picked (B6, 5 Dec)', async () => {
    mockApi({
      'GET /whatsapp/overview': {
        open: 1, waiting: 1, waitingOver15: 1, unassigned: 0, closedLast24h: 0, referralLeadsOpen: 0, referralLeadsUnassigned: 0, onShift: 0,
        agents: [{ id: 'a1', code: 'CA-00001', name: 'can test', onShift: false, open: 1, waiting: 1 }],
        waitingList: [
          { id: 'w1', name: 'Ravi Kumar (JS-00012)', waitingWorkMinutes: 22, waitingSince: '2026-11-11T05:00:00Z', assignedTo: { id: 'a1', code: 'CA-00001', name: 'can test' } },
        ],
      },
    });
    signInAs('team_lead');
    renderScreen(<WhatsAppOverview />, { portal: 'team-lead', path: '/team-lead' });
    const picker = await screen.findByLabelText('Hand Ravi Kumar (JS-00012) to');
    const option = screen.getByRole('option', { name: 'can test (has it now) · 1 open' }) as HTMLOptionElement;
    expect(picker).toContainElement(option);
    expect(option.disabled).toBe(true);
  });

  it('marks what waited 2 working hours with its owner and hands a chat or a partner lead to someone else (#325)', async () => {
    const api = mockApi({
      'GET /whatsapp/overview': {
        open: 2, waiting: 1, waitingOver15: 1, unassigned: 0, closedLast24h: 0, referralLeadsOpen: 1, referralLeadsUnassigned: 0, onShift: 1, waitingTooLong: 2,
        agents: [
          {
            id: 'a1', code: 'CA-00002', name: 'Kavya', onShift: false, open: 1, waiting: 1,
            waitingItems: [
              { kind: 'conversation', id: 'c1', name: 'Ravi Kumar (JS-00012)', waitingSince: '2026-11-11T05:00:00Z', waitingTooLongAt: '2026-11-11T09:00:00Z' },
              { kind: 'referral_lead', id: 'l1', name: 'Meena', waitingSince: '2026-11-11T06:00:00Z', waitingTooLongAt: '2026-11-11T09:30:00Z' },
              { kind: 'conversation', id: 'c2', name: 'Fresh chat', waitingSince: '2026-11-11T10:00:00Z', waitingTooLongAt: null },
            ],
          },
          { id: 'a2', code: 'CA-00003', name: 'Arun', onShift: true, open: 0, waiting: 0, waitingItems: [] },
        ],
        waitingList: [],
      },
      'POST /whatsapp/conversations/c1/assign': { assigned: true },
      'POST /referral-leads/l1/assign': { assigned: true },
    });
    signInAs('team_lead');
    renderScreen(<WhatsAppOverview />, { portal: 'team-lead', path: '/team-lead' });
    expect(await screen.findByText('2 waiting too long (2 hours)')).toBeInTheDocument();
    const box = screen.getByTestId('waiting-too-long');
    expect(box).toHaveTextContent('Ravi Kumar (JS-00012)');
    expect(box).toHaveTextContent('Meena');
    expect(box).toHaveTextContent('(partner lead)');
    expect(box).toHaveTextContent('CA-00002 Kavya (off shift)');
    expect(box).not.toHaveTextContent('Fresh chat'); // not past 2 hours: not listed here
    await userEvent.selectOptions(screen.getByLabelText('Hand Ravi Kumar (JS-00012) to'), 'a2');
    await userEvent.click(screen.getAllByRole('button', { name: 'Assign' })[0]!);
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/c1/assign')[0]!.body).toEqual({ staffId: 'a2' }));
    await userEvent.selectOptions(screen.getByLabelText('Hand Meena to'), 'a2');
    await userEvent.click(screen.getAllByRole('button', { name: 'Assign' })[1]!);
    await waitFor(() => expect(api.calls('POST /referral-leads/l1/assign')[0]!.body).toEqual({ staffId: 'a2' }));
  });
  it('inbox v2 (18 Dec 2026): shows chats from ads today and each agent\'s first reply time when the server sends them', async () => {
    mockApi({
      'GET /whatsapp/overview': {
        open: 1, waiting: 0, waitingOver15: 0, unassigned: 0, closedLast24h: 0, referralLeadsOpen: 0, referralLeadsUnassigned: 0, onShift: 1, adsToday: 37,
        agents: [
          { id: 'a1', code: 'CA-00002', name: 'Kavya', onShift: true, open: 1, waiting: 0, firstReplyMinutesToday: 4 },
          { id: 'a2', code: 'CA-00003', name: 'Arun', onShift: true, open: 0, waiting: 0, firstReplyMinutesToday: null },
        ],
        waitingList: [],
      },
    });
    signInAs('team_lead');
    renderScreen(<WhatsAppOverview />, { portal: 'team-lead', path: '/team-lead' });
    expect(await screen.findByText('37 from ads today')).toBeInTheDocument();
    const table = screen.getByTestId('first-reply-today');
    expect(table).toHaveTextContent('Kavya');
    expect(table).toHaveTextContent('4 min');
    expect(table).not.toHaveTextContent('Arun');
  });
});
