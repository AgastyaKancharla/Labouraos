import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { PlaceFields } from './kit';

type Place = { area: string; pincode: string; latitude: number | null; longitude: number | null };

function Form() {
  const [place, setPlace] = useState<Place>({ area: '', pincode: '', latitude: null, longitude: null });
  return (
    <>
      <PlaceFields value={place} onChange={setPlace} />
      <output data-testid="pin">{place.latitude === null ? 'none' : `${place.latitude},${place.longitude}`}</output>
    </>
  );
}

describe('the pin from the PIN code (owner, 18 Dec 2026: "set pin is not working")', () => {
  it('a full PIN code places the pin; a corrected PIN code moves it; one matching no area clears it', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /screens/call-registration/options': {
        city: 'Bengaluru',
        areas: [
          { name: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.9166, longitude: 77.6101 },
          { name: 'JP Nagar', pincode: '560078', latitude: 12.9063, longitude: 77.5857 },
        ],
      },
    });
    signInAs('call_agent');
    renderScreen(<Form />, { portal: 'call-agent', path: '/call-agent/register/job-seeker' });
    const pin = await screen.findByLabelText(/PIN code|Pincode/i);
    await waitFor(() => expect(screen.getByRole('option', { name: 'JP Nagar', hidden: true })).toBeInTheDocument());
    await user.type(pin, '560078');
    expect(screen.getByTestId('pin')).toHaveTextContent('12.9063,77.5857');
    await user.clear(pin);
    await user.type(pin, '560076');
    expect(screen.getByTestId('pin')).toHaveTextContent('12.9166,77.6101');
    await user.clear(pin);
    await user.type(pin, '560099');
    expect(screen.getByTestId('pin')).toHaveTextContent('none');
  });
});

describe('no map pin, whole Karnataka (owner, 19 Dec 2026)', () => {
  it('has no Set pin button and shows the district of a Mysuru PIN code', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /screens/call-registration/options': { city: 'Bengaluru', areas: [] },
      'GET /screens/call-registration/pincode/570001': { pincode: '570001', latitude: 12.31417, longitude: 76.65656, district: 'Mysuru', state: 'Karnataka' },
    });
    signInAs('call_agent');
    renderScreen(<Form />, { portal: 'call-agent', path: '/call-agent/register/job-seeker' });
    const pin = await screen.findByLabelText(/PIN code|Pincode/i);
    expect(screen.queryByRole('button', { name: /set pin/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/map pin/i)).not.toBeInTheDocument();
    await user.type(pin, '570001');
    expect(await screen.findByText('Mysuru')).toBeInTheDocument();
  });
});
