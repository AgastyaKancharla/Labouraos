import { NotFoundException } from '@nestjs/common';
import { ROLES_METADATA_KEY } from '../../common/rbac/roles.decorator';
import { MessagingService } from './messaging.service';
import { TEST_OUTBOX_KEEP_MS, TestOutboxService, recordTestOutbox, testOutboxEnabled } from './test-outbox';
import { TestOutboxController } from './test-outbox.controller';

/**
 * Test outbox (4 Dec 2026): pretend-sent messages are kept (with their links) only on the test
 * setup with every vendor pretend; a live system never stores a message body or link.
 */
const TEST_ENV = { LABOURA_SETUP: 'test', OTP_TEST_MODE: 'on', NODE_ENV: 'test' } as NodeJS.ProcessEnv;
const MODE_KEYS = ['LABOURA_SETUP', 'OTP_TEST_MODE', 'OTP_PROVIDER_MODE', 'SMS_PROVIDER_MODE', 'WHATSAPP_PROVIDER_MODE', 'PAYMENT_PROVIDER_MODE', 'TELEPHONY_PROVIDER_MODE'];

function fakePrisma() {
  let n = 0;
  return {
    messageLog: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: `m${++n}`, ...data })),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({
        id: where.id, channel: 'whatsapp', template: 'interview_result_request', subjectType: 'business', subjectId: 'bz-1', ...data,
      })),
    },
    testOutboxMessage: { create: jest.fn().mockResolvedValue({}), deleteMany: jest.fn().mockResolvedValue({ count: 0 }), findMany: jest.fn() },
    business: { findUnique: jest.fn().mockResolvedValue({ code: 'BZ-00007' }) },
    interview: { findUnique: jest.fn().mockResolvedValue({ code: 'IV-00003' }) },
    jobSeeker: { findUnique: jest.fn() },
    referral: { findUnique: jest.fn() },
    vacancy: { findUnique: jest.fn() },
    placement: { findUnique: jest.fn() },
    contactBlock: { findMany: jest.fn().mockResolvedValue([]) },
  };
}

describe('Test outbox', () => {
  const saved: Record<string, string | undefined> = {};
  beforeAll(() => {
    for (const key of MODE_KEYS) saved[key] = process.env[key];
  });
  afterEach(() => {
    for (const key of MODE_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
  const setEnv = (env: Record<string, string | undefined>) => {
    for (const key of MODE_KEYS) delete process.env[key];
    for (const [key, value] of Object.entries(env)) if (value !== undefined) process.env[key] = value;
  };

  it('is on only with the test-mode link rule (test setup, OTP test mode, no live vendor)', () => {
    expect(testOutboxEnabled(TEST_ENV)).toBe(true);
    expect(testOutboxEnabled({ ...TEST_ENV, WHATSAPP_PROVIDER_MODE: 'real' })).toBe(false);
    expect(testOutboxEnabled({ ...TEST_ENV, SMS_PROVIDER_MODE: 'real' })).toBe(false);
    expect(testOutboxEnabled({ ...TEST_ENV, LABOURA_SETUP: undefined })).toBe(false);
    expect(testOutboxEnabled({ ...TEST_ENV, LABOURA_SETUP: 'live' })).toBe(false);
  });

  function messagingWith(prisma: ReturnType<typeof fakePrisma>) {
    const wa = { sendTemplateMessage: jest.fn().mockResolvedValue({ messageId: 'wamid.1', status: 'sent' }) };
    const sms = { sendTemplate: jest.fn().mockResolvedValue({ messageId: 'sms.1', status: 'sent' }) };
    return new MessagingService(prisma as never, wa as never, sms as never);
  }
  const ownerMessage = {
    channel: 'whatsapp' as const, template: 'interview_result_request', subjectType: 'interview', subjectId: 'iv-1',
    relatedType: 'interview', relatedId: 'iv-1', recipientPhone: '+919800001234',
    variables: { link: 'https://app.laboura.example/p/result/tok', interviewTime: '4 Dec 2026, 5:30 pm' },
  };

  it('keeps each pretend-sent message in test mode: template, last 4 digits, record codes, variables with the link', async () => {
    setEnv({ LABOURA_SETUP: 'test', OTP_TEST_MODE: 'on' });
    const prisma = fakePrisma();
    await messagingWith(prisma).send(ownerMessage);
    expect(prisma.testOutboxMessage.create).toHaveBeenCalledTimes(1);
    const data = prisma.testOutboxMessage.create.mock.calls[0][0].data;
    expect(data).toEqual(expect.objectContaining({
      channel: 'whatsapp', template: 'interview_result_request', recipientLast4: '1234',
      relatedType: 'interview', relatedId: 'iv-1', relatedCode: 'IV-00003',
      variables: { link: 'https://app.laboura.example/p/result/tok', interviewTime: '4 Dec 2026, 5:30 pm' },
    }));
    expect(JSON.stringify(data)).not.toContain('9800001234');
  });

  it('writes nothing when a vendor is real or the setup is not the test setup (no bodies or links stored live)', async () => {
    for (const env of [
      { LABOURA_SETUP: 'test', OTP_TEST_MODE: 'on', WHATSAPP_PROVIDER_MODE: 'real' },
      { LABOURA_SETUP: 'test', OTP_TEST_MODE: 'on', SMS_PROVIDER_MODE: 'real' },
      { OTP_TEST_MODE: 'on' },
      { LABOURA_SETUP: 'live', OTP_TEST_MODE: 'on' },
    ]) {
      setEnv(env);
      const prisma = fakePrisma();
      await messagingWith(prisma).send(ownerMessage);
      await messagingWith(prisma).send({ ...ownerMessage, channel: 'sms' });
      expect(prisma.messageLog.create).toHaveBeenCalled();
      expect(prisma.testOutboxMessage.create).not.toHaveBeenCalled();
      expect(prisma.testOutboxMessage.deleteMany).not.toHaveBeenCalled();
    }
  });

  it('deletes rows older than 7 days on write, and never fails the send', async () => {
    const prisma = fakePrisma();
    const now = new Date('2026-12-04T10:00:00.000Z');
    await recordTestOutbox(prisma as never, ownerMessage, '+919800001234', now, TEST_ENV);
    expect(prisma.testOutboxMessage.deleteMany).toHaveBeenCalledWith({ where: { createdAt: { lt: new Date(now.getTime() - TEST_OUTBOX_KEEP_MS) } } });
    prisma.testOutboxMessage.create.mockRejectedValueOnce(new Error('db down'));
    await expect(recordTestOutbox(prisma as never, ownerMessage, null, now, TEST_ENV)).resolves.toBeUndefined();
  });

  it('the list is 404 when not in test mode, only the last 7 days, newest first with filters and the links of each row', async () => {
    const prisma = fakePrisma();
    const service = new TestOutboxService(prisma as never);
    await expect(service.list({}, { LABOURA_SETUP: 'live' } as NodeJS.ProcessEnv)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.testOutboxMessage.findMany).not.toHaveBeenCalled();
    prisma.testOutboxMessage.findMany
      .mockResolvedValueOnce([{
        id: 'o1', createdAt: new Date('2026-12-04T10:00:00.000Z'), channel: 'whatsapp', template: 'interview_result_request', recipientLast4: '1234',
        subjectType: 'business', subjectId: 'bz-1', subjectCode: 'BZ-00007', relatedType: 'interview', relatedId: 'iv-1', relatedCode: 'IV-00003',
        variables: { link: 'https://app.laboura.example/p/result/tok', interviewTime: '5:30 pm' },
      }])
      .mockResolvedValueOnce([{ template: 'interview_result_request' }]);
    const listedAt = new Date('2026-12-04T12:00:00.000Z');
    const answer = await service.list({ template: 'interview_result_request', code: 'IV-00003' }, TEST_ENV, listedAt);
    expect(prisma.testOutboxMessage.findMany.mock.calls[0][0]).toEqual(expect.objectContaining({
      orderBy: { createdAt: 'desc' },
      where: {
        createdAt: { gte: new Date(listedAt.getTime() - TEST_OUTBOX_KEEP_MS) },
        template: 'interview_result_request',
        OR: [{ subjectCode: { contains: 'IV-00003', mode: 'insensitive' } }, { relatedCode: { contains: 'IV-00003', mode: 'insensitive' } }],
      },
    }));
    expect(answer.templates).toEqual(['interview_result_request']);
    expect(answer.rows[0].links).toEqual([{ name: 'link', url: 'https://app.laboura.example/p/result/tok' }]);
    expect(answer.rows[0].related).toEqual({ type: 'interview', id: 'iv-1', code: 'IV-00003' });
  });

  it('is CEO only', () => {
    expect(Reflect.getMetadata(ROLES_METADATA_KEY, TestOutboxController)).toEqual(['ceo']);
  });
});
