import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../test/utils';

const bell = (testSite: boolean) => ({ 'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [], testSite } });

describe('TEST SITE strip (B17, 5 Dec)', () => {
  it('shows on every staff portal while the server is the test site', async () => {
    for (const [role, portal] of [['team_lead', 'team-lead'], ['manager', 'manager'], ['ceo', 'ceo'], ['finance', 'finance'], ['call_agent', 'call-agent']] as const) {
      mockApi(bell(true));
      signInAs(role);
      const view = renderScreen(<p>screen</p>, { portal, path: `/${portal}` });
      expect(await screen.findByTestId('test-site-strip')).toHaveTextContent('TEST SITE');
      view.unmount();
    }
  });

  it('never shows on the live system', async () => {
    mockApi(bell(false));
    signInAs('team_lead');
    renderScreen(<p>screen</p>, { portal: 'team-lead', path: '/team-lead' });
    expect(await screen.findByText('screen')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('test-site-strip')).not.toBeInTheDocument();
  });
});
