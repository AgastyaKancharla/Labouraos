import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import RegisterBusiness from './index';
import { EMPTY_BUSINESS, EMPTY_STAFF_ROW, type BusinessForm } from './payload';

const routes = (overrides: Record<string, unknown> = {}) => ({
  'GET /health': { status: 'ok', noCodeProof: true, numberCheck: false, googlePlaces: true },
  'GET /trades': [],
  'GET /screens/call-registration/options': { city: 'Bengaluru', areas: [{ name: 'Jayanagar', pincode: '560011', latitude: 12.925, longitude: 77.5938 }] },
  ...overrides,
});

const filled: BusinessForm = {
  ...EMPTY_BUSINESS,
  contactName: 'Mahesh',
  contactRole: 'owner',
  mobile: '9000023456',
  heardFrom: 'field_visit',
  boardName: 'Sri Ganesh Darshini',
  businessType: 'restaurant_hotel',
  employees: '6-20',
  shopNumber: '42',
  street: '9th Main Road',
  landmark: 'Near Cool Joint',
  place: { area: 'Jayanagar', pincode: '560011', latitude: null, longitude: null },
};

function open(form?: BusinessForm) {
  signInAs('call_agent');
  if (form) {
    sessionStorage.setItem('laboura.draft.business.staff-ca', JSON.stringify(form));
    sessionStorage.setItem('laboura.draft.open.business.staff-ca', 'draft');
  }
  renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
}

describe('CA13 business form layout (28 Dec 2026)', () => {
  it('shows the sections in the steps list and ticks the completed ones', async () => {
    mockApi(routes());
    open(filled);
    const list = within(await screen.findByTestId('biz-steps'));
    expect(list.getAllByRole('button').map((b) => b.textContent?.replace(/^(\d|✓)/, '').split(' — ')[0])).toEqual([
      'Google', 'Contact person', 'The business', 'Address', 'Documents', 'Staff needed', 'Plan', 'Read out',
    ]);
    for (const id of ['google', 'business', 'address', 'plan']) expect(screen.getByTestId(`step-${id}`)).toHaveClass('ok');
    for (const id of ['documents', 'staff', 'readout']) expect(screen.getByTestId(`step-${id}`)).not.toHaveClass('ok');
  });

  it('only the basics block Save: a missing shop number, street, landmark, PIN and staff count are warnings', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes({ 'POST /businesses': { id: 'biz-2', code: 'BZ-2' } }));
    open({ ...filled, contactRole: '', heardFrom: '', staff: [{ ...EMPTY_STAFF_ROW }], employees: '', shopNumber: '', street: '', landmark: '', place: { ...filled.place, pincode: '' }, gstin: 'ABC' });
    await user.click(await screen.findByRole('button', { name: 'Save business' }));
    await waitFor(() => expect(api.calls('POST /businesses')).toHaveLength(1));
    expect(api.calls('POST /businesses')[0].body).not.toHaveProperty('gstNumber');
    expect(api.calls('POST /businesses')[0].body).not.toHaveProperty('staffNeededRows');
    expect(api.calls('POST /businesses')[0].body).toMatchObject({ contactPersonRole: 'other', heardFrom: 'other' });
  });

  it('"Not on Google" hides the search; typed fields only are saved, with no pin, Maps link or Google call', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes({ 'POST /businesses': { id: 'biz-1', code: 'BZ-1' } }));
    open(filled);
    await user.click(await screen.findByRole('checkbox', { name: 'Not on Google' }));
    expect(screen.queryByTestId('google-business-search')).toBeNull();
    await user.clear(screen.getByLabelText(/Street/));
    await user.type(screen.getByLabelText(/Street/), '11th Cross');
    await user.click(screen.getByRole('button', { name: 'Save business' }));
    await waitFor(() => expect(api.calls('POST /businesses')).toHaveLength(1));
    const body = api.calls('POST /businesses')[0].body;
    expect(body).toMatchObject({ name: 'Sri Ganesh Darshini', street: '11th Cross', locality: 'Jayanagar' });
    expect(body).not.toHaveProperty('businessLatitude');
    expect(body).not.toHaveProperty('mapsLink');
    expect(api.calls('POST /maps-link/places/autocomplete')).toHaveLength(0);
  });

  it('a type another agent typed is offered to everyone and saved as Other with that name', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes({ 'GET /businesses/added-types': ['Flower shop'], 'POST /businesses': { id: 'biz-3', code: 'BZ-3' } }));
    open({ ...filled, businessType: '' });
    // The native select shows the type once the added list has arrived; the agent types in the search box beside it.
    const select = await screen.findByRole('combobox', { name: /Type of business/ });
    await within(select).findByRole('option', { name: 'Flower shop' });
    const box = select.closest('.fld')!.querySelector('input[role="combobox"]') as HTMLInputElement;
    await user.type(box, 'flower');
    await user.click(within(screen.getByRole('listbox', { name: 'Matches' })).getByRole('option', { name: 'Flower shop' }));
    await user.click(screen.getByRole('button', { name: 'Save business' }));
    await waitFor(() => expect(api.calls('POST /businesses')).toHaveLength(1));
    expect(api.calls('POST /businesses')[0].body).toMatchObject({ businessType: 'other', businessTypeOther: 'Flower shop' });
  });

  it('the "Job gives" chips are the vacancy extras', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    open();
    await user.click(await screen.findByRole('button', { name: /Add a role|Add another role/ }));
    const box = screen.getByTestId('staff-extras-0');
    expect(box).toHaveTextContent('Job gives');
    expect(within(box).getAllByRole('checkbox')).toHaveLength(11);
    await user.click(within(box).getByLabelText(/Food/));
    expect(within(box).getByLabelText(/Food/)).toBeChecked();
  });
});
