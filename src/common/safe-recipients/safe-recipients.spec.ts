import {
  assertSafeRecipientsSafe,
  heldBySafetyList,
  heldCodeOnScreen,
  HELD_NOTE,
  parseSafeRecipients,
  runWithOutboxSubject,
  safeRecipientsActive,
  safetyListOn,
  safetyListSummary,
} from './safe-recipients';
import { SafeListOtpProvider, SafeListSmsProvider, SafeListTelephonyProvider, SafeListWhatsAppProvider } from './safe-recipient-gates';
import { MockOtpProvider } from '../otp/mock-otp.provider';
import { WhatsAppFirstOtpProvider } from '../otp/whatsapp-first-otp.provider';
import { testModeFields } from '../otp/otp-test-mode';
import { customerTestModeFields } from '../customer-auth/customer-otp-test-mode';
import { OtpProvider } from '../otp/otp.interface';
import { PrismaService } from '../prisma/prisma.service';
import { HealthController } from '../../health/health.controller';
import { HealthService } from '../../health/health.service';
import { TestOutboxService } from '../../modules/message/test-outbox';
import { MessagingService } from '../../modules/message/messaging.service';

/**
 * Safety list for the test site (owner decision, 5 Dec 2026): with TEST_SAFE_RECIPIENTS set, real
 * WhatsApp, SMS, codes and the customer leg of calls go only to listed numbers; everyone else is held
 * (not sent, treated as sent, kept on the CEO's Test messages screen). Made-up numbers only: the
 * "listed" ones below are placeholders, the "held" ones follow the test database's made-up pattern.
 */
const LISTED_A = '9999900001';
const LISTED_B = '9999900002';
const HELD = '9100000001';
const HELD_2 = '9200000002';

const ON: NodeJS.ProcessEnv = { LABOURA_SETUP: 'test', TEST_SAFE_RECIPIENTS: `+91${LISTED_A}, ${LISTED_B},` };

/** OtpSession in memory: enough of create / findUnique / update / updateMany / deleteMany for code sessions. */
function fakeOtpSessions() {
  const rows = new Map<string, Record<string, unknown>>();
  const apply = (row: Record<string, unknown>, data: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(data)) {
      if (value && typeof value === 'object' && 'increment' in (value as object)) row[key] = Number(row[key] ?? 0) + Number((value as { increment: number }).increment);
      else row[key] = value;
    }
  };
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, cond]) => {
      if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
        const c = cond as { lt?: number; lte?: Date; gt?: Date };
        if (c.lt !== undefined) return Number(row[key] ?? 0) < c.lt;
        if (c.lte !== undefined) return (row[key] as Date) <= c.lte;
        if (c.gt !== undefined) return (row[key] as Date) > c.gt;
        return true;
      }
      return (row[key] ?? null) === cond;
    });
  return {
    rows,
    create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { attempts: 0, resendCount: 0, usedAt: null, smsRequestId: null, ...data };
      rows.set(String(data.requestId), row);
      return row;
    }),
    findUnique: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
      if (where.requestId) return rows.get(String(where.requestId)) ?? null;
      return [...rows.values()].find((r) => matches(r, where)) ?? null;
    }),
    update: jest.fn(async ({ where, data }: { where: { requestId: string }; data: Record<string, unknown> }) => {
      const row = rows.get(where.requestId)!;
      apply(row, data);
      return row;
    }),
    updateMany: jest.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      let count = 0;
      for (const row of rows.values()) if (matches(row, where)) { apply(row, data); count++; }
      return { count };
    }),
    deleteMany: jest.fn(async ({ where }: { where: { requestId: string } }) => ({ count: rows.delete(where.requestId) ? 1 : 0 })),
  };
}

function fakePrisma() {
  let n = 0;
  return {
    testOutboxMessage: {
      create: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    messageLog: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: `m${++n}`, ...data })),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({ id: where.id, channel: 'whatsapp', template: 't', subjectType: 'job_seeker', subjectId: 'js-1', ...data })),
      findUnique: jest.fn().mockResolvedValue(null),
    },
    otpSession: fakeOtpSessions(),
    jobSeeker: { findUnique: jest.fn().mockResolvedValue({ code: 'JS-00001' }) },
    business: { findUnique: jest.fn().mockResolvedValue(null) },
    referral: { findUnique: jest.fn().mockResolvedValue(null) },
    interview: { findUnique: jest.fn().mockResolvedValue(null) },
    vacancy: { findUnique: jest.fn().mockResolvedValue(null) },
    placement: { findUnique: jest.fn().mockResolvedValue(null) },
    contactBlock: { findMany: jest.fn().mockResolvedValue([]) },
  };
}
type FakePrisma = ReturnType<typeof fakePrisma>;
const asPrisma = (p: FakePrisma) => p as unknown as PrismaService;

function heldRows(prisma: FakePrisma) {
  return prisma.testOutboxMessage.create.mock.calls.map(([arg]) => (arg as { data: Record<string, unknown> }).data);
}

const ENV_KEYS = ['LABOURA_SETUP', 'TEST_SAFE_RECIPIENTS', 'OTP_TEST_MODE', 'CUSTOMER_OTP_TEST_MODE', 'OTP_PROVIDER_MODE', 'SMS_PROVIDER_MODE', 'WHATSAPP_PROVIDER_MODE', 'TELEPHONY_PROVIDER_MODE', 'PAYMENT_PROVIDER_MODE', 'NODE_ENV'];
const saved: Record<string, string | undefined> = {};
beforeAll(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
});
afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});
function setEnv(env: NodeJS.ProcessEnv) {
  for (const key of ENV_KEYS) delete process.env[key];
  for (const [key, value] of Object.entries(env)) if (value !== undefined) process.env[key] = value;
}

describe('the setting', () => {
  it('reads +91 and 10-digit numbers, ignores blanks, and holds everyone else', () => {
    expect([...parseSafeRecipients(ON).numbers].sort()).toEqual([LISTED_A, LISTED_B]);
    expect(heldBySafetyList(`+91${LISTED_A}`, ON)).toBe(false);
    expect(heldBySafetyList(LISTED_B, ON)).toBe(false);
    expect(heldBySafetyList(`91${LISTED_B}`, ON)).toBe(false);
    expect(heldBySafetyList(`+91${HELD}`, ON)).toBe(true);
    expect(heldBySafetyList('', ON)).toBe(true);
    expect(heldBySafetyList(null, ON)).toBe(true);
  });

  it('unset or blank: off, nothing is held, /health says nothing', () => {
    for (const env of [{ LABOURA_SETUP: 'test' }, { LABOURA_SETUP: 'test', TEST_SAFE_RECIPIENTS: '  ' }] as NodeJS.ProcessEnv[]) {
      expect(safeRecipientsActive(env)).toBe(false);
      expect(heldBySafetyList(`+91${HELD}`, env)).toBe(false);
      expect(safetyListSummary(env)).toBeNull();
      expect(() => assertSafeRecipientsSafe(env)).not.toThrow();
    }
  });

  it('says how many numbers are on it (never the numbers)', () => {
    expect(safetyListSummary(ON)).toBe('Safety list on: 2 numbers');
    expect(safetyListSummary({ ...ON, TEST_SAFE_RECIPIENTS: LISTED_A })).toBe('Safety list on: 1 number');
    expect(safetyListSummary(ON)).not.toContain(LISTED_A);
  });

  it('refuses to start on the live setup, without LABOURA_SETUP, or with an entry that is not a mobile number', () => {
    expect(() => assertSafeRecipientsSafe(ON)).not.toThrow();
    expect(() => assertSafeRecipientsSafe({ ...ON, LABOURA_SETUP: 'live' })).toThrow(/only allowed on the test setup \(LABOURA_SETUP=test\)/);
    expect(() => assertSafeRecipientsSafe({ ...ON, LABOURA_SETUP: undefined })).toThrow(/LABOURA_SETUP=test/);
    expect(() => assertSafeRecipientsSafe({ ...ON, TEST_SAFE_RECIPIENTS: `${LISTED_A},12345` })).toThrow(/1 entry is not/);
  });

  it('shows held codes only on the test setup, and only while that screen\'s test-mode switch allows', () => {
    expect(heldCodeOnScreen('staff', ON)).toBe(true);
    expect(heldCodeOnScreen('staff', { ...ON, OTP_TEST_MODE: 'off' })).toBe(false);
    expect(heldCodeOnScreen('staff', { ...ON, LABOURA_SETUP: 'live' })).toBe(false);
    expect(heldCodeOnScreen('customer', ON)).toBe(false);
    expect(heldCodeOnScreen('customer', { ...ON, CUSTOMER_OTP_TEST_MODE: 'on' })).toBe(true);
    expect(safetyListOn({ ...ON, LABOURA_SETUP: 'live' })).toBe(false);
  });
});

describe('WhatsApp (templates and inbox replies)', () => {
  function gate() {
    const prisma = fakePrisma();
    const inner = {
      sendTemplateMessage: jest.fn().mockResolvedValue({ messageId: 'wamid.1', status: 'sent', phone: '', templateName: '', timestamp: new Date() }),
      sendTextMessage: jest.fn().mockResolvedValue({ messageId: 'wamid.2', status: 'sent', phone: '', templateName: 'free_text', timestamp: new Date() }),
    };
    return { prisma, inner, wa: new SafeListWhatsAppProvider(inner, asPrisma(prisma), ON) };
  }

  it('a listed number goes to Meta unchanged', async () => {
    const { prisma, inner, wa } = gate();
    const res = await wa.sendTemplateMessage(`+91${LISTED_A}`, 'interview_offer', { name: 'A' });
    expect(inner.sendTemplateMessage).toHaveBeenCalledWith(`+91${LISTED_A}`, 'interview_offer', { name: 'A' });
    expect(res.messageId).toBe('wamid.1');
    expect(res.heldBySafetyList).toBeUndefined();
    expect(prisma.testOutboxMessage.create).not.toHaveBeenCalled();
  });

  it('anyone else is held: nothing reaches Meta, it counts as sent, and it is kept on Test messages against its record', async () => {
    const { prisma, inner, wa } = gate();
    const res = await runWithOutboxSubject({ subjectType: 'job_seeker', subjectId: 'js-1' }, () =>
      wa.sendTemplateMessage(`+91${HELD}`, 'interview_offer', { link: 'https://test.example/p/x' }),
    );
    expect(inner.sendTemplateMessage).not.toHaveBeenCalled();
    expect(res).toMatchObject({ status: 'sent', heldBySafetyList: true });
    expect(res.messageId).toMatch(/^held_/);
    expect(heldRows(prisma)).toEqual([
      expect.objectContaining({
        channel: 'whatsapp', template: 'interview_offer', heldReason: HELD_NOTE, recipientLast4: HELD.slice(-4),
        subjectType: 'job_seeker', subjectId: 'js-1', subjectCode: 'JS-00001', variables: { link: 'https://test.example/p/x' },
      }),
    ]);
  });

  it('holds a free-text inbox reply too, and never keeps a code', async () => {
    const { prisma, inner, wa } = gate();
    const reply = await wa.sendTextMessage!(`+91${HELD}`, 'Hello');
    expect(inner.sendTextMessage).not.toHaveBeenCalled();
    expect(reply).toMatchObject({ status: 'sent', heldBySafetyList: true });
    await wa.sendTemplateMessage(`+91${HELD}`, 'verification_code', { code: '482913' });
    const rows = heldRows(prisma);
    expect(rows[0]).toMatchObject({ template: 'free_text', variables: { text: 'Hello' }, subjectType: 'phone' });
    expect(rows[1]).toMatchObject({ template: 'verification_code', variables: { code: '(not kept)' } });
    expect(JSON.stringify(rows)).not.toContain('482913');
  });

  it('a reply to a message keeps its quote on the way to Meta (18 Dec 2026)', async () => {
    const { inner, wa } = gate();
    await wa.sendTextMessage!(`+91${LISTED_A}`, 'Yes, Monday', { replyToProviderMessageId: 'wamid.quoted' });
    expect(inner.sendTextMessage).toHaveBeenCalledWith(`+91${LISTED_A}`, 'Yes, Monday', { replyToProviderMessageId: 'wamid.quoted' });
  });

  it('keeps optional abilities optional', () => {
    const prisma = fakePrisma();
    const templatesOnly = new SafeListWhatsAppProvider({ sendTemplateMessage: jest.fn() }, asPrisma(prisma), ON);
    expect(templatesOnly.sendTextMessage).toBeUndefined();
    expect(templatesOnly.downloadMedia).toBeUndefined();
  });

  it('MessagingService: a held WhatsApp is "sent" on the message log and kept once, against the message\'s record', async () => {
    setEnv({ ...ON, WHATSAPP_PROVIDER_MODE: 'meta' });
    const { prisma, inner, wa } = gate();
    const messaging = new MessagingService(asPrisma(prisma), wa, { sendTemplate: jest.fn() });
    const row = await messaging.send({ channel: 'whatsapp', template: 'details_saved_pay_next', subjectType: 'job_seeker', subjectId: 'js-1', recipientPhone: `+91${HELD}`, contactAttempt: false });
    expect(inner.sendTemplateMessage).not.toHaveBeenCalled();
    expect(row?.status).toBe('sent');
    expect(heldRows(prisma)).toHaveLength(1);
    expect(heldRows(prisma)[0]).toMatchObject({ subjectType: 'job_seeker', subjectId: 'js-1', heldReason: HELD_NOTE });
  });
});

describe('SMS', () => {
  it('sends to a listed number and holds anyone else', async () => {
    const prisma = fakePrisma();
    const inner = { sendTemplate: jest.fn().mockResolvedValue({ messageId: 'sms.1', status: 'sent' }) };
    const sms = new SafeListSmsProvider(inner, asPrisma(prisma), ON);
    expect(await sms.sendTemplate(`+91${LISTED_B}`, 'payment_receipt', 'dlt1', {})).toEqual({ messageId: 'sms.1', status: 'sent' });
    expect(inner.sendTemplate).toHaveBeenCalledTimes(1);
    const held = await sms.sendTemplate(`+91${HELD_2}`, 'payment_receipt', 'dlt1', { amount: 'x' });
    expect(inner.sendTemplate).toHaveBeenCalledTimes(1);
    expect(held).toMatchObject({ status: 'sent', heldBySafetyList: true });
    expect(heldRows(prisma)).toEqual([expect.objectContaining({ channel: 'sms', template: 'payment_receipt', heldReason: HELD_NOTE, recipientLast4: HELD_2.slice(-4) })]);
  });
});

describe('codes (OTP)', () => {
  function realVendor(): jest.Mocked<OtpProvider> {
    return {
      sendOtp: jest.fn().mockResolvedValue({ requestId: 'real_1', resendAvailableAt: 'x', resendsLeft: 3 }),
      verifyOtp: jest.fn().mockResolvedValue(true),
      isVerified: jest.fn().mockResolvedValue(true),
      consumeVerified: jest.fn().mockResolvedValue(true),
      getPurpose: jest.fn().mockResolvedValue('job_seeker'),
      getPhoneLast4: jest.fn().mockResolvedValue('0001'),
    };
  }

  it('real OTP vendor: a listed number gets the vendor\'s code; anyone else a code of ours, sent nowhere, kept in the database for every later step', async () => {
    setEnv({ ...ON, OTP_PROVIDER_MODE: 'real', NODE_ENV: 'production' });
    const prisma = fakePrisma();
    const vendor = realVendor();
    const otp = new SafeListOtpProvider(vendor, asPrisma(prisma), ON);

    expect(await otp.sendOtp(`+91${LISTED_A}`, { purpose: 'job_seeker' })).toEqual({ requestId: 'real_1', resendAvailableAt: 'x', resendsLeft: 3 });

    const held = await otp.sendOtp(`+91${HELD}`, { purpose: 'job_seeker' });
    expect(vendor.sendOtp).toHaveBeenCalledTimes(1);
    expect(held.heldBySafetyList).toBe(true);
    expect(held.sentBy).toBeUndefined();
    expect(held.testModeCode).toMatch(/^\d{6}$/);
    expect(held.requestId).toMatch(/^wa_otp_/);
    expect(heldRows(prisma)).toEqual([expect.objectContaining({ channel: 'otp', heldReason: HELD_NOTE, subjectType: 'otp', subjectId: held.requestId })]);
    expect(JSON.stringify(heldRows(prisma))).not.toContain(held.testModeCode);
    // Only the code's HMAC is stored, in the shared database (any instance can check it).
    const session = prisma.otpSession.rows.get(held.requestId)!;
    expect(session.codeHash).toEqual(expect.any(String));
    expect(JSON.stringify(session)).not.toContain(held.testModeCode);

    // A fresh provider (another instance, or after a restart) checks it from the database.
    const otherInstance = new SafeListOtpProvider(realVendor(), asPrisma(prisma), ON);
    expect(await otherInstance.verifyOtp(held.requestId, held.testModeCode!)).toBe(true);
    expect(vendor.verifyOtp).not.toHaveBeenCalled();
    expect(await otp.isVerified(held.requestId, `+91${HELD}`, 'job_seeker')).toBe(true);
    expect(vendor.isVerified).not.toHaveBeenCalled();
    expect(await otp.getPurpose(held.requestId)).toBe('job_seeker');
    expect(await otp.consumeVerified(held.requestId, `+91${HELD}`, 'job_seeker')).toBe(true);
    expect(await otp.consumeVerified(held.requestId, `+91${HELD}`, 'job_seeker')).toBe(false);

    await otp.verifyOtp('real_1', '123456');
    expect(vendor.verifyOtp).toHaveBeenCalledWith('real_1', '123456');
  });

  it('real OTP vendor: a resend of a held code stays held, and a vendor request is never answered by us', async () => {
    setEnv({ ...ON, OTP_PROVIDER_MODE: 'real', NODE_ENV: 'production' });
    const prisma = fakePrisma();
    const vendor = realVendor();
    let now = new Date('2026-12-05T06:00:00Z');
    const otp = new SafeListOtpProvider(vendor, asPrisma(prisma), ON, () => now);
    const held = await otp.sendOtp(`+91${HELD}`, { purpose: 'job_seeker' });
    now = new Date(now.getTime() + 31_000);
    const again = await otp.sendOtp(`+91${HELD}`, { purpose: 'job_seeker', requestId: held.requestId });
    expect(again.requestId).toBe(held.requestId);
    expect(again.heldBySafetyList).toBe(true);
    expect(vendor.sendOtp).not.toHaveBeenCalled();
    expect(await otp.verifyOtp(held.requestId, held.testModeCode!)).toBe(false);
    expect(await otp.verifyOtp(held.requestId, again.testModeCode!)).toBe(true);
    await otp.sendOtp(`+91${LISTED_A}`, { purpose: 'job_seeker', requestId: 'real_1' });
    expect(vendor.sendOtp).toHaveBeenCalledWith(`+91${LISTED_A}`, { purpose: 'job_seeker', requestId: 'real_1' });
  });

  it('the screen shows a held code like test mode, on the test setup only, and never a code that went for real', () => {
    setEnv({ ...ON, OTP_PROVIDER_MODE: 'real', TELEPHONY_PROVIDER_MODE: 'telecmi', NODE_ENV: 'production' });
    expect(testModeFields({ testModeCode: '111222', heldBySafetyList: true })).toEqual({ testModeCode: '111222', testModeBanner: 'Test mode code: 111222' });
    expect(testModeFields({ testModeCode: '111222' })).toEqual({});
    expect(testModeFields({ testModeCode: '111222', heldBySafetyList: true }, { ...process.env, OTP_TEST_MODE: 'off' })).toEqual({});
    expect(testModeFields({ testModeCode: '111222', heldBySafetyList: true }, { ...process.env, LABOURA_SETUP: 'live' })).toEqual({});
    // Customer app: only with CUSTOMER_OTP_TEST_MODE=on.
    expect(customerTestModeFields('111222', process.env, true)).toEqual({});
    expect(customerTestModeFields('111222', { ...process.env, CUSTOMER_OTP_TEST_MODE: 'on' }, true)).toEqual({ testModeCode: '111222', testModeBanner: 'Test mode code: 111222' });
    expect(customerTestModeFields('111222', { ...process.env, CUSTOMER_OTP_TEST_MODE: 'on' }, false)).toEqual({});
  });

  it('real WhatsApp: a code to a held number is not sent, and comes back for the screen; a listed number gets it on WhatsApp', async () => {
    setEnv({ ...ON, WHATSAPP_PROVIDER_MODE: 'meta', TELEPHONY_PROVIDER_MODE: 'telecmi', NODE_ENV: 'production' });
    const prisma = fakePrisma();
    const meta = { sendTemplateMessage: jest.fn().mockResolvedValue({ messageId: 'wamid.9', status: 'sent', phone: '', templateName: '', timestamp: new Date() }) };
    const wa = new SafeListWhatsAppProvider(meta, asPrisma(prisma));
    const otp = new WhatsAppFirstOtpProvider(new MockOtpProvider(), wa, asPrisma(prisma));

    const held = await otp.sendOtp(`+91${HELD}`, { purpose: 'job_seeker' });
    expect(meta.sendTemplateMessage).not.toHaveBeenCalled();
    expect(held).toMatchObject({ sentBy: 'whatsapp', heldBySafetyList: true });
    expect(held.testModeCode).toMatch(/^\d{6}$/);
    expect(testModeFields(held)).toEqual({ testModeCode: held.testModeCode, testModeBanner: `Test mode code: ${held.testModeCode}` });
    expect(heldRows(prisma)[0]).toMatchObject({ template: 'verification_code', subjectType: 'otp', subjectId: held.requestId, variables: { code: '(not kept)' } });

    const real = await otp.sendOtp(`+91${LISTED_A}`, { purpose: 'job_seeker' });
    expect(meta.sendTemplateMessage).toHaveBeenCalledTimes(1);
    expect(real.heldBySafetyList).toBeUndefined();
    expect(real.testModeCode).toBeUndefined();
    expect(testModeFields(real)).toEqual({});
  });
});

describe('click-to-call (TeleCMI)', () => {
  function gate() {
    const prisma = fakePrisma();
    const inner = {
      handleInboundCall: jest.fn(),
      initiateOutboundCall: jest.fn().mockResolvedValue({ callId: 'req_1', status: 'initiated', recordingEnabled: true, consentAnnounced: true }),
      getCapacity: jest.fn().mockReturnValue({ concurrentChannels: 1, maxAgentsSupported: 1, vendor: 'telecmi' }),
      supportsThreeWayCalls: () => false,
    };
    return { prisma, inner, tel: new SafeListTelephonyProvider(inner, asPrisma(prisma), ON) };
  }

  it('checks only the person being called: an agent not on the list still calls a listed number', async () => {
    const { inner, tel, prisma } = gate();
    const res = await tel.initiateOutboundCall({ agentPhone: `+91${HELD_2}`, customerPhone: `+91${LISTED_A}`, metadata: { callRecordId: 'c1' } });
    expect(inner.initiateOutboundCall).toHaveBeenCalledTimes(1);
    expect(res.callId).toBe('req_1');
    expect(prisma.testOutboxMessage.create).not.toHaveBeenCalled();
  });

  it('a call to a number not on the list is not placed, looks started, and is kept on Test messages', async () => {
    const { inner, tel, prisma } = gate();
    const res = await tel.initiateOutboundCall({ agentPhone: `+91${LISTED_A}`, customerPhone: `+91${HELD}`, recordCall: true, metadata: { callRecordId: 'c2' } });
    expect(inner.initiateOutboundCall).not.toHaveBeenCalled();
    expect(res).toMatchObject({ status: 'initiated', heldBySafetyList: true, recordingEnabled: true });
    expect(res.callId).toMatch(/^held_/);
    expect(heldRows(prisma)).toEqual([expect.objectContaining({ channel: 'call', template: 'click_to_call', subjectType: 'call', subjectId: 'c2', heldReason: HELD_NOTE })]);
  });

  it('keeps the vendor\'s abilities (no 3-way call when the vendor has none)', () => {
    const { tel } = gate();
    expect(tel.supportsThreeWayCalls?.()).toBe(false);
    expect(tel.initiateThreeWayCall).toBeUndefined();
    expect(tel.getCapacity().vendor).toBe('telecmi');
  });

  it('a 3-way phone interview is placed only when both people are listed', async () => {
    const prisma = fakePrisma();
    const start = jest.fn().mockResolvedValue({ callId: 'tw_1', status: 'initiated', recordingEnabled: true, consentAnnounced: true });
    const tel = new SafeListTelephonyProvider(
      { handleInboundCall: jest.fn(), initiateOutboundCall: jest.fn(), getCapacity: jest.fn(), supportsThreeWayCalls: () => true, initiateThreeWayCall: start },
      asPrisma(prisma),
      ON,
    );
    await tel.initiateThreeWayCall!({ firstPhone: `+91${LISTED_A}`, secondPhone: `+91${LISTED_B}`, recordCall: true });
    expect(start).toHaveBeenCalledTimes(1);
    const held = await tel.initiateThreeWayCall!({ firstPhone: `+91${LISTED_A}`, secondPhone: `+91${HELD}`, recordCall: true });
    expect(start).toHaveBeenCalledTimes(1);
    expect(held.heldBySafetyList).toBe(true);
  });
});

describe('where the owner sees it', () => {
  it('GET /health says "Safety list on: N numbers" (only the count), and nothing when it is off', () => {
    const controller = new HealthController({} as HealthService);
    setEnv(ON);
    expect(controller.getHealth().safetyList).toBe('Safety list on: 2 numbers');
    setEnv({ LABOURA_SETUP: 'test' });
    expect(controller.getHealth()).not.toHaveProperty('safetyList');
  });

  it('the Test messages screen stays open with real vendors while the list is on, and marks held rows', async () => {
    const prisma = fakePrisma();
    prisma.testOutboxMessage.findMany
      .mockResolvedValueOnce([{ id: 'o1', createdAt: new Date('2026-12-05T06:00:00Z'), channel: 'whatsapp', template: 'interview_offer', recipientLast4: '0001', subjectType: 'job_seeker', subjectId: 'js-1', subjectCode: 'JS-00001', relatedType: null, relatedId: null, relatedCode: null, variables: {}, heldReason: HELD_NOTE }])
      .mockResolvedValueOnce([{ template: 'interview_offer' }]);
    const service = new TestOutboxService(asPrisma(prisma));
    const live = { ...ON, WHATSAPP_PROVIDER_MODE: 'meta', TELEPHONY_PROVIDER_MODE: 'telecmi', NODE_ENV: 'production' };
    expect(service.status(live)).toEqual({ enabled: true, safetyList: { on: true, numbers: 2 } });
    const list = await service.list({}, live, new Date('2026-12-05T07:00:00Z'));
    expect(list.safetyList).toEqual({ on: true, numbers: 2 });
    expect(list.rows[0]).toMatchObject({ held: HELD_NOTE });
    // Without the list a live vendor still closes the screen, as before.
    const off = { LABOURA_SETUP: 'test', WHATSAPP_PROVIDER_MODE: 'meta' };
    expect(service.status(off)).toEqual({ enabled: false, safetyList: { on: false, numbers: 0 } });
    await expect(service.list({}, off)).rejects.toThrow('Not found');
  });
});
