import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RegistrationHostProvider } from '../_registration/RegistrationHost';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import RegisterBusiness from './index';
import { businessBody, EMPTY_BUSINESS, EMPTY_STAFF_ROW, type BusinessForm } from './payload';

const cook = { id: 't1', name: 'Cook', salaryMinPaise: 1800000, salaryMaxPaise: 3000000, minimumWageLevel: 'unskilled', legalMinimumPaise: 2340000 };
const form: BusinessForm = {
  ...EMPTY_BUSINESS,
  contactName: 'Shankar Rao',
  contactRole: 'owner',
  mobile: '9900054321',
  billingEmail: 'annapoornamess@gmail.com',
  heardFrom: 'toll_free_missed_call',
  boardName: 'Annapoorna Mess',
  legalName: 'Annapoorna Foods',
  businessType: 'restaurant_hotel',
  employees: '6-20',
  shopNumber: 'No. 14, 1st floor',
  street: '16th Main Road',
  landmark: 'Opposite BTM water tank',
  place: { area: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.9166, longitude: 77.6101 },
  gstin: '29ABCDE1234F1Z5',
  fssai: '11223344556677',
  staff: [{ ...EMPTY_STAFF_ROW, trade: 'Cook', headcount: '2', salaryMinPaise: 1600000, salaryMaxPaise: 2000000, shift: 'day', startDate: '2026-11-16' }],
};
const routes = (overrides: Record<string, unknown> = {}) => ({
  'GET /trades': [cook],
  'GET /screens/call-registration/options': { city: 'Bengaluru', areas: [{ name: 'BTM Layout 2nd Stage', pincode: '560076', latitude: 12.9166, longitude: 77.6101 }],
    scriptTerms: { activationFeePaise: 49900, placementFeePercent: 15, gstPercent: 0, jobSeekerGuaranteeDays: 30, replacementWindowDays: 60, maxFreeReplacements: 2, noBypassMonths: 12, noBypassPenaltyPercent: 50, firstHireFeePaise: 49900, firstHireRefundDays: 15, firstHireRefundTurnDowns: 2 },
  },
  'POST /otp/send': { success: true, requestId: 'otp-b' },
  'POST /otp/verify': { verified: true },
  ...overrides,
});

async function verify(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Send OTP' }));
  await user.click(await screen.findByLabelText('Digit 1 of 6'));
  await user.paste('123456');
  await screen.findByText('✓ Verified');
}

describe('Register a new business (CA13)', () => {
  it('sends the contact person’s role and every required field; the server sends the one link on save', async () => {
    const user = userEvent.setup();
    const api = mockApi(
      routes({
        // One link (16 Dec 2026): the server sends it as the business is saved.
        'POST /businesses': { id: 'biz-1', code: 'BZ-00318', agreementLink: { sent: true, sentBy: 'whatsapp' } },
      }),
    );
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.business.staff-ca', JSON.stringify(form));
    sessionStorage.setItem('laboura.draft.open.business.staff-ca', 'draft'); // opened by Resume (owner, 17 Dec 2026)
    renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
    await verify(user);
    // 29 Nov (owner, as in Laboura Field): no "running for", "how often they hire" or opening hours.
    expect(screen.getByLabelText(/Number of employees|Employees/i)).toBeInTheDocument();
    for (const gone of ['Running for', 'How often they hire', 'Opens at', 'Closes at']) expect(screen.queryByLabelText(gone)).toBeNull();
    expect(screen.getByText('Below the legal minimum wage.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save business' }));
    expect(api.calls('POST /businesses')).toHaveLength(0);
    await user.click(screen.getByLabelText('Owner told about the legal minimum wage'));
    await user.click(screen.getByRole('button', { name: 'Save business' }));
    await waitFor(() => expect(api.calls('POST /businesses')).toHaveLength(1));
    expect(api.calls('POST /businesses')[0].body).toMatchObject({
      name: 'Annapoorna Mess',
      legalName: 'Annapoorna Foods',
      contactPersonName: 'Shankar Rao',
      contactPersonRole: 'owner',
      phone: '9900054321',
      otpRequestId: 'otp-b',
      contactWhatsAppPhone: '9900054321',
      billingEmail: 'annapoornamess@gmail.com',
      heardFrom: 'toll_free_missed_call',
      businessType: 'restaurant_hotel',
      employeeCountBand: '6-20',
      shopNumber: 'No. 14, 1st floor',
      street: '16th Main Road',
      landmark: 'Opposite BTM water tank',
      locality: 'BTM Layout 2nd Stage',
      pincode: '560076',
      gstNumber: '29ABCDE1234F1Z5',
      fssaiNumber: '11223344556677',
      staffNeededRows: [{ trade: 'Cook', headcount: 2, salaryMinPaise: 1600000, salaryMaxPaise: 2000000, salaryPeriod: 'monthly', shift: 'day', startDate: '2026-11-16' }],
    });
    // Owner, 19 Dec 2026: no map pin and no fixed city; the server places the vacancies and works the city out.
    expect(api.calls('POST /businesses')[0].body).not.toHaveProperty('latitude');
    expect(api.calls('POST /businesses')[0].body).not.toHaveProperty('city');
    // The page sends no second link of its own.
    expect(api.calls('POST /businesses/biz-1/agreement-links')).toHaveLength(0);
    expect(await screen.findByTestId('navigated-away')).toBeInTheDocument();
  });

  it('21 Dec 2026: inside the WhatsApp side panel (a host) a save tells the host and stays; no page change', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    const api = mockApi(routes({ 'POST /businesses': { id: 'biz-1', code: 'BZ-00318' } }));
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.business.staff-ca', JSON.stringify(form));
    sessionStorage.setItem('laboura.draft.open.business.staff-ca', 'draft');
    renderScreen(
      <RegistrationHostProvider value={{ embedded: true, onSaved }}>
        <RegisterBusiness />
      </RegistrationHostProvider>,
      { portal: 'call-agent', path: '/call-agent/register/business' },
    );
    await verify(user);
    expect(document.querySelector('.reg.reg--embedded')).not.toBeNull();
    await user.click(screen.getByLabelText('Owner told about the legal minimum wage'));
    await user.click(screen.getByRole('button', { name: 'Save business' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ kind: 'business', id: 'biz-1', code: 'BZ-00318' }));
    expect(api.calls('POST /businesses')).toHaveLength(1);
    expect(screen.queryByTestId('navigated-away')).not.toBeInTheDocument();
  });

  it('shows "Already registered — open it" for a duplicate GST number', async () => {
    const user = userEvent.setup();
    mockApi(
      routes({
        'POST /businesses': {
          status: 409,
          body: { statusCode: 409, message: 'Already registered — open it.', details: { existingBusinessCode: 'BZ-00211', matchedOn: ['gst'] } },
        },
        'GET /screens/call-registration/records/BZ-00211': { type: 'business', id: 'b-211', code: 'BZ-00211', name: 'Annapoorna Foods', registeredAt: '2026-10-02T05:00:00Z', registeredBy: 'Kiran Kumar' },
      }),
    );
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.business.staff-ca', JSON.stringify({ ...form, staff: [] }));
    sessionStorage.setItem('laboura.draft.open.business.staff-ca', 'draft'); // opened by Resume (owner, 17 Dec 2026)
    renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
    await verify(user);
    await user.click(screen.getByRole('button', { name: 'Save business' }));
    expect(await screen.findByText('This GST or licence number is already registered')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Open Annapoorna’s record' })).toHaveAttribute('href', '/call-agent/register/business/saved?id=b-211');
  });

  it('owner, 19 Dec 2026: no "Find the address" box and no map pin', async () => {
    mockApi(routes());
    signInAs('call_agent');
    renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
    expect(await screen.findByLabelText(/Shop \/ building number/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Find the address/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Set pin|Find on the map/ })).toBeNull();
  });

  it('owner, 19 Dec 2026: with quick onboarding on, the form says documents are optional and roles open as vacancies', async () => {
    mockApi(routes({ 'GET /health': { status: 'ok', quickOnboarding: true } }));
    signInAs('call_agent');
    renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
    expect(await screen.findByText(/each role opens as a vacancy straight away/)).toBeInTheDocument();
    expect(screen.getByTestId('proof-count')).toHaveTextContent('Documents are optional. The business goes into the pool as soon as the owner signs.');
    expect(screen.queryByText(/video call with the Team Lead/)).toBeNull();
  });

  it('owner, 21 Dec 2026: each role has "what they provide" ticks (food, stay…), sent as the vacancy extras', async () => {
    const withExtras = businessBody({ ...form, staff: [{ ...form.staff[0]!, extras: ['food', 'accommodation'] }] }, 'otp', []);
    expect((withExtras as { staffNeededRows: Array<Record<string, unknown>> }).staffNeededRows[0]).toMatchObject({ extras: ['food', 'accommodation'] });
    // None ticked (or an older draft with no extras): nothing extra is sent.
    const none = businessBody(form, 'otp', []);
    expect((none as { staffNeededRows: Array<Record<string, unknown>> }).staffNeededRows[0]).not.toHaveProperty('extras');
    const user = userEvent.setup();
    mockApi(routes());
    signInAs('call_agent');
    renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
    await user.click(await screen.findByRole('button', { name: /Add a role|Add another role/ }));
    const box = await screen.findByTestId('staff-extras-0');
    expect(within(box).getByLabelText(/Food/)).toBeInTheDocument();
    expect(within(box).getByLabelText(/Accommodation|Stay/)).toBeInTheDocument();
  });

  it('a household gives a family name and no documents', () => {
    const body = businessBody({ ...form, businessType: 'household', familyName: 'Rao family', staff: [] }, 'otp', []);
    expect(body).toMatchObject({ familyName: 'Rao family' });
    expect(body).not.toHaveProperty('gstNumber');
    expect(body).not.toHaveProperty('legalName');
    const noDocs = businessBody({ ...form, noDocuments: true }, 'otp', []);
    expect(noDocs).toMatchObject({ noDocuments: true });
    expect(noDocs).not.toHaveProperty('gstNumber');
  });

  it('business types in one box (owner, 18 Dec 2026), Other needs the type in words, and "Same as the shop name"', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes({ 'POST /businesses': { id: 'biz-9', code: 'BZ-00319', agreementLink: { sent: true } } }));
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.business.staff-ca', JSON.stringify({ ...form, staff: [], businessType: '' }));
    sessionStorage.setItem('laboura.draft.open.business.staff-ca', 'draft'); // opened by Resume (owner, 17 Dec 2026)
    renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
    await verify(user);
    // One box: typing "hospital" offers Hospital, never "Hotel / lodge" (the sector name "hospitality" no longer matches).
    const box = (screen.getByText(/Type of business/).closest('.fld') as HTMLElement).querySelector('input[role="combobox"]') as HTMLInputElement;
    await user.type(box, 'hospital');
    const offered = within(screen.getByRole('listbox', { name: 'Matches' })).getAllByRole('option').map((o) => o.textContent);
    expect(offered).toContain('Hospital');
    expect(offered).not.toContain('Hotel / lodge');
    await user.clear(box);
    await user.type(box, 'Flower shop');
    await user.click(screen.getByRole('option', { name: '+ Add type “Flower shop”' }));
    expect(box).toHaveValue('Flower shop');
    expect((screen.getByLabelText(/What kind of business/) as HTMLInputElement).value).toBe('Flower shop');
    await user.clear(screen.getByLabelText(/What kind of business/));
    await user.click(screen.getByRole('button', { name: 'Save business' }));
    expect(api.calls('POST /businesses')).toHaveLength(0);
    expect(screen.getByText('Type what kind of business it is.')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/What kind of business/), 'Flower shop');
    // Owner, 19 Dec 2026: the agent picks the fee plan on the form (₹499 is chosen to start with).
    expect((screen.getByRole('radio', { name: /first hire \(no guarantee\)/ }) as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByRole('radio', { name: /now, rest at selection/ }));
    await user.click(screen.getByLabelText('Same as the shop name'));
    expect((screen.getByLabelText(/Legal name/) as HTMLInputElement).value).toBe('Annapoorna Mess');
    expect((screen.getByLabelText(/Legal name/) as HTMLInputElement).readOnly).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Save business' }));
    await waitFor(() => expect(api.calls('POST /businesses')).toHaveLength(1));
    expect(api.calls('POST /businesses')[0].body).toMatchObject({ businessType: 'other', businessTypeOther: 'Flower shop', legalName: 'Annapoorna Mess', firstHirePlan: 'guarantee' });
  });

  it('owner, 20 Dec 2026: "Same as the shop name" sits directly under the board name; legal name, type and employees are one row of three', async () => {
    mockApi(routes());
    signInAs('call_agent');
    renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
    const cell = await screen.findByTestId('board-name-cell');
    const tick = within(cell).getByLabelText('Same as the shop name');
    expect(tick.closest('label')?.previousElementSibling).toContainElement(within(cell).getByLabelText(/Name on the shop board/));
    const row = screen.getByTestId('biz-row');
    expect(row).toHaveClass('fg--three');
    expect(within(row).getByLabelText(/Legal name/)).toBeInTheDocument();
    expect(within(row).getByText(/Type of business/)).toBeInTheDocument();
    expect(within(row).getByLabelText(/Employees|Number of employees/i)).toBeInTheDocument();
    expect(row.children).toHaveLength(3);
  });

  it('owner, 20 Dec 2026: a third fee plan, "15% at selection (nothing now)", is sent as full_at_selection; hidden while the server says it is off', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes({ 'GET /health': { status: 'ok' }, 'POST /businesses': { id: 'biz-3', code: 'BZ-00320' } }));
    signInAs('call_agent');
    sessionStorage.setItem('laboura.draft.business.staff-ca', JSON.stringify({ ...form, staff: [] }));
    sessionStorage.setItem('laboura.draft.open.business.staff-ca', 'draft');
    renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
    await verify(user);
    const plan = within(screen.getByTestId('fee-plan'));
    expect(plan.getAllByRole('radio')).toHaveLength(3);
    expect(plan.getByText(/No ₹499\. When a person is selected we ask/)).toBeInTheDocument();
    await user.click(plan.getByRole('radio', { name: /at selection \(nothing now\)/ }));
    // The box for the owner follows the plan picked.
    expect(await screen.findByText(/Nothing to pay now\. When you select a person, you pay/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save business' }));
    await waitFor(() => expect(api.calls('POST /businesses')).toHaveLength(1));
    expect(api.calls('POST /businesses')[0].body).toMatchObject({ firstHirePlan: 'full_at_selection' });
  });

  it('the third fee plan is hidden while /health says feePlanAtSelection is false', async () => {
    mockApi(routes({ 'GET /health': { status: 'ok', feePlanAtSelection: false } }));
    signInAs('call_agent');
    renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
    const plan = await screen.findByTestId('fee-plan');
    await waitFor(() => expect(within(plan).getAllByRole('radio')).toHaveLength(2));
    expect(within(plan).queryByRole('radio', { name: /at selection \(nothing now\)/ })).toBeNull();
  });

  describe('Find on Google (owner approved, 20 Dec 2026)', () => {
    const suggestions = { enabled: true, suggestions: [{ placeId: 'ChIJabcdefghij12345', name: 'Sri Sai Bakery', secondary: 'BTM Layout, Bengaluru' }] };
    const details = {
      placeId: 'ChIJabcdefghij12345', formattedAddress: '7, 16th Main, BTM, Bengaluru 560076', latitude: 12.917, longitude: 77.6105,
      address: { shopNumber: '7', street: '16th Main Road', area: 'BTM Layout', pincode: '560076', displayName: 'x' },
      mapsLink: 'https://www.google.com/maps/search/?api=1&query=12.917,77.6105&query_place_id=ChIJabcdefghij12345',
    };

    it('is not shown without the /health flag', async () => {
      mockApi(routes({ 'GET /health': { status: 'ok' } }));
      signInAs('call_agent');
      renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
      await screen.findByTestId('board-name-cell');
      expect(screen.queryByTestId('google-business-search')).toBeNull();
    });

    it('a pick fills the name, address, nearest area, PIN code and Maps link, and saving sends the pin', async () => {
      const user = userEvent.setup();
      const api = mockApi(routes({
        'GET /health': { status: 'ok', googlePlaces: true },
        'POST /maps-link/places/autocomplete': suggestions,
        'POST /maps-link/places/details': details,
        'POST /businesses': { id: 'biz-4', code: 'BZ-00321' },
      }));
      signInAs('call_agent');
      sessionStorage.setItem('laboura.draft.business.staff-ca', JSON.stringify({ ...form, boardName: '', shopNumber: '', street: '', landmark: 'Near the lake', staff: [] }));
      sessionStorage.setItem('laboura.draft.open.business.staff-ca', 'draft');
      renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
      await verify(user);
      await user.type(await screen.findByLabelText('Find the business on Google'), 'sri sai');
      await user.click(await screen.findByRole('button', { name: /Sri Sai Bakery/ }));
      expect(await screen.findByText('Filled from Google — check and correct')).toBeInTheDocument();
      expect((screen.getByLabelText(/Name on the shop board/) as HTMLInputElement).value).toBe('Sri Sai Bakery');
      expect((screen.getByLabelText(/Shop \/ building number/) as HTMLInputElement).value).toBe('7');
      expect((screen.getByLabelText(/Street/) as HTMLInputElement).value).toBe('16th Main Road');
      // One session token for the typing and the pick; the typed text went to the server, not the key.
      const typed = api.calls('POST /maps-link/places/autocomplete').at(-1)?.body as { text: string; sessionToken: string };
      const picked = api.calls('POST /maps-link/places/details')[0].body as { placeId: string; sessionToken: string };
      expect(typed.text).toBe('sri sai');
      expect(picked).toEqual({ placeId: 'ChIJabcdefghij12345', sessionToken: typed.sessionToken });
      await user.click(screen.getByRole('button', { name: 'Save business' }));
      await waitFor(() => expect(api.calls('POST /businesses')).toHaveLength(1));
      expect(api.calls('POST /businesses')[0].body).toMatchObject({
        name: 'Sri Sai Bakery', shopNumber: '7', street: '16th Main Road', locality: 'BTM Layout 2nd Stage', pincode: '560076',
        businessLatitude: 12.917, businessLongitude: 77.6105, mapsLink: details.mapsLink,
      });
    });

    it('a failed search never blocks: a small note, and the form is saved as typed (no pin sent)', async () => {
      const user = userEvent.setup();
      const api = mockApi(routes({
        'GET /health': { status: 'ok', googlePlaces: true },
        'POST /maps-link/places/autocomplete': { status: 500, body: { statusCode: 500, message: 'x' } },
        'POST /businesses': { id: 'biz-5', code: 'BZ-00322' },
      }));
      signInAs('call_agent');
      sessionStorage.setItem('laboura.draft.business.staff-ca', JSON.stringify({ ...form, staff: [] }));
      sessionStorage.setItem('laboura.draft.open.business.staff-ca', 'draft');
      renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
      await verify(user);
      await user.type(await screen.findByLabelText('Find the business on Google'), 'annapoorna');
      expect(await screen.findByText('Google search is not answering. Type the details below.')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Save business' }));
      await waitFor(() => expect(api.calls('POST /businesses')).toHaveLength(1));
      expect(api.calls('POST /businesses')[0].body).not.toHaveProperty('businessLatitude');
    });

    it('a household does not get the box', async () => {
      mockApi(routes({ 'GET /health': { status: 'ok', googlePlaces: true } }));
      signInAs('call_agent');
      sessionStorage.setItem('laboura.draft.business.staff-ca', JSON.stringify({ ...form, businessType: 'household', staff: [] }));
      sessionStorage.setItem('laboura.draft.open.business.staff-ca', 'draft');
      renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
      await screen.findByTestId('board-name-cell');
      expect(screen.queryByTestId('google-business-search')).toBeNull();
    });
  });
});

describe('Save never silently blocks (owner, 28 Dec 2026)', () => {
  it('an empty form: Save can be pressed, missing fields are red and say "Needed", counted, the first gets the cursor', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes());
    signInAs('call_agent');
    renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
    const save = await screen.findByRole('button', { name: 'Save business' });
    expect(save).toBeEnabled();
    await user.click(save);
    expect(await screen.findByTestId('fields-needed')).toHaveTextContent(/^\d+ fields needed$/);
    const name = screen.getAllByLabelText(/^Name/)[0]!;
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription(/Needed/);
    await waitFor(() => expect(name).toHaveFocus());
    expect(screen.getByLabelText(/^Mobile/)).toHaveAttribute('aria-invalid', 'true');
    expect(api.calls('POST /businesses')).toHaveLength(0);
  });

  it('a mobile typed with +91 and spaces is kept as its 10 digits', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    signInAs('call_agent');
    renderScreen(<RegisterBusiness />, { portal: 'call-agent', path: '/call-agent/register/business' });
    const mobile = await screen.findByLabelText(/^Mobile/);
    await user.type(mobile, '+91 99000-54321');
    expect(mobile).toHaveValue('9900054321');
  });
});
