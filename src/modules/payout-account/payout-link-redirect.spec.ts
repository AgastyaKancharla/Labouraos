import { PayoutAccountController } from './payout-account.controller';
import { PayoutAccountService } from './payout-account.service';

/** 3 Dec 2026 (deep check item 28): an old payout link opened in a phone browser lands on the payout page. */
describe('GET /payout-accounts/link/:token', () => {
  const service = { getLinkDetails: jest.fn().mockResolvedValue({ valid: true }) } as unknown as PayoutAccountService;
  const controller = new PayoutAccountController(service);

  it('a browser is sent to /p/payout/:token', async () => {
    const res = { redirect: jest.fn() };
    const out = await controller.getLinkDetails('tok123', 'text/html,application/xhtml+xml', res as never);
    expect(res.redirect).toHaveBeenCalledWith(302, '/p/payout/tok123');
    expect(out).toBeUndefined();
    expect(service.getLinkDetails).not.toHaveBeenCalled();
  });

  it('the page itself (asking for JSON) still gets the details', async () => {
    const res = { redirect: jest.fn() };
    const out = await controller.getLinkDetails('tok123', 'application/json', res as never);
    expect(res.redirect).not.toHaveBeenCalled();
    expect(out).toEqual({ valid: true });
  });
});
