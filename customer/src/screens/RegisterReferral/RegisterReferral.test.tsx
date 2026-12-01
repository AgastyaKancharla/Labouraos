import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { account, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { emptyReferral, toReferralForm, validateReferral } from './form';
import RegisterReferral from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
jest.mock('@/sheet/openSheet', () => ({ openSecureSheet: jest.fn(async () => 'returned') }));

describe('Referral partner registration', () => {
  it('asks what kind of individual, or the business type and name', () => {
    expect(validateReferral({ ...emptyReferral('en', 'Asha'), partnerType: 'individual' }).individualKind).toBe('form.required');
    const biz = validateReferral({ ...emptyReferral('en', 'Asha'), partnerType: 'business' });
    expect(biz.businessType).toBe('form.required');
    expect(biz.businessName).toBe('form.required');
  });

  it('uses the verified mobile as the WhatsApp number when it is the same (the service needs one)', () => {
    const d = { ...emptyReferral('en', 'Asha'), partnerType: 'individual' as const, individualKind: 'auto_driver' as const, area: 'BTM Layout', pincode: '560076' };
    expect(toReferralForm(d, [], '9876504321').whatsappPhone).toBe('9876504321');
    expect(toReferralForm({ ...d, whatsappSame: false, whatsappPhone: '9988776655' }, [], '9876504321').whatsappPhone).toBe('9988776655');
  });

  it('sends the details, then terms, selfie, ID and UPI open in the secure sheet', async () => {
    const api = fakeApi({ registerReferralPartner: async () => ({ profile: refProfile, existing: false }) });
    await renderWithApp(<RegisterReferral />, { api, account: account({ name: 'Asha K' }) });
    api.me = jest.fn(async () => account({ name: 'Asha K', profiles: [refProfile] }));
    expect(await screen.findByText(/You earn ₹150 when someone you refer joins a job/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ref-submit'));
    expect(screen.getByTestId('ref-type-error')).toBeTruthy();
    expect(api.registerReferralPartner).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('ref-type-individual'));
    await fireEvent.press(screen.getByTestId('ref-kind'));
    await fireEvent.press(screen.getByTestId('ref-kind-option-auto_driver'));
    await fireEvent.press(screen.getByTestId('ref-area'));
    await fireEvent.press(screen.getByTestId('ref-area-option-BTM Layout'));
    await fireEvent.press(screen.getByTestId('ref-wa-same')); // a different WhatsApp number
    await fireEvent.press(screen.getByTestId('ref-submit'));
    expect(screen.getByTestId('ref-wa-error')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('ref-wa'), '9988776655');
    await fireEvent.press(screen.getByTestId('ref-submit'));
    await fireEvent.press(await screen.findByTestId('ref-register-otp-send'));
    await fireEvent.changeText(await screen.findByTestId('ref-register-otp-code'), '123456');
    await waitFor(() =>
      expect(api.registerReferralPartner).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Asha K', partnerType: 'individual', individualKind: 'auto_driver', area: 'BTM Layout', pincode: '560076', businessName: null, whatsappPhone: '9988776655' }),
        { requestId: 'step-1', code: '123456' },
      ),
    );
    // 1 Dec: saved → straight into the app; Home offers the remaining steps.
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/home'));
  });

  it('if the account cannot be reloaded with the new profile, opens that profile\'s own steps instead of Home', async () => {
    const api = fakeApi({ registerReferralPartner: async () => ({ profile: refProfile, existing: false }) });
    await renderWithApp(<RegisterReferral />, { api, account: account({ name: 'Asha K' }) });
    await screen.findByText(/You earn ₹150/);
    await fireEvent.press(screen.getByTestId('ref-type-individual'));
    await fireEvent.press(screen.getByTestId('ref-kind'));
    await fireEvent.press(screen.getByTestId('ref-kind-option-auto_driver'));
    await fireEvent.press(screen.getByTestId('ref-area'));
    await fireEvent.press(screen.getByTestId('ref-area-option-BTM Layout'));
    await fireEvent.press(screen.getByTestId('ref-submit'));
    await fireEvent.press(await screen.findByTestId('ref-register-otp-send'));
    await fireEvent.changeText(await screen.findByTestId('ref-register-otp-code'), '123456');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/verify/referral_registration?profileId=${refProfile.id}`));
  });
});
