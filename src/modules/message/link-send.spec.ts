import { randomUUID } from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { WhatsAppMessageResult, WhatsAppProvider } from '../../common/whatsapp/whatsapp.interface';
import { whyNotSent } from './link-not-sent';
import { linkChannel } from './link-channel';
import { MessagingService } from './messaging.service';
import { SmsProvider } from './sms.provider';

/** Links that must reach the person (owner, 28 Dec 2026): the Rs 99 stand-in, and no pretend SMS while SMS is off. */
describe('Link sends: the Rs 99 stand-in and SMS off', () => {
  type Row = Record<string, unknown> & { id: string };
  let rows: Row[];
  let refuse: Record<string, string>;
  let tried: Array<{ template: string; link?: string }>;
  const savedMode = process.env.SMS_PROVIDER_MODE;

  const prisma = {
    messageLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), ...data } as Row;
        rows.push(row);
        return { ...row };
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = rows.find((r) => r.id === where.id)!;
        Object.assign(row, data);
        return { ...row };
      },
      findUnique: async ({ where }: { where: { id: string } }) => rows.find((r) => r.id === where.id) ?? null,
    },
  } as unknown as PrismaService;
  const whatsapp: WhatsAppProvider = {
    async sendTemplateMessage(phone: string, templateName: string, params: Record<string, string>): Promise<WhatsAppMessageResult> {
      tried.push({ template: templateName, link: params.link });
      const code = refuse[templateName];
      return { messageId: code ? '' : `wamid.${randomUUID()}`, status: code ? 'failed' : 'sent', phone, templateName, timestamp: new Date(), ...(code ? { errorCode: code } : {}) };
    },
  };
  const sms: SmsProvider = { sendTemplate: jest.fn(async () => ({ messageId: '', status: 'failed' as const })) };
  const switches = { isOn: async () => true } as unknown as RuntimeSwitchService;
  const messaging = () => new MessagingService(prisma, whatsapp, sms, undefined, switches);
  const input = { template: 'first_payment_link', subjectType: 'test', subjectId: 's1', recipientPhone: '+919600000000', variables: { link: 'https://x.test/p/99' }, contactAttempt: false };

  beforeEach(() => {
    rows = [];
    refuse = {};
    tried = [];
    process.env.SMS_PROVIDER_MODE = 'off';
    jest.clearAllMocks();
  });
  afterAll(() => {
    if (savedMode === undefined) delete process.env.SMS_PROVIDER_MODE;
    else process.env.SMS_PROVIDER_MODE = savedMode;
  });

  it.each(['132000', '132001', '132015', '132016'])('Meta refuses first_payment_link with %s: the same link goes once as consent_link', async (code) => {
    refuse = { first_payment_link: code };
    const result = await messaging().sendPreferWhatsApp(input);
    expect(result.channel).toBe('whatsapp');
    expect(tried).toEqual([{ template: 'first_payment_link', link: 'https://x.test/p/99' }, { template: 'consent_link', link: 'https://x.test/p/99' }]);
    expect(rows.map((r) => [r.template, r.status])).toEqual([['first_payment_link', 'failed'], ['consent_link', 'sent']]);
    expect(result.id).toBe(rows[1].id);
  });

  describe('the new link messages (28 Dec 2026): only an approved template ever goes to Meta', () => {
    const saved = process.env.WHATSAPP_APPROVED_TEMPLATES;
    afterAll(() => {
      if (saved === undefined) delete process.env.WHATSAPP_APPROVED_TEMPLATES;
      else process.env.WHATSAPP_APPROVED_TEMPLATES = saved;
    });
    const cases = [['js_pay_first', 'consent_link'], ['js_pay_full', 'consent_link'], ['js_consent_link', 'consent_link'], ['js_pay_balance', 'payment_request'], ['biz_pay_link', 'payment_request']] as const;

    it.each(cases)('%s not approved yet: the old approved %s goes, and the log says so', async (name, old) => {
      process.env.WHATSAPP_APPROVED_TEMPLATES = '';
      const result = await messaging().sendPreferWhatsApp({ ...input, template: name });
      expect(result.channel).toBe('whatsapp');
      expect(tried.map((t) => t.template)).toEqual([old]);
      expect(rows.map((r) => [r.template, r.status])).toEqual([[old, 'sent']]);
    });

    it.each(cases)('%s once listed as approved: it goes as itself, not as %s', async (name) => {
      process.env.WHATSAPP_APPROVED_TEMPLATES = name;
      await messaging().sendPreferWhatsApp({ ...input, template: name });
      expect(tried.map((t) => t.template)).toEqual([name]);
      expect(rows.map((r) => [r.template, r.status])).toEqual([[name, 'sent']]);
    });
  });

  it('once Meta has approved it there is no retry', async () => {
    await messaging().sendPreferWhatsApp(input);
    expect(tried.map((t) => t.template)).toEqual(['first_payment_link']);
  });

  it('retries once only, and says the code when the stand-in is refused too', async () => {
    refuse = { first_payment_link: '132001', consent_link: '132001' };
    const result = await messaging().sendPreferWhatsApp(input);
    expect(tried).toHaveLength(2);
    expect(result).toMatchObject({ channel: null, status: 'failed', errorCode: '132001' });
    expect(whyNotSent(result)).toEqual({ notSentReason: 'meta_refused', metaCode: '132001', reason: 'sms_off' });
  });

  it('SMS off: no SMS is tried or logged, and the WhatsApp code comes back', async () => {
    refuse = { consent_link: '131026' };
    const result = await messaging().sendPreferWhatsApp({ ...input, template: 'consent_link' });
    expect(result).toMatchObject({ channel: null, errorCode: '131026' });
    expect(sms.sendTemplate).not.toHaveBeenCalled();
    expect(rows.map((r) => r.channel)).toEqual(['whatsapp']);
    expect(whyNotSent(result)).toEqual({ notSentReason: 'no_whatsapp', reason: 'not_on_whatsapp' });
  });

  it('SMS off: "Send by SMS" is refused, not pretended', async () => {
    await expect(messaging().sendBySms(input)).rejects.toMatchObject({ status: 409 });
    expect(() => linkChannel('sms')).toThrow();
    expect(linkChannel('whatsapp')).toBe('whatsapp');
    expect(rows).toEqual([]);
  });

  it('names a closed window and a block', () => {
    expect(whyNotSent({ channel: null, errorCode: '131047' })).toEqual({ notSentReason: 'window_closed', reason: 'window_closed' });
    expect(whyNotSent({ channel: null, status: 'blocked' })).toEqual({ notSentReason: 'blocked', reason: 'blocked' });
    expect(whyNotSent({ channel: 'whatsapp' })).toEqual({});
  });
});
