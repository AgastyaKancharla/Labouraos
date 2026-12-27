import { appPaymentsOn, assertAppPaymentsOn, assertLinkMayAskPayment, isAppIssuedLink } from './app-payment';

/** Paying by UPI in the Laboura app (switch app_upi_payment): off unless everything says on; only the app's own links ask it. */
describe('Paying in the app: the switch', () => {
  const KEYS = ['COMPANY_UPI_VPA', 'COMPANY_UPI_PAYEE_NAME'] as const;
  const before = KEYS.map((key) => [key, process.env[key]] as const);
  const on = { isOn: jest.fn(async () => true) };
  const off = { isOn: jest.fn(async () => false) };
  const broken = { isOn: jest.fn(async () => { throw new Error('database down'); }) };

  beforeEach(() => {
    process.env.COMPANY_UPI_VPA = 'test@bank';
    process.env.COMPANY_UPI_PAYEE_NAME = 'Test Payee';
    jest.clearAllMocks();
  });
  afterAll(() => {
    for (const [key, value] of before) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('is on only when the switch says so and the company UPI ID is set; anything unclear is off', async () => {
    await expect(appPaymentsOn(on)).resolves.toBe(true);
    expect(on.isOn).toHaveBeenCalledWith('app_upi_payment');
    await expect(appPaymentsOn(off)).resolves.toBe(false);
    await expect(appPaymentsOn(broken)).resolves.toBe(false);
    await expect(appPaymentsOn(undefined)).resolves.toBe(false);
    delete process.env.COMPANY_UPI_VPA;
    await expect(appPaymentsOn(on)).resolves.toBe(false);
  });

  it('off: the app is refused with 409 PAYMENTS_OFF', async () => {
    await expect(assertAppPaymentsOn(off)).rejects.toMatchObject({ status: 409, response: expect.objectContaining({ code: 'PAYMENTS_OFF' }) });
    await expect(assertAppPaymentsOn(on)).resolves.toBeUndefined();
  });

  it('a link staff or the software sent never reads the switch; a link the app opened does', async () => {
    for (const metadata of [null, undefined, {}, { issuedTo: 'payment_link' }, { issuedTo: 'whatsapp_nudge' }, { resumable: true }]) {
      expect(isAppIssuedLink(metadata)).toBe(false);
      await expect(assertLinkMayAskPayment(metadata, off)).resolves.toBeUndefined();
    }
    expect(off.isOn).not.toHaveBeenCalled();
    await expect(assertLinkMayAskPayment({ issuedTo: 'customer:acc-1' }, off)).rejects.toMatchObject({ status: 409 });
    await expect(assertLinkMayAskPayment({ issuedTo: 'customer:acc-1' }, on)).resolves.toBeUndefined();
  });
});
