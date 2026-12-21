import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { kiran, renderWithApp } from '@/test/render';
import CaptureSeekerScreen, { clearSeekerDraft } from '.';
import { createBody, EMPTY_FORM, MAX_PREFERRED_AREAS, profileBody } from './payload';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
beforeEach(() => {
  jest.clearAllMocks();
  clearSeekerDraft();
});

/** Owner, 21 Dec 2026: the home area has the Google search of the business form; up to 3 preferred work areas. */
const areas = [
  { name: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.9166, longitude: 77.6101 },
  { name: 'Banashankari', pincode: '560070', latitude: 12.9255, longitude: 77.5468 },
  { name: 'Jayanagar', pincode: '560041', latitude: 12.925, longitude: 77.5938 },
  { name: 'JP Nagar', pincode: '560078', latitude: 12.9063, longitude: 77.5857 },
  { name: 'Koramangala', pincode: '560034', latitude: 12.9352, longitude: 77.6245 },
];

function routes(health: unknown, place: { name: string; pincode: string; latitude: number; longitude: number } | 'fail' = { name: 'Banashankari', pincode: '560070', latitude: 12.9255, longitude: 77.5468 }, asked: Record<string, unknown>[] = []) {
  return (url: string, init: RequestInit) => {
    if (url.endsWith('/health')) return { status: 200, body: health };
    if (url.endsWith('/screens/call-registration/options')) return { status: 200, body: { city: 'Bengaluru', areas, areaAutoFillMaxMeters: 1000 } };
    if (url.endsWith('/trades')) return { status: 200, body: [] };
    if (url.endsWith('/maps-link/places/autocomplete')) {
      asked.push(JSON.parse(String(init.body)));
      if (place === 'fail') return { status: 500, body: { statusCode: 500, message: 'x' } };
      return { status: 200, body: { enabled: true, suggestions: [{ placeId: 'ChIJabcdefghij12345', name: place.name, secondary: 'Bengaluru' }] } };
    }
    if (url.endsWith('/maps-link/places/details') && place !== 'fail') {
      return { status: 200, body: { placeId: 'ChIJabcdefghij12345', formattedAddress: 'x', latitude: place.latitude, longitude: place.longitude, address: { shopNumber: null, street: null, area: null, city: null, state: null, pincode: place.pincode, displayName: 'x' }, mapsLink: 'https://www.google.com/maps/search/?api=1&query=1,1' } };
    }
    return undefined;
  };
}

describe('FA10 where he lives and will work', () => {
  it('without the /health flag neither Google box is shown', async () => {
    await renderWithApp(<CaptureSeekerScreen />, { signedInAs: kiran, route: routes({ status: 'ok' }) });
    await screen.findByTestId('area');
    expect(screen.queryByTestId('fa10-google-home')).toBeNull();
    expect(screen.queryByTestId('fa10-google-preferred')).toBeNull();
  });

  it('a pick for the home area fills the nearest known area, the PIN code and the pin, asking Google for areas', async () => {
    const asked: Record<string, unknown>[] = [];
    await renderWithApp(<CaptureSeekerScreen />, { signedInAs: kiran, route: routes({ status: 'ok', googlePlaces: true }, { name: 'Jayanagar 4th Block', pincode: '560011', latitude: 12.9251, longitude: 77.5937 }, asked) });
    await fireEvent.changeText(await screen.findByTestId('fa10-google-home-input'), 'jayanagar');
    await fireEvent.press(await screen.findByTestId('fa10-google-home-option-ChIJabcdefghij12345'));
    await waitFor(() => expect(screen.getByTestId('fa10-google-home-note')).toHaveTextContent('Filled from Google — check and correct'));
    expect(screen.getByTestId('pincode').props.value).toBe('560011');
    await waitFor(() => expect(screen.getByTestId('area')).toHaveTextContent(/Jayanagar/));
    expect(asked[0]).toMatchObject({ text: 'jayanagar', kind: 'area' });
  });

  it('a place with no area of ours near it still fills the PIN code and asks him to pick the area', async () => {
    await renderWithApp(<CaptureSeekerScreen />, { signedInAs: kiran, route: routes({ status: 'ok', googlePlaces: true }, { name: 'Hosur Road', pincode: '560100', latitude: 12.85, longitude: 77.66 }) });
    await fireEvent.changeText(await screen.findByTestId('fa10-google-home-input'), 'hosur');
    await fireEvent.press(await screen.findByTestId('fa10-google-home-option-ChIJabcdefghij12345'));
    await screen.findByTestId('home-google-nomatch');
    expect(screen.getByTestId('pincode').props.value).toBe('560100');
  });

  it('a failed Google search only shows a note; the area list still works', async () => {
    await renderWithApp(<CaptureSeekerScreen />, { signedInAs: kiran, route: routes({ status: 'ok', googlePlaces: true }, 'fail') });
    await fireEvent.changeText(await screen.findByTestId('fa10-google-home-input'), 'jayanagar');
    await waitFor(() => expect(screen.getByTestId('fa10-google-home-note')).toHaveTextContent('Google search is not answering. Type the details below.'));
    expect(screen.getByTestId('area')).toBeTruthy();
  });

  it('a Google pick adds a preferred work area by its list name; it stops at 3', async () => {
    await renderWithApp(<CaptureSeekerScreen />, { signedInAs: kiran, route: routes({ status: 'ok', googlePlaces: true }) });
    await fireEvent.changeText(await screen.findByTestId('fa10-google-preferred-input'), 'banash');
    await fireEvent.press(await screen.findByTestId('fa10-google-preferred-option-ChIJabcdefghij12345'));
    await waitFor(() => expect(screen.getByTestId('preferred-google-note')).toHaveTextContent('Added to the preferred work areas'));
    expect(screen.getByLabelText('Banashankari ×')).toBeTruthy();
  });

  it('the form sends at most 3 preferred areas, and nothing when there are none', () => {
    expect(MAX_PREFERRED_AREAS).toBe(3);
    expect(profileBody({ ...EMPTY_FORM, preferredAreas: ['A', 'B', 'C', 'D'] })).toMatchObject({ preferredLocalities: ['A', 'B', 'C'] });
    expect(profileBody({ ...EMPTY_FORM, preferredAreas: [] })?.preferredLocalities).toBeUndefined();
    expect(createBody).toBeDefined();
  });
});
