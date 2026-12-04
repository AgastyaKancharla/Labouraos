import { HttpStatus } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { MockOtpProvider } from './mock-otp.provider';
import { OtpController } from './otp.controller';
import { OtpService } from './otp.service';
import { SMS_NOT_AVAILABLE_CODE, SmsNotAvailableException, assertSmsCodeAllowed, smsCodesAvailable } from './sms-availability';

/**
 * Production (SMS_PROVIDER_MODE=off, WhatsApp only): "Send by SMS" on a code
 * screen would send nothing and say nothing. The screens hide it (smsCodes) and
 * the server answers a clear 409 "SMS is not available" if it is asked anyway.
 * The test server (SMS mock) keeps "Send by SMS" as today.
 */
describe('"Send by SMS" while SMS is off', () => {
  const saved = process.env.SMS_PROVIDER_MODE;
  afterEach(() => {
    if (saved === undefined) delete process.env.SMS_PROVIDER_MODE;
    else process.env.SMS_PROVIDER_MODE = saved;
  });

  function service() {
    const provider = new MockOtpProvider({ ttlMs: 300_000 });
    const send = jest.spyOn(provider, 'sendOtp');
    const audit = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
    const prisma = {
      jobSeeker: { findFirst: jest.fn().mockResolvedValue(null) },
      business: { findFirst: jest.fn().mockResolvedValue(null) },
      referral: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    return { otp: new OtpService(provider, audit, prisma), send, audit };
  }

  it('is available unless SMS_PROVIDER_MODE is off (mock, real and unset keep it)', () => {
    expect(smsCodesAvailable({})).toBe(true);
    expect(smsCodesAvailable({ SMS_PROVIDER_MODE: 'mock' })).toBe(true);
    expect(smsCodesAvailable({ SMS_PROVIDER_MODE: 'real' })).toBe(true);
    expect(smsCodesAvailable({ SMS_PROVIDER_MODE: 'off' })).toBe(false);
    expect(smsCodesAvailable({ SMS_PROVIDER_MODE: ' OFF ' })).toBe(false);
  });

  it('refuses only a code asked for by SMS, with a clear 409', () => {
    const env = { SMS_PROVIDER_MODE: 'off' };
    expect(() => assertSmsCodeAllowed(undefined, env)).not.toThrow();
    expect(() => assertSmsCodeAllowed('whatsapp', env)).not.toThrow();
    let error: unknown;
    try {
      assertSmsCodeAllowed('sms', env);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(SmsNotAvailableException);
    expect((error as SmsNotAvailableException).getStatus()).toBe(HttpStatus.CONFLICT);
    expect((error as SmsNotAvailableException).getResponse()).toEqual({
      statusCode: 409,
      code: SMS_NOT_AVAILABLE_CODE,
      message: 'SMS is not available. The code goes on WhatsApp: tap Resend to get it there.',
    });
    expect(() => assertSmsCodeAllowed('sms', { SMS_PROVIDER_MODE: 'mock' })).not.toThrow();
  });

  it('every code send path refuses "Send by SMS" before anything is sent, and still sends the code otherwise', async () => {
    process.env.SMS_PROVIDER_MODE = 'off';
    const { otp, send } = service();
    await expect(otp.sendOtp('9876543210', 'job_seeker', 'agent-1', 'call_agent', undefined, 'sms')).rejects.toBeInstanceOf(SmsNotAvailableException);
    await expect(otp.sendBoundOtp('9876543210', 'vacancy_batch:test', 'agent-1', undefined, 'sms')).rejects.toBeInstanceOf(SmsNotAvailableException);
    await expect(otp.sendPublicPageOtp('9876543210', 'link-token', 'sms')).rejects.toBeInstanceOf(SmsNotAvailableException);
    await expect(otp.sendResendOrFresh('+919876543210', { purpose: 'customer_sign_in', channel: 'sms' })).rejects.toBeInstanceOf(SmsNotAvailableException);
    expect(send).not.toHaveBeenCalled();
    // WhatsApp first (no channel) still works.
    const sent = await otp.sendBoundOtp('9876543210', 'vacancy_batch:test', 'agent-1');
    expect(sent.requestId).toEqual(expect.any(String));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('the staff route answers the 409 too (POST /otp/send with channel sms)', async () => {
    process.env.SMS_PROVIDER_MODE = 'off';
    const { otp } = service();
    const controller = new OtpController(otp);
    await expect(
      controller.sendOtp({ phone: '9876543210', purpose: 'job_seeker', channel: 'sms' }, { user: { sub: 'agent-1', role: 'call_agent' } } as never),
    ).rejects.toMatchObject({ status: 409, response: { code: SMS_NOT_AVAILABLE_CODE } });
  });

  it('the test server keeps "Send by SMS" working', async () => {
    process.env.SMS_PROVIDER_MODE = 'mock';
    const { otp, send } = service();
    const sent = await otp.sendBoundOtp('9876543210', 'vacancy_batch:test', 'agent-1', undefined, 'sms');
    expect(sent.requestId).toEqual(expect.any(String));
    expect(send).toHaveBeenCalledWith('+919876543210', expect.objectContaining({ channel: 'sms' }));
  });
});
