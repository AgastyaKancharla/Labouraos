import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../test/utils';
import { useRuntimeSwitches } from './useRuntimeSwitches';

function Probe() {
  const s = useRuntimeSwitches();
  return <div data-testid="p">{`${s.outcomeGate}|${s.inboxScreen}|${s.floodMode}`}</div>;
}

describe('useRuntimeSwitches', () => {
  it('reads today\'s behaviour until the server answers, then what the server says', async () => {
    signInAs('call_agent');
    mockApi({ 'GET /runtime-switches/mine': { outcomeGate: false, inboxScreen: true, floodMode: true } });
    renderScreen(<Probe />);
    expect(screen.getByTestId('p')).toHaveTextContent('true|false|false');
    expect(await screen.findByText('false|true|true')).toBeInTheDocument();
  });
});
