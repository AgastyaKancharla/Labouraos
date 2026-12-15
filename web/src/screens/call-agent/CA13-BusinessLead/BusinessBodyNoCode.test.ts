import { describe, expect, it } from 'vitest';
import { businessBody, EMPTY_BRANCH, EMPTY_BUSINESS } from './payload';

/** NO_CODE_PROOF: the main contact and each branch contact send proofMethod; with the setting off, only the codes, as before. */
const form = { ...EMPTY_BUSINESS, boardName: 'Sri Sai Hotel', contactName: 'Manjunath', mobile: '9845012345', branches: [{ ...EMPTY_BRANCH, name: 'Indiranagar', contactName: 'Ravi', mobile: '9845099999' }] };

describe('POST /businesses body', () => {
  it('off (no proofs given): the code request ids, no proofMethod anywhere', () => {
    const body = businessBody(form, 'otp-main', ['otp-b1']);
    expect(body).toMatchObject({ otpRequestId: 'otp-main', branches: [{ otpRequestId: 'otp-b1' }] });
    expect(JSON.stringify(body)).not.toContain('proofMethod');
  });

  it('on: the main contact and each branch contact send proofMethod and no code id', () => {
    const body = businessBody(form, '', [''], { main: 'whatsapp_inbound', branches: ['recorded_call'] });
    expect(body).toMatchObject({ proofMethod: 'whatsapp_inbound', branches: [{ proofMethod: 'recorded_call' }] });
    expect(body).not.toHaveProperty('otpRequestId');
    expect(body.branches![0]).not.toHaveProperty('otpRequestId');
  });
});

describe('POST /job-seekers body (CA08) through proofBody', () => {
  it('proved: proofMethod and no otpRequestId; no proof: the code id stays', async () => {
    const { createBody, EMPTY_FORM } = await import('../CA08-Register/payload');
    const { proofBody } = await import('../_registration/kit');
    const base = createBody({ ...EMPTY_FORM, name: 'Kavya', mobile: '9845012345' }, 'req-1');
    const proved = proofBody(base, { proof: { method: 'whatsapp_inbound', label: 'x', provedAt: '2026-12-14T05:12:00Z', phone: '9845012345' } } as never);
    expect(proved).toHaveProperty('proofMethod', 'whatsapp_inbound');
    expect(proved).not.toHaveProperty('otpRequestId');
    expect(proofBody(base, { proof: null } as never)).toHaveProperty('otpRequestId', 'req-1');
  });
});
