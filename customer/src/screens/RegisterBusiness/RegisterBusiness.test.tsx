import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { ApiError } from '@/api/errors';
import { todayKeyIst } from '@/components/form';
import { account, bizProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { OTHER_STAFF_TRADE, emptyBusiness, emptyStaffRow, toBusinessForm, validateBusiness } from './form';
import RegisterBusiness from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
jest.mock('@/sheet/openSheet', () => ({ openSecureSheet: jest.fn(async () => 'returned') }));

beforeEach(() => jest.clearAllMocks());

async function choose(testID: string, value: string) {
  await fireEvent.press(screen.getByTestId(testID));
  await fireEvent.press(screen.getByTestId(`${testID}-option-${value}`));
}

const next = () => fireEvent.press(screen.getByTestId('biz-form-next'));

async function fillYou() {
  await fireEvent.changeText(await screen.findByTestId('biz-contact-name'), 'Shankar');
  await fireEvent.press(screen.getByTestId('biz-contact-role-owner'));
  await next();
}

async function fillWhere() {
  await fireEvent.changeText(screen.getByTestId('biz-street'), '1st Main');
  await choose('biz-area', 'JP Nagar');
}

/** Steps 1 to 4 filled in; the staff step is open. */
async function toStaffStep() {
  await fillYou();
  await fireEvent.press(screen.getByTestId('biz-type-restaurant_hotel'));
  await fireEvent.changeText(screen.getByTestId('biz-board-name'), 'Test Tiffins');
  await next();
  await fireEvent.press(screen.getByTestId('biz-employees-1-5'));
  await next();
  await fillWhere();
  await next();
}

/** A Cook card: 2 people, 2 years, 18,000 to 22,000, starting today. */
async function fillCook() {
  await fireEvent.press(screen.getByTestId('biz-staff-tiles-Cook'));
  await fireEvent.press(screen.getByTestId('biz-staff-count-0-plus'));
  await fireEvent.press(screen.getByTestId('biz-staff-experience-0-2'));
  await fireEvent.changeText(screen.getByTestId('biz-staff-min-0'), '18000');
  await fireEvent.changeText(screen.getByTestId('biz-staff-max-0'), '22000');
  await fireEvent.press(screen.getByTestId('biz-staff-startpills-0-today'));
}

describe('business form rules', () => {
  it('needs the contact person, business, address and at least one staff row; documents are optional', () => {
    const errors = validateBusiness(emptyBusiness());
    expect(Object.keys(errors)).toEqual(expect.arrayContaining(['contactName', 'contactRole', 'boardName', 'businessType', 'employeeBand', 'street', 'area', 'pincode', 'staffTrade0', 'staffMin0', 'staffSalary0', 'staffStart0']));
    expect(errors.gstin).toBeUndefined();
  });

  it('checks a GSTIN or email only when given', () => {
    expect(validateBusiness({ ...emptyBusiness(), gstin: '12345' }).gstin).toBe('business.gstinInvalid');
    expect(validateBusiness({ ...emptyBusiness(), billingEmail: 'nope' }).billingEmail).toBe('business.emailInvalid');
  });

  it('sends no document numbers when "I have no documents" is ticked, and the board name as legal name if empty', () => {
    const form = toBusinessForm({ ...emptyBusiness(), boardName: 'Test Tiffins', gstin: '29ABCDE1234F1Z5', noDocuments: true });
    expect(form.documents).toEqual({});
    expect(form.legalName).toBe('Test Tiffins');
  });

  it('never offers "household" (open question, kept hidden)', async () => {
    await renderWithApp(<RegisterBusiness />, { account: account() });
    await fillYou();
    expect(screen.queryByTestId('biz-type-household')).toBeNull();
    expect(screen.getByTestId('biz-type-bakery')).toBeTruthy();
  });
});

describe('"Other" on the pickers (8 Dec: no pictures; Other opens a typing box)', () => {
  it('needs the typed kind of business when the type is other, and sends it only then', () => {
    expect(validateBusiness({ ...emptyBusiness(), businessType: 'other' }).businessTypeOther).toBe('form.required');
    expect(validateBusiness({ ...emptyBusiness(), businessType: 'other', businessTypeOther: 'Tuition centre' }).businessTypeOther).toBeUndefined();
    expect(toBusinessForm({ ...emptyBusiness(), businessType: 'other', businessTypeOther: ' Tuition centre ' }).businessTypeOther).toBe('Tuition centre');
    expect(toBusinessForm({ ...emptyBusiness(), businessType: 'bakery', businessTypeOther: 'left over' }).businessTypeOther).toBeUndefined();
  });

  it('needs a typed job name for the Other job, and sends that word as the job', () => {
    const row = { ...emptyStaffRow(), trade: OTHER_STAFF_TRADE };
    expect(validateBusiness({ ...emptyBusiness(), staffNeeded: [row] }).staffOther0).toBe('form.required');
    const named = { ...row, otherName: ' Tailor ', salaryMinPaise: 1, salaryMaxPaise: 2, startDate: '2026-12-09', experience: '0' };
    expect(validateBusiness({ ...emptyBusiness(), staffNeeded: [named] }).staffOther0).toBeUndefined();
    expect(toBusinessForm({ ...emptyBusiness(), staffNeeded: [named] }).staffNeeded[0]?.trade).toBe('Tailor');
  });

  it('shows the box only after Other is tapped, on the business type and on the job picker', async () => {
    await renderWithApp(<RegisterBusiness />, { account: account() });
    await fillYou();
    expect(screen.queryByTestId('biz-type-other-name')).toBeNull();
    await fireEvent.press(screen.getByTestId('biz-type-other'));
    expect(screen.getByTestId('biz-type-other-name')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('biz-type-other-name'), 'Tuition centre');
    await fireEvent.changeText(screen.getByTestId('biz-board-name'), 'Bright Minds');
    await next();
    await fireEvent.press(screen.getByTestId('biz-employees-1-5'));
    await next();
    await fillWhere();
    await next();
    expect(screen.queryByTestId('biz-staff-other-0')).toBeNull();
    await fireEvent.press(screen.getByTestId(`biz-staff-tiles-${OTHER_STAFF_TRADE}`));
    expect(screen.getByTestId('biz-staff-other-0')).toBeTruthy();
  });
});

describe('Register a business, step by step', () => {
  it('stays on a step with something missing, shows it in red, and sends nothing', async () => {
    const api = fakeApi();
    await renderWithApp(<RegisterBusiness />, { api, account: account() });
    expect(await screen.findByText('Step 1 of 7 · About you')).toBeTruthy();
    await next();
    expect(screen.getByTestId('biz-errors')).toBeTruthy();
    expect(screen.getByTestId('biz-contact-role-error')).toBeTruthy();
    expect(screen.getByText('Step 1 of 7 · About you')).toBeTruthy();
    expect(api.registerBusiness).not.toHaveBeenCalled();
  });

  it('picks one kind of business, shows the legal name only behind the link, and needs a job on the staff step', async () => {
    await renderWithApp(<RegisterBusiness />, { account: account() });
    await fillYou();
    expect(screen.queryByTestId('biz-legal-name')).toBeNull();
    await fireEvent.press(screen.getByTestId('biz-type-bakery'));
    await fireEvent.press(screen.getByTestId('biz-type-factory'));
    expect(screen.getByTestId('biz-type-factory').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('biz-type-bakery').props.accessibilityState.checked).toBe(false);
    await fireEvent.press(screen.getByTestId('biz-legal-show'));
    expect(screen.getByTestId('biz-legal-name')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('biz-type-factory'));
    await next();
    expect(screen.getByTestId('biz-type-error')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('biz-type-factory'));
    expect(screen.queryByTestId('biz-type-error')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('biz-board-name'), 'Test Tiffins');
    await next();
    await fireEvent.press(screen.getByTestId('biz-employees-6-20'));
    await next();
    await fillWhere();
    await next();
    await next();
    expect(screen.getByTestId('biz-staff-error')).toBeTruthy();
    expect(screen.getByText('Step 5 of 7 · Staff you need')).toBeTruthy();
  });

  it('gives each picked job its own card, and removes it with the link or by tapping the tile again', async () => {
    await renderWithApp(<RegisterBusiness />, { account: account() });
    await toStaffStep();
    await fireEvent.press(screen.getByTestId('biz-staff-tiles-Cook'));
    await fireEvent.press(screen.getByTestId('biz-staff-tiles-Kitchen helper'));
    expect(screen.getByTestId('biz-staff-card-0')).toBeTruthy();
    expect(screen.getByTestId('biz-staff-card-1')).toBeTruthy();
    expect(screen.getByTestId('biz-staff-range-0')).toHaveTextContent(/Usual pay for Cook in Bengaluru: ₹16,000 to ₹26,000 a month/);
    await fireEvent.press(screen.getByTestId('biz-staff-remove-0'));
    expect(screen.queryByTestId('biz-staff-card-1')).toBeNull();
    expect(screen.getByTestId('biz-staff-card-0')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('biz-staff-tiles-Kitchen helper'));
    expect(screen.queryByTestId('biz-staff-card-0')).toBeNull();
  });

  it('papers can be skipped, and the last step jumps back to a step with a pencil', async () => {
    await renderWithApp(<RegisterBusiness />, { account: account() });
    await toStaffStep();
    await fillCook();
    await next();
    expect(screen.getByText('Step 6 of 7 · Papers (optional)')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('biz-form-skip'));
    expect(screen.getByText('Step 7 of 7 · Check and save')).toBeTruthy();
    expect(screen.getByTestId('biz-check-you')).toHaveTextContent(/Shankar · Owner/);
    expect(screen.getByTestId('biz-check-staff')).toHaveTextContent(/Cook × 2/);
    await fireEvent.press(screen.getByTestId('biz-check-edit-address'));
    expect(screen.getByText('Step 4 of 7 · Shop address')).toBeTruthy();
    expect(screen.getByTestId('biz-street')).toBeTruthy();
  });

  it('confirms with a fresh OTP, sends staff rows as draft vacancies, then offers the agreement', async () => {
    let first = true;
    const api = fakeApi({
      registerBusiness: async () => {
        if (first) {
          first = false;
          throw new ApiError({ status: 400, messages: ['bad'], body: { code: 'OTP_INVALID', attemptsLeft: 4 } });
        }
        return { profile: bizProfile, existing: false };
      },
      sheetLink: async () => ({ url: 'https://app.test/p/agreement/tok' }),
    });
    await renderWithApp(<RegisterBusiness />, { api, account: account() });
    api.me = jest.fn(async () => account({ profiles: [bizProfile] }));
    await toStaffStep();
    await fillCook();
    await next();
    await fireEvent.changeText(screen.getByTestId('biz-gstin'), '29abcde1234f1z5');
    await next();
    expect(screen.getByText('Step 7 of 7 · Check and save')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('biz-heard-referral_partner'));
    await next();
    await fireEvent.press(await screen.findByTestId('biz-register-otp-send'));
    await fireEvent.changeText(await screen.findByTestId('biz-register-otp-code'), '111111');
    expect(await screen.findByTestId('biz-register-otp-error')).toHaveTextContent('That code is not right. 4 tries left.');
    await fireEvent.changeText(screen.getByTestId('biz-register-otp-code'), '123456');
    await waitFor(() => expect(api.registerBusiness).toHaveBeenCalledTimes(2));
    expect(api.registerBusiness.mock.calls[1][1]).toEqual({ requestId: 'step-1', code: '123456' });
    expect(api.registerBusiness.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        contactName: 'Shankar',
        contactRole: 'owner',
        boardName: 'Test Tiffins',
        businessType: 'restaurant_hotel',
        employeeBand: '1-5',
        area: 'JP Nagar',
        pincode: '560078',
        documents: { gstin: '29ABCDE1234F1Z5' },
        heardFrom: 'referral_partner',
        staffNeeded: [expect.objectContaining({ trade: 'Cook', count: 2, salaryMinPaise: 1_800_000, salaryMaxPaise: 2_200_000, startDate: todayKeyIst(), experienceYears: 2 })],
        visitPreferredAt: null,
      }),
    );
    // 1 Dec: saved → straight into the app; Home offers "Sign the agreement".
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/home'));
  });

  it('can pick a start date from the calendar', async () => {
    await renderWithApp(<RegisterBusiness />, { account: account() });
    await toStaffStep();
    await fireEvent.press(screen.getByTestId('biz-staff-tiles-Cook'));
    await fireEvent.press(screen.getByTestId('biz-staff-startpills-0-pick'));
    await fireEvent.press(screen.getByTestId('biz-staff-start-0'));
    await fireEvent.press(screen.getByTestId(`biz-staff-start-0-day-${todayKeyIst()}`));
    expect(screen.getByTestId('biz-staff-start-0-value')).toBeTruthy();
  });
});
