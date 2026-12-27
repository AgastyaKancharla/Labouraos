import { randomUUID } from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { WhatsAppMessageResult, WhatsAppProvider } from '../../common/whatsapp/whatsapp.interface';
import { MessagingService } from './messaging.service';
import { SmsProvider } from './sms.provider';

class FakeWhatsApp implements WhatsAppProvider {
  templates: string[] = [];
  texts: Array<{ phone: string; text: string }> = [];
  async sendTemplateMessage(phone: string, templateName: string): Promise<WhatsAppMessageResult> {
    this.templates.push(templateName);
    return { messageId: `wamid.${randomUUID()}`, status: 'sent', phone, templateName, timestamp: new Date() };
  }
  async sendTextMessage(phone: string, text: string): Promise<WhatsAppMessageResult> {
    this.texts.push({ phone, text });
    return { messageId: `wamid.${randomUUID()}`, status: 'sent', phone, templateName: 'text', timestamp: new Date() };
  }
}

class FakeSms implements SmsProvider {
  async sendTemplate() {
    return { messageId: `sms.${randomUUID()}`, status: 'failed' as const };
  }
}

describe('Links go as a chat message (switch link_chat_only, owner 22 Dec 2026)', () => {
  let prisma: PrismaService;
  let wa: FakeWhatsApp;
  let on = true;
  let messaging: MessagingService;
  const subjectIds: string[] = [];
  const phones: string[] = [];
  const switches = { isOn: async (key: string) => key === 'link_chat_only' && on } as unknown as RuntimeSwitchService;

  function person() {
    const subjectId = randomUUID();
    subjectIds.push(subjectId);
    const phone = `+9196${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    phones.push(phone);
    return { subjectType: 'business', subjectId, recipientPhone: phone };
  }

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
  });
  beforeEach(() => {
    wa = new FakeWhatsApp();
    on = true;
    messaging = new MessagingService(prisma, wa, new FakeSms(), undefined, switches);
  });
  afterAll(async () => {
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: subjectIds } } });
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: phones } } });
    await prisma.$disconnect();
  });

  async function chat(phone: string, lastInboundAt: Date | null) {
    await prisma.whatsAppConversation.create({ data: { phone, lastInboundAt } });
  }

  it('sends the registration link as a chat message when the person wrote in the last 24 hours', async () => {
    const p = person();
    await chat(p.recipientPhone, new Date(Date.now() - 2 * 3600 * 1000));
    const result = await messaging.sendPreferWhatsApp({ ...p, template: 'consent_link', variables: { link: 'https://x.test/p/abc' } });
    expect(result.channel).toBe('whatsapp');
    expect(wa.templates).toEqual([]);
    expect(wa.texts).toHaveLength(1);
    expect(wa.texts[0].text).toContain('https://x.test/p/abc');
  });

  it('sends the payment link as a chat message too', async () => {
    const p = person();
    await chat(p.recipientPhone, new Date());
    await messaging.sendPreferWhatsApp({ ...p, template: 'payment_request', variables: { link: 'https://x.test/p/pay/1', amount: '499', payeeName: 'Laboura' } });
    expect(wa.templates).toEqual([]);
    expect(wa.texts[0].text).toContain('https://x.test/p/pay/1');
  });

  it('sends the approved template when the 24 hours have passed', async () => {
    const p = person();
    await chat(p.recipientPhone, new Date(Date.now() - 30 * 3600 * 1000));
    const result = await messaging.sendPreferWhatsApp({ ...p, template: 'consent_link', variables: { link: 'https://x.test/p/abc' } });
    expect(result.channel).toBe('whatsapp');
    expect(wa.templates).toEqual(['consent_link']);
    expect(wa.texts).toEqual([]);
    const row = await prisma.messageLog.findFirst({ where: { subjectId: p.subjectId, channel: 'whatsapp' } });
    expect(row?.status).toBe('sent');
    expect(row?.errorCode).toBeNull();
  });

  it('sends the template when the person never wrote to us', async () => {
    const p = person();
    await messaging.sendPreferWhatsApp({ ...p, template: 'agreement_link', variables: { link: 'https://x.test/p/a' } });
    expect(wa.templates).toEqual(['agreement_link']);
    expect(wa.texts).toEqual([]);
  });

  it('keeps Meta\'s id for a chat message, so it gets its ticks', async () => {
    const p = person();
    await chat(p.recipientPhone, new Date());
    await messaging.sendPreferWhatsApp({ ...p, template: 'consent_link', variables: { link: 'https://x.test/p/abc' } });
    const row = await prisma.messageLog.findFirst({ where: { subjectId: p.subjectId, channel: 'whatsapp' } });
    expect(row?.providerMessageId).toMatch(/^wamid\./);
  });

  it('falls back to the template when the chat message is refused', async () => {
    const p = person();
    await chat(p.recipientPhone, new Date());
    wa.sendTextMessage = async (phone: string) => ({ messageId: '', status: 'failed', phone, templateName: 'text', timestamp: new Date() });
    const result = await messaging.sendPreferWhatsApp({ ...p, template: 'consent_link', variables: { link: 'https://x.test/p/abc' } });
    expect(result.channel).toBe('whatsapp');
    expect(wa.templates).toEqual(['consent_link']);
  });

  it('leaves other messages as templates', async () => {
    const p = person();
    await messaging.sendPreferWhatsApp({ ...p, template: 'payment_receipt', variables: { link: 'https://x.test/r' } });
    expect(wa.templates).toEqual(['payment_receipt']);
  });

  it('with the switch off, a link goes as a template like before', async () => {
    on = false;
    const p = person();
    await messaging.sendPreferWhatsApp({ ...p, template: 'consent_link', variables: { link: 'https://x.test/p/abc' } });
    expect(wa.templates).toEqual(['consent_link']);
  });
});
