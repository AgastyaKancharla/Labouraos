import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../test/utils';

const bell = (testSite: { level: string; text: string } | null) => ({ 'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [], testSite } });

describe('TEST SITE strip (B17, 5 Dec)', () => {
  it('shows on every staff portal while the server is the test site', async () => {
    for (const [role, portal] of [['team_lead', 'team-lead'], ['manager', 'manager'], ['ceo', 'ceo'], ['finance', 'finance'], ['call_agent', 'call-agent']] as const) {
      mockApi(bell({ level: 'safety_list', text: 'TEST SITE — real WhatsApp messages go only to the 2 numbers on the safety list.' }));
      signInAs(role);
      const view = renderScreen(<p>screen</p>, { portal, path: `/${portal}` });
      expect(await screen.findByTestId('test-site-strip')).toHaveTextContent('TEST SITE — real WhatsApp messages go only to the 2 numbers on the safety list.');
      view.unmount();
    }
  });

  it('never shows on the live system', async () => {
    mockApi(bell(null));
    signInAs('team_lead');
    renderScreen(<p>screen</p>, { portal: 'team-lead', path: '/team-lead' });
    expect(await screen.findByText('screen')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('test-site-strip')).not.toBeInTheDocument();
  });
});
