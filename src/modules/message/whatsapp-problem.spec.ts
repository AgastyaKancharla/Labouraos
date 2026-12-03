import { whatsappProblemOf } from './whatsapp-problem';

/** Item 34 (3 Dec 2026): which WhatsApp errors alert the CEO and Finance. */
describe('whatsappProblemOf', () => {
  it('names the account-wide problems', () => {
    expect(whatsappProblemOf('131042', 'interview_offer')?.key).toBe('payment');
    expect(whatsappProblemOf('132001', 'interview_offer')?.key).toBe('template:interview_offer');
    expect(whatsappProblemOf('132015', 'interview_offer')?.title).toContain('paused');
    expect(whatsappProblemOf('190', 'x')?.key).toBe('token');
    expect(whatsappProblemOf('131031', 'x')?.key).toBe('account');
    expect(whatsappProblemOf('131048', 'x')?.key).toBe('limit');
  });

  it('leaves one person\'s problems alone', () => {
    for (const code of ['131026', '131047', '131056', '131049', '100', '', null]) expect(whatsappProblemOf(code, 'x')).toBeNull();
  });
});
