import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { searchParams } from '@/test/expo-router-mock';
import { kiran, renderWithApp } from '@/test/render';
import { clearAllFormDrafts } from '@/lib/formDraft';
import { businessBody, type FormState } from './form';
import RegisterBusinessScreen from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** 20 Dec 2026 (owner): the third fee plan on the business form, and "Find the business on Google" (approved). */
const areas = [{ name: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.9166, longitude: 77.6101 }];

beforeEach(() => {
  jest.clearAllMocks();
  clearAllFormDrafts();
  searchParams.current = {};
});

function routes(health: unknown, extra: (url: string, init: RequestInit) => unknown = () => undefined) {
  return (url: string, init: RequestInit) => {
    if (url.endsWith('/health')) return { status: 200, body: health };
    if (url.endsWith('/screens/call-registration/options')) return { status: 200, body: { city: 'Bengaluru', areas } };
    if (url.endsWith('/trades')) return { status: 200, body: [] };
    return extra(url, init) as undefined;
  };
}

describe('FA07 third fee plan', () => {
  it('is sent as full_at_selection', () => {
    const body = businessBody({ ...({} as FormState), staff: [], branches: [], mobile: { number: '9', requestId: 'r', code: '', verifiedAt: 'x', sentAt: null }, boardName: 'Rose Petals', legalName: '', legalSameAsShop: true, businessType: 'restaurant', shopNumber: '', street: '', landmark: '', area: '', pincode: '', familyName: '', contactName: '', contactRole: '', whatsappSame: true, whatsapp: '', billingEmail: '', heardFrom: 'field_visit', employees: '1-5', running: '', hiring: '', opensAt: '', closesAt: '', pin: null, gstin: '', fssai: '', licenceKind: 'licenceNumber', licenceNumber: '', pan: '', noDocuments: true, firstHirePlan: 'full_at_selection' }, null);
    expect(body).toMatchObject({ firstHirePlan: 'full_at_selection' });
  });

  it('shows the button, and it is chosen when pressed', async () => {
    await renderWithApp(<RegisterBusinessScreen />, { signedInAs: kiran, route: routes({ status: 'ok' }) });
    await fireEvent.press(screen.getByTestId('fa07-type'));
    await fireEvent.press(screen.getByTestId('fa07-type-restaurant'));
    const full = await screen.findByTestId('fa07-plan-full');
    expect(screen.getByText('15% at selection (nothing now)')).toBeTruthy();
    await fireEvent.press(full);
    await waitFor(() => expect(screen.getByTestId('fa07-plan-starter').props.accessibilityState?.selected ?? false).toBe(false));
    expect(screen.getByTestId('fa07-plan-full')).toBeTruthy();
  });

  it('is hidden while the server says it is off', async () => {
    await renderWithApp(<RegisterBusinessScreen />, { signedInAs: kiran, route: routes({ status: 'ok', feePlanAtSelection: false }) });
    await fireEvent.press(screen.getByTestId('fa07-type'));
    await fireEvent.press(screen.getByTestId('fa07-type-restaurant'));
    await screen.findByTestId('fa07-plan-guarantee');
    await waitFor(() => expect(screen.queryByTestId('fa07-plan-full')).toBeNull());
  });
});

describe('FA07 Find the business on Google', () => {
  it('is not shown without the /health flag', async () => {
    await renderWithApp(<RegisterBusinessScreen />, { signedInAs: kiran, route: routes({ status: 'ok' }) });
    await screen.findByTestId('fa07-board-name');
    expect(screen.queryByTestId('fa07-google')).toBeNull();
  });

  it('a pick fills the name, address, area, PIN code and pin with one session token; a failure only shows a note', async () => {
    const asked: { path: string; body: Record<string, unknown> }[] = [];
    await renderWithApp(<RegisterBusinessScreen />, {
      signedInAs: kiran,
      route: routes({ status: 'ok', googlePlaces: true }, (url, init) => {
        if (url.endsWith('/maps-link/places/autocomplete')) {
          asked.push({ path: 'autocomplete', body: JSON.parse(String(init.body)) });
          return { status: 200, body: { enabled: true, suggestions: [{ placeId: 'ChIJabcdefghij12345', name: 'Sri Sai Bakery', secondary: 'BTM Layout, Bengaluru' }] } };
        }
        if (url.endsWith('/maps-link/places/details')) {
          asked.push({ path: 'details', body: JSON.parse(String(init.body)) });
          return { status: 200, body: { placeId: 'ChIJabcdefghij12345', formattedAddress: 'x', latitude: 12.917, longitude: 77.6105, address: { shopNumber: '7', street: '16th Main Road', area: 'BTM Layout 2nd Stage', city: 'Bengaluru', state: 'Karnataka', pincode: '560076', displayName: 'x' }, mapsLink: 'https://www.google.com/maps/search/?api=1&query=12.917,77.6105&query_place_id=ChIJabcdefghij12345' } };
        }
        return undefined;
      }),
    });
    await fireEvent.changeText(await screen.findByTestId('fa07-google-input'), 'sri sai');
    await fireEvent.press(await screen.findByTestId('fa07-google-option-ChIJabcdefghij12345'));
    await waitFor(() => expect(screen.getByTestId('fa07-google-note')).toHaveTextContent('Filled from Google — check and correct'));
    expect(screen.getByTestId('fa07-board-name').props.value).toBe('Sri Sai Bakery');
    expect(screen.getByLabelText('Shop / building number *').props.value).toBe('7');
    expect(screen.getByLabelText('Street *').props.value).toBe('16th Main Road');
    expect(screen.getByTestId('fa07-pincode').props.value).toBe('560076');
    expect(screen.getByTestId('fa07-pin-place-coords')).toHaveTextContent('12.91700, 77.61050');
    await waitFor(() => expect(screen.getByTestId('fa07-area')).toHaveTextContent(/BTM Layout 2nd Stage/));
    expect(asked.map((a) => a.path)).toEqual(['autocomplete', 'details']);
    expect(asked[1].body).toEqual({ placeId: 'ChIJabcdefghij12345', sessionToken: asked[0].body.sessionToken });
  });

  it('nothing found or an error never blocks: a note, and typing still works', async () => {
    await renderWithApp(<RegisterBusinessScreen />, {
      signedInAs: kiran,
      route: routes({ status: 'ok', googlePlaces: true }, (url) => (url.endsWith('/maps-link/places/autocomplete') ? { status: 500, body: { statusCode: 500, message: 'x' } } : undefined)),
    });
    await fireEvent.changeText(await screen.findByTestId('fa07-google-input'), 'annapoorna');
    await waitFor(() => expect(screen.getByTestId('fa07-google-note')).toHaveTextContent('Google search is not answering. Type the details below.'));
    await fireEvent.changeText(screen.getByTestId('fa07-board-name'), 'Annapoorna Mess');
    expect(screen.getByTestId('fa07-board-name').props.value).toBe('Annapoorna Mess');
  });
});
