import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { kiran, renderWithApp } from '@/test/render';
import MyReviewsScreen from '.';
import MyReviewScreen from '../FA27b-MyReview';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
const { router, searchParams } = require('@/test/expo-router-mock');

const row = (over: Record<string, unknown> = {}) => ({ id: 'a1', callCode: 'CR-41', callAt: '2026-12-08T05:30:00.000Z', with: 'Suresh', score: 88, criticalFail: false, band: 'good', auditLabel: 'Team Lead audit', by: { name: 'Ravi Shankar', role: 'team_lead' }, status: 'new', needsAcknowledge: false, ...over });
const list = (audits = [row()]) => ({
  summary: { lastWeek: { text: 'Last week: 2 reviews, average 80 (pass 80). 0 fails.', count: 2 }, lastMonth: { text: 'Last month: 0 reviews', count: 0 }, newCount: 1 },
  total: audits.length,
  audits,
});
const detail = (over: Record<string, unknown> = {}, call: Record<string, unknown> = {}) => ({
  audit: { id: 'a1', callId: 'c1', score: 0, band: 'fail', criticalFail: true, criticalFails: [{ key: 'X1', label: 'No call notice', note: 'He did not say it' }], whatWentWell: 'Polite voice', whatToDoDifferently: 'Say the notice first', by: { name: 'Ravi Shankar', role: 'team_lead' }, auditLabel: 'Team Lead audit', needsAcknowledge: true, acknowledgedAt: null, sharedAt: '2026-12-08T07:00:00.000Z', ...over },
  call: { code: 'CR-41', at: '2026-12-08T05:30:00.000Z', with: 'Suresh', hasRecording: true, canPlay: true, ...call },
});

describe('FA27 My call reviews (read only)', () => {
  it('lists his own reviewed calls with the Monday sentence, marks new ones, and opens one', async () => {
    await renderWithApp(<MyReviewsScreen />, {
      signedInAs: kiran,
      route: (url) => (url.endsWith('/me/quality') ? { status: 200, body: list([row(), row({ id: 'a2', score: 0, criticalFail: true, status: 'read' })]) } : undefined),
    });
    await waitFor(() => screen.getByTestId('fa27-list'));
    expect(screen.getByTestId('fa27-summary')).toHaveTextContent(/Last week: 2 reviews, average 80/);
    expect(screen.getByTestId('fa27-summary')).not.toHaveTextContent(/Last month/);
    expect(screen.getByTestId('fa27-row-a1')).toHaveTextContent(/88 \/ 100.*Team Lead audit.*Ravi Shankar.*New/);
    expect(screen.getByTestId('fa27-row-a2')).toHaveTextContent(/FAIL/);
    fireEvent.press(screen.getByTestId('fa27-row-a1'));
    expect(router.push).toHaveBeenCalledWith('/me/reviews/a1');
  });

  it('says so when nothing was reviewed yet', async () => {
    await renderWithApp(<MyReviewsScreen />, { signedInAs: kiran, route: (url) => (url.endsWith('/me/quality') ? { status: 200, body: list([]) } : undefined) });
    await waitFor(() => screen.getByText('No call of yours has been reviewed yet.'));
  });
});

describe('FA27b One review of my call', () => {
  beforeEach(() => {
    searchParams.current = { id: 'a1' };
  });

  it('shows the score, the comments and the failed items, and "I have read this" after a critical fail', async () => {
    let acked = 0;
    await renderWithApp(<MyReviewScreen />, {
      signedInAs: kiran,
      route: (url, init) => {
        if (url.endsWith('/me/quality/a1/acknowledge') && init?.method === 'POST') {
          acked += 1;
          return { status: 200, body: { acknowledgedAt: '2026-12-09T06:00:00.000Z' } };
        }
        if (url.endsWith('/me/quality/a1')) return { status: 200, body: detail() };
        return undefined;
      },
    });
    await waitFor(() => screen.getByTestId('fa27b-score'));
    expect(screen.getByTestId('fa27b-score')).toHaveTextContent(/FAIL.*Ravi Shankar/);
    expect(screen.getByTestId('fa27b-failed')).toHaveTextContent(/No call notice: He did not say it/);
    expect(screen.getByTestId('fa27b-well')).toHaveTextContent(/Polite voice/);
    expect(screen.getByTestId('fa27b-different')).toHaveTextContent(/Say the notice first/);
    fireEvent.press(screen.getByTestId('fa27b-ack'));
    await waitFor(() => expect(acked).toBe(1));
    await waitFor(() => screen.getByText('Thank you, noted.'));
  });

  it('shows the player button only when the server says he may play it', async () => {
    await renderWithApp(<MyReviewScreen />, { signedInAs: kiran, route: (url) => (url.endsWith('/me/quality/a1') ? { status: 200, body: detail({ needsAcknowledge: false, criticalFail: false, score: 90, criticalFails: [] }, { canPlay: false, hasRecording: false }) } : undefined) });
    await waitFor(() => screen.getByTestId('fa27b-score'));
    expect(screen.queryByTestId('fa27b-listen')).toBeNull();
    expect(screen.getByText('There is no recording of this call.')).toBeTruthy();
    expect(screen.queryByTestId('fa27b-ack')).toBeNull();
  });
});
