import { screen } from '@testing-library/react-native';
import { toCompany } from '@/api/live';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Privacy from '../Privacy/index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const company = {
  legalName: 'LABOURA PRIVATE LIMITED',
  cin: 'U78100KA2026PTC232414',
  registeredOffice: null,
  gstin: null,
  grievanceOfficer: { name: 'Grievance Officer', phone: null, email: 'grievance@laboura.com' },
};

/** 10 Dec 2026: the registered company and its Grievance Officer come from GET /config. */
describe('company details', () => {
  it('reads the config answer loosely', () => {
    expect(toCompany(company)).toEqual(company);
    expect(toCompany({ legalName: ' ', cin: 'x' })).toBeNull();
    expect(toCompany(undefined)).toBeNull();
    expect(toCompany({ legalName: 'L', cin: '', grievanceOfficer: null })).toEqual({ legalName: 'L', cin: null, registeredOffice: null, gstin: null, grievanceOfficer: { name: null, phone: null, email: null } });
  });

  it('shows the name, CIN and Grievance Officer on Privacy, hiding what is not set', async () => {
    const api = fakeApi({ config: jest.fn(async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, company })), signedCopies: jest.fn(async () => []) });
    await renderWithApp(<Privacy />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: 'p-js' });
    expect(await screen.findByText('U78100KA2026PTC232414')).toBeTruthy();
    expect(screen.getByText('LABOURA PRIVATE LIMITED')).toBeTruthy();
    expect(screen.getByTestId('company-grievance-email')).toBeTruthy();
    expect(screen.queryByTestId('company-office')).toBeNull();
    expect(screen.queryByTestId('privacy-grievance')).toBeNull();
  });

  it('falls back to how to reach us when no Grievance Officer is set', async () => {
    const api = fakeApi({ config: jest.fn(async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, company: { ...company, grievanceOfficer: { name: null, phone: null, email: null } } })), signedCopies: jest.fn(async () => []) });
    await renderWithApp(<Privacy />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: 'p-js' });
    expect(await screen.findByTestId('privacy-grievance')).toBeTruthy();
  });
});
