import { act, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CALL_CREATED_EVENT } from '../lib/api/client';
import { mockApi, renderScreen, signInAs } from '../test/utils';

describe('placing a call goes to the Call tab (7 Dec)', () => {
  it('moves a call agent from another page to the Call tab when a call is created', async () => {
    mockApi({ 'GET /telephony/browser-phone': { enabled: false } });
    signInAs('call_agent');
    renderScreen(<div data-testid="page">follow-ups</div>, { portal: 'call-agent', path: '/call-agent/follow-ups' });
    expect(await screen.findByTestId('page')).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new CustomEvent(CALL_CREATED_EVENT, { detail: { callRecordId: 'c1' } }));
    });
    // The test router has only the one route, so leaving it shows the stand-in page.
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });

  it('stays where it is when already on the Call tab', async () => {
    mockApi({ 'GET /telephony/browser-phone': { enabled: false } });
    signInAs('team_lead');
    renderScreen(<div data-testid="page">call</div>, { portal: 'team-lead', path: '/team-lead/call' });
    expect(await screen.findByTestId('page')).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new CustomEvent(CALL_CREATED_EVENT, { detail: { callRecordId: 'c1' } }));
    });
    expect(screen.getByTestId('page')).toBeInTheDocument();
    expect(screen.queryByTestId('navigated-away')).toBeNull();
  });
});
