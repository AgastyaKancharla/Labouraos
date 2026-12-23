import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { createHmac } from 'crypto';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { FREE_TEXT_TEMPLATE, WHATSAPP_PROVIDER } from '../../common/whatsapp/whatsapp.interface';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { WhatsAppInboxClock } from '../whatsapp-inbox/whatsapp-inbox.clock';
import { NIGHT_REPLY_TEMPLATE_NAME, NIGHT_REPLY_TEXT } from './night-reply';

const APP_SECRET = 'whatsapp_app_secret_for_e2e_tests_32ch';
/** Thursday 4 March 2032, 22:00 IST (night), and the same day 11:00 IST (office). A year no other suite uses. */
const NIGHT = new Date('2032-03-04T16:30:00.000Z');
const OFFICE = new Date('2032-03-04T05:30:00.000Z');
const NEXT_NIGHT = new Date('2032-03-05T16:30:00.000Z');

class Clock {
  at = NIGHT;
  now() {
    return this.at;
  }
}

describe('night_reply: one plain message at night to a person who wrote to us', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let switches: RuntimeSwitchService;
  const clock = new Clock();
  const provider = new MockWhatsAppProvider();
  const stamp = String(Date.now());
  const phones: string[] = [];
  const seekerIds: string[] = [];
  let staffId = '';
  let n = 0;
  let wamid = 0;
  const newPhone = () => {
    const p = `+9178${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
    phones.push(p);
    return p;
  };
  const api = () => request(app.getHttpServer());
  const say = (phone: string, text = 'hello') => {
    const from = phone.replace('+', '');
    const raw = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: 'WABA', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '918000000000', phone_number_id: '1' }, contacts: [{ profile: { name: 'Night Person' }, wa_id: from }], messages: [{ from, id: `wamid.n${stamp}.${(wamid += 1)}`, timestamp: String(Math.floor(clock.now().getTime() / 1000)), type: 'text', text: { body: text } }] } }] }],
    });
    const sig = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    return api().post('/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(raw).expect(200);
  };
  const nightMessages = async (phone: string) => {
    const conv = await prisma.whatsAppConversation.findUnique({ where: { phone } });
    return conv ? prisma.whatsAppMessage.findMany({ where: { conversationId: conv.id, templateName: NIGHT_REPLY_TEMPLATE_NAME } }) : [];
  };
  async function seeker(): Promise<string> {
    const phone = newPhone();
    const s = await prisma.jobSeeker.create({ data: { code: `JS-N${stamp.slice(-5)}${n}`, name: 'Night Seeker', phone, minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', trades: { create: { trade: 'Cook', isPrimary: true } } } });
    seekerIds.push(s.id);
    return phone;
  }

  beforeAll(async () => {
    process.env.WHATSAPP_APP_SECRET = APP_SECRET;
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(WHATSAPP_PROVIDER).useValue(provider).overrideProvider(WhatsAppInboxClock).useValue(clock).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    switches = app.get(RuntimeSwitchService);
    const s = await prisma.staff.create({ data: { code: `NR-CEO-${stamp}`, name: 'Night CEO', email: `nr-${stamp}@laboura.local`, passwordHash: await bcrypt.hash('Night-Password-1', 4), role: 'ceo', status: 'active' } });
    staffId = s.id;
  }, 120000);

  afterAll(async () => {
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: ['night_reply', 'auto_messages'] } } });
    const convs = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convs.map((c) => c.id) } } });
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: staffId } });
    await prisma.staff.deleteMany({ where: { id: staffId } });
    await app.close();
  });

  const setSwitch = (key: string, value: string) => switches.set({ id: staffId, role: 'ceo' }, key, value, 'night reply test');

  it('switch off (the default): no night message', async () => {
    const phone = await seeker();
    await say(phone);
    expect(await nightMessages(phone)).toHaveLength(0);
  });

  it('switch on: ONE plain-text message with the hours, never a template, and a second message the same night gets none', async () => {
    await setSwitch('night_reply', 'on');
    const phone = await seeker();
    const before = provider.sentMessages.length;
    await say(phone);
    await say(phone, 'are you there?');
    const sent = await nightMessages(phone);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: 'auto', direction: 'out', sentByStaffId: null, body: NIGHT_REPLY_TEXT });
    expect(NIGHT_REPLY_TEXT).toMatch(/Mon.*Sat.*9 AM.*7 PM/);
    const goingOut = provider.sentMessages.slice(before);
    expect(goingOut).toHaveLength(1); // one send, and it went by the free-text path (not a template)
    expect(goingOut[0].templateName).toBe(FREE_TEXT_TEMPLATE);
  });

  it('the next night the same person gets one more', async () => {
    const phone = await seeker();
    await say(phone);
    clock.at = NEXT_NIGHT;
    await say(phone);
    expect(await nightMessages(phone)).toHaveLength(2);
    clock.at = NIGHT;
  });

  it('in office hours: none', async () => {
    clock.at = OFFICE;
    const phone = await seeker();
    await say(phone);
    expect(await nightMessages(phone)).toHaveLength(0);
    clock.at = NIGHT;
  });

  it('a brand-new number is greeted by the details bot, not the night message', async () => {
    const phone = newPhone();
    await say(phone);
    expect(await nightMessages(phone)).toHaveLength(0);
  });

  it('automatic messages switched off: none', async () => {
    await setSwitch('auto_messages', 'off');
    const phone = await seeker();
    await say(phone);
    expect(await nightMessages(phone)).toHaveLength(0);
    await setSwitch('auto_messages', 'on');
  });
});
