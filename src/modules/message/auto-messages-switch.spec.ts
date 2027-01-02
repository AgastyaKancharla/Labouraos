import { randomUUID } from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { WhatsAppMessageResult, WhatsAppProvider } from '../../common/whatsapp/whatsapp.interface';
import { AUTOMATIC_TEMPLATES, MessagingService } from './messaging.service';
import { SmsProvider } from './sms.provider';

class FakeWhatsApp implements WhatsAppProvider {
  templates: string[] = [];
  async sendTemplateMessage(phone: string, templateName: string): Promise<WhatsAppMessageResult> {
    this.templates.push(templateName);
    return { messageId: `wamid.${randomUUID()}`, status: 'sent', phone, templateName, timestamp: new Date() };
  }
  async sendTextMessage(phone: string): Promise<WhatsAppMessageResult> {
    return { messageId: `wamid.${randomUUID()}`, status: 'sent', phone, templateName: 'text', timestamp: new Date() };
  }
}
class FakeSms implements SmsProvider {
  sent = 0;
  async sendTemplate() {
    this.sent += 1;
    return { messageId: `sms.${randomUUID()}`, status: 'sent' as const };
  }
}

describe('Automatic messages switch (auto_messages, owner 22 Dec 2026)', () => {
  let prisma: PrismaService;
  let wa: FakeWhatsApp;
  let sms: FakeSms;
  let on = true;
  let messaging: MessagingService;
  const subjectIds: string[] = [];
  const switches = { isOn: async (key: string) => (key === 'auto_messages' ? on : true) } as unknown as RuntimeSwitchService;

  function person() {
    const subjectId = randomUUID();
    subjectIds.push(subjectId);
    return { subjectType: 'job_seeker', subjectId, recipientPhone: `+9196${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}` };
  }

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
  });
  beforeEach(() => {
    wa = new FakeWhatsApp();
    sms = new FakeSms();
    on = true;
    messaging = new MessagingService(prisma, wa, sms, undefined, switches);
  });
  afterAll(async () => {
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: subjectIds } } });
    await prisma.$disconnect();
  });

  it('sends a missed-call reply while the switch is on', async () => {
    const result = await messaging.sendPreferWhatsApp({ ...person(), template: 'missed_call_thanks', contactAttempt: false });
    expect(result.status).toBe('sent');
    expect(wa.templates).toContain('missed_call_thanks');
  });

  it.each(['missed_call_thanks', 'missed_call_closed', 'registration_stopped', 'payment_stuck', 'future_follow_up'])(
    'stops %s when the switch is off: one blocked row, nothing goes out on WhatsApp or SMS',
    async (template) => {
      on = false;
      const p = person();
      const result = await messaging.sendPreferWhatsApp({ ...p, template, contactAttempt: false });
      expect(result.status).toBe('blocked');
      expect(result.channel).toBeNull();
      expect(wa.templates).toHaveLength(0);
      expect(sms.sent).toBe(0);
      const rows = await prisma.messageLog.findMany({ where: { subjectId: p.subjectId } });
      expect(rows.map((r) => r.status)).toEqual(['blocked']);
    },
  );

  it('2 Jan 2027: while Meta says we send too much, only what people press a button for is tried', async () => {
    const mode = process.env.SMS_PROVIDER_MODE;
    process.env.SMS_PROVIDER_MODE = 'off';
    // A year ahead, so no other test's messages are near.
    const now = new Date(Date.now() + 400 * 24 * 3600_000);
    const stopped = person();
    const row = await prisma.messageLog.create({ data: { channel: 'whatsapp', template: 'consent_link', subjectType: 'job_seeker', subjectId: stopped.subjectId, status: 'failed', errorCode: '130429', createdAt: now } });
    try {
      const p = person();
      expect(await messaging.sendPreferWhatsApp({ ...p, template: 'registration_successful', contactAttempt: false }, now)).toMatchObject({ status: 'failed', errorCode: '130429', id: null });
      expect(await prisma.messageLog.count({ where: { subjectId: p.subjectId } })).toBe(0);
      expect((await messaging.sendPreferWhatsApp({ ...person(), template: 'payment_receipt', contactAttempt: false }, now)).status).toBe('sent');
      const later = new Date(now.getTime() + 16 * 60_000);
      expect((await messaging.sendPreferWhatsApp({ ...person(), template: 'registration_successful', contactAttempt: false }, later)).status).toBe('sent');
    } finally {
      if (mode === undefined) delete process.env.SMS_PROVIDER_MODE;
      else process.env.SMS_PROVIDER_MODE = mode;
      await prisma.messageLog.delete({ where: { id: row.id } });
    }
  });

  it('stops "we tried to call you" on both channels when the switch is off', async () => {
    on = false;
    const p = person();
    const { sms: s, whatsapp } = await messaging.sendBoth({ ...p, template: 'call_attempt_notice' });
    expect(s.status).toBe('blocked');
    expect(whatsapp.status).toBe('blocked');
    expect(wa.templates).toHaveLength(0);
    expect(sms.sent).toBe(0);
  });

  it.each(['payment_receipt', 'registration_successful', 'guarantee_started', 'interview_offer', 'consent_link', 'verification_code'])(
    'still sends %s with the switch off',
    async (template) => {
      on = false;
      expect(AUTOMATIC_TEMPLATES.has(template)).toBe(false);
      const result = await messaging.sendPreferWhatsApp({ ...person(), template, contactAttempt: false });
      expect(result.status).toBe('sent');
    },
  );

  it('an agent reply is never stopped', async () => {
    on = false;
    const result = await messaging.sendPreferWhatsApp({ ...person(), template: 'missed_call_thanks', agentReply: true, contactAttempt: false });
    expect(result.status).toBe('sent');
  });
});
