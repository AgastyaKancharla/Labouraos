import { isProofRequestId, proofRequestId, withProofBody } from './otp-send';

describe('proof markers (NO_CODE_PROOF)', () => {
  it('turns the marker into proofMethod and drops otpRequestId', () => {
    expect(withProofBody({ phone: '9845012345', otpRequestId: proofRequestId('whatsapp_inbound') })).toEqual({ phone: '9845012345', proofMethod: 'whatsapp_inbound' });
    expect(isProofRequestId('proof:whatsapp_inbound')).toBe(true);
    expect(isProofRequestId('otp-9')).toBe(false);
  });

  it('leaves a real code request exactly as it is (the setting off)', () => {
    const body = { phone: '9845012345', otpRequestId: 'otp-9', name: 'A' };
    expect(withProofBody(body)).toBe(body);
  });

  it('also swaps a branch contact\'s marker, and only that one', () => {
    const out = withProofBody({
      otpRequestId: proofRequestId('whatsapp_inbound'),
      branches: [{ name: 'B1', otpRequestId: proofRequestId('whatsapp_inbound') }, { name: 'B2', otpRequestId: 'otp-2' }],
    });
    expect(out).toEqual({ proofMethod: 'whatsapp_inbound', branches: [{ name: 'B1', proofMethod: 'whatsapp_inbound' }, { name: 'B2', otpRequestId: 'otp-2' }] });
  });

  it('an unknown marker is dropped, never sent as a code', () => {
    expect(withProofBody({ otpRequestId: 'proof:something_else' })).toEqual({});
  });
});
