import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { createHmac } from 'crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WHATSAPP_PROVIDER, WhatsAppMessageResult } from '../../common/whatsapp/whatsapp.interface';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { WhatsAppInboxClock } from '../whatsapp-inbox/whatsapp-inbox.clock';
import { MessageClock } from './message-clock';
import { liveKeyOf, phoneHash } from '../call/contact-block';
import { MessageHealthService } from './message-health.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';

const TELEPHONY_SECRET = 'ci_telephony_webhook_secret_32_characters';
const TELECMI_KEY = 'telecmi_webhook_key_for_tests_32_chars_x';
const APP_SECRET = 'whatsapp_app_secret_for_missed_call_32c';
/** Wednesday 3 March 2027, 11:00 IST: the office is open. */
const WEDNESDAY_11 = new Date('2027-03-03T05:30:00.000Z');
/** Sunday 7 March 2027, 11:00 IST: closed. */
const SUNDAY_11 = new Date('2027-03-07T05:30:00.000Z');
const HOUR = 3_600_000;

class FrozenClock {
  at = WEDNESDAY_11;
  now(): Date {
    return this.at;
  }
}

class SwitchableWhatsApp extends MockWhatsAppProvider {
  fail = false;
  async sendTemplateMessage(phone: string, templateName: string, params: Record<string, string>): Promise<WhatsAppMessageResult> {
    if (this.fail) return { messageId: '', status: 'failed', phone, templateName, error: 'Template not approved yet', errorCode: '132001', timestamp: new Date() };
    return super.sendTemplateMessage(phone, templateName, params);
  }
}

describe('Missed-call WhatsApp message (owner, 16 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const clock = new FrozenClock();
  const provider = new SwitchableWhatsApp();
  const stamp = String(Date.now());
  const seekerIds: string[] = [];
  const numbers: string[] = [];
  let n = 0;
  /** Ten digits, then +91 form. */
  const newNumber = () => {
    const ten = `73${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
    numbers.push(`+91${ten}`);
    return { ten, phone: `+91${ten}` };
  };
  let callNo = 0;
  const api = () => request(app.getHttpServer());

  /** The generic phone-system webhook (exotel style, signed). */
  async function missedCallGeneric(phone: string, callId = `call_mc_${stamp}_${(callNo += 1)}`) {
    const raw = JSON.stringify({ CallSid: callId, From: phone, To: '18001234567' });
    const sig = createHmac('sha256', TELEPHONY_SECRET).update(raw).digest('hex');
    const res = await api().post('/telephony/inbound').set('x-telephony-signature', sig).set('content-type', 'application/json').send(raw).expect(201);
    return { callId, body: res.body as { isDuplicate: boolean; callbackTaskId: string } };
  }

  /** TeleCMI's missed-incoming report (the live phone system). */
  async function missedCallTeleCmi(ten: string, uuid = `mc${stamp}${(callNo += 1)}`) {
    const res = await api()
      .post('/telephony/webhook/telecmi')
      .query({ key: TELECMI_KEY })
      .send({ appid: 1111113, type: 'cdr', direction: 'inbound', cmiuuid: uuid, status: 'missed', from: Number(ten), time: Date.now(), waitedsec: 20 })
      .expect(201);
    return { callId: `telecmi:${uuid}`, body: res.body as { duplicate: boolean; callbackTaskId: string } };
  }

  const templatesTo = (phone: string) => provider.sentMessages.filter((m) => m.phone === phone).map((m) => m.templateName);
  const task = (callId: string) => prisma.callbackTask.findUniqueOrThrow({ where: { callId } });

  beforeAll(async () => {
    // The old form bot is off since 30 Dec 2026 (switch old_form_bot, default off): its flow stays tested until it is removed.
    const isOn = RuntimeSwitchService.prototype.isOn;
    jest.spyOn(RuntimeSwitchService.prototype, 'isOn').mockImplementation(function (this: RuntimeSwitchService, key: string) {
      return key === 'old_form_bot' ? Promise.resolve(true) : isOn.call(this, key);
    });
    process.env.TELEPHONY_WEBHOOK_SECRET = TELEPHONY_SECRET;
    process.env.TELECMI_WEBHOOK_KEY = TELECMI_KEY;
    process.env.TELECMI_APP_ID = '1111113';
    process.env.WHATSAPP_APP_SECRET = APP_SECRET;
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WHATSAPP_PROVIDER)
      .useValue(provider)
      .overrideProvider(MessageClock)
      .useValue(clock)
      .overrideProvider(WhatsAppInboxClock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
  }, 120000);

  afterAll(async () => {
    const convs = await prisma.whatsAppConversation.findMany({ where: { phone: { in: numbers } }, select: { id: true } });
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: convs.map((c) => c.id) } } });
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: numbers } } });
    await prisma.callbackTask.deleteMany({ where: { phone: { in: numbers } } });
    await prisma.contactBlock.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.messageLog.deleteMany({ where: { OR: [{ subjectId: { in: seekerIds } }, { template: { in: ['missed_call_thanks', 'missed_call_closed'] }, createdAt: { gte: new Date(Date.now() - 3600_000) } }] } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await app.close();
  });

  it('office open: the caller gets missed_call_thanks right away, and the missed call is saved exactly as before', async () => {
    clock.at = WEDNESDAY_11;
    const { phone, ten } = newNumber();
    void ten;
    const { callId, body } = await missedCallGeneric(phone);
    expect(body.isDuplicate).toBe(false);
    expect(templatesTo(phone)).toEqual(['missed_call_thanks']);
    const saved = await task(callId);
    expect(saved).toMatchObject({ phone, status: expect.stringMatching(/^(pending|assigned)$/) }); // handed out at once when an agent is logged in (17 Dec 2026)
    expect(saved.missedCallMessageAt?.toISOString()).toBe(WEDNESDAY_11.toISOString());
    const log = await prisma.messageLog.findFirstOrThrow({ where: { relatedType: 'callback_task', relatedId: saved.id } });
    expect(log).toMatchObject({ channel: 'whatsapp', template: 'missed_call_thanks', status: 'sent', subjectType: 'callback_task' });
    // Not the "we tried to call you" notice of the hit rule.
    expect(await prisma.contactAttempt.count({ where: { messageLogId: log.id } })).toBe(0);
  });

  it('MISSED_CALL_MESSAGE=off: no automatic template, the missed call and its callback task are saved as before; back ON it sends again', async () => {
    clock.at = WEDNESDAY_11;
    process.env.MISSED_CALL_MESSAGE = 'off';
    try {
      const { phone } = newNumber();
      const { callId, body } = await missedCallGeneric(phone);
      expect(body.isDuplicate).toBe(false);
      expect(templatesTo(phone)).toEqual([]);
      const saved = await task(callId);
      expect(saved).toMatchObject({ phone, status: expect.stringMatching(/^(pending|assigned)$/), missedCallMessageAt: null });
      expect(await prisma.messageLog.count({ where: { relatedType: 'callback_task', relatedId: saved.id } })).toBe(0);
      process.env.MISSED_CALL_MESSAGE = 'on';
      const other = newNumber();
      await missedCallGeneric(other.phone);
      expect(templatesTo(other.phone)).toEqual(['missed_call_thanks']);
    } finally {
      delete process.env.MISSED_CALL_MESSAGE;
    }
  });

  it('message health counts today\'s sent and failed WhatsApp messages, the top Meta code and the last failure; counts only', async () => {
    clock.at = new Date(); // "today" is the real day the rows are written on
    const health = app.get(MessageHealthService);
    const before = await health.today();
    const base = { channel: 'whatsapp', template: 'missed_call_thanks', subjectType: 'callback_task', subjectId: `health-${stamp}`, relatedType: 'callback_task' };
    await prisma.messageLog.createMany({
      data: [
        { ...base, status: 'sent' },
        { ...base, status: 'delivered' },
        { ...base, status: 'failed', errorCode: '131048', failedAt: new Date() },
        { ...base, status: 'failed', errorCode: '131048', failedAt: new Date() },
        { ...base, status: 'failed', errorCode: '132001', failedAt: new Date() },
      ],
    });
    const after = await health.today();
    expect(after.sent - before.sent).toBe(2);
    expect(after.failed - before.failed).toBe(3);
    expect(after.lastFailureAt).not.toBeNull();
    expect(after.missedCallMessageOn).toBe(true);
    expect(Object.keys(after).sort()).toEqual(['failed', 'lastFailureAt', 'missedCallMessageOn', 'sent', 'since', 'topFailureCode', 'topFailureLine']);
    expect(JSON.stringify(after)).not.toMatch(/phone|\+91|rupee|amount|paise|fee/i);
    await prisma.messageLog.deleteMany({ where: { subjectId: `health-${stamp}` } });
  });

  it('closed (Sunday, and Saturday after 7 PM): the caller gets missed_call_closed, even at night', async () => {
    clock.at = SUNDAY_11;
    const sunday = newNumber();
    await missedCallGeneric(sunday.phone);
    expect(templatesTo(sunday.phone)).toEqual(['missed_call_closed']);
    clock.at = new Date('2027-03-06T13:30:00.000Z'); // Saturday 19:00 IST
    const saturday = newNumber();
    await missedCallGeneric(saturday.phone);
    expect(templatesTo(saturday.phone)).toEqual(['missed_call_closed']);
    clock.at = new Date('2027-03-03T20:30:00.000Z'); // Thursday 02:00 IST
    const night = newNumber();
    await missedCallGeneric(night.phone);
    expect(templatesTo(night.phone)).toEqual(['missed_call_closed']);
    clock.at = new Date('2027-03-06T13:29:00.000Z'); // Saturday 18:59 IST
    const late = newNumber();
    await missedCallGeneric(late.phone);
    expect(templatesTo(late.phone)).toEqual(['missed_call_thanks']);
  });

  it('a repeated webhook for the same call sends nothing and saves nothing new', async () => {
    clock.at = WEDNESDAY_11;
    const { phone } = newNumber();
    const first = await missedCallGeneric(phone);
    const again = await missedCallGeneric(phone, first.callId);
    expect(again.body.isDuplicate).toBe(true);
    expect(again.body.callbackTaskId).toBe(first.body.callbackTaskId);
    expect(templatesTo(phone)).toEqual(['missed_call_thanks']);
    expect(await prisma.callbackTask.count({ where: { phone } })).toBe(1);
    expect(await prisma.messageLog.count({ where: { relatedType: 'callback_task', relatedId: first.body.callbackTaskId } })).toBe(1);
  });

  it('TeleCMI reports work the same: sent on the first report, nothing on a repeat', async () => {
    clock.at = WEDNESDAY_11;
    const { phone, ten } = newNumber();
    const first = await missedCallTeleCmi(ten);
    expect(first.body.duplicate).toBe(false);
    expect(templatesTo(phone)).toEqual(['missed_call_thanks']);
    const again = await missedCallTeleCmi(ten, first.callId.replace('telecmi:', ''));
    expect(again.body.duplicate).toBe(true);
    expect(templatesTo(phone)).toEqual(['missed_call_thanks']);
    expect(await prisma.callbackTask.count({ where: { phone } })).toBe(1);
  });

  it('never twice to the same number within 12 hours; a new call after 12 hours gets it again', async () => {
    clock.at = WEDNESDAY_11;
    const { phone } = newNumber();
    await missedCallGeneric(phone);
    clock.at = new Date(WEDNESDAY_11.getTime() + 11 * HOUR + 59 * 60_000);
    await missedCallGeneric(phone); // a different call, 11 h 59 min later (Wednesday 22:59 IST): still inside the 12 hours
    expect(templatesTo(phone)).toEqual(['missed_call_thanks']);
    expect(await prisma.callbackTask.count({ where: { phone } })).toBe(2);
    clock.at = new Date(WEDNESDAY_11.getTime() + 12 * HOUR + 60_000);
    await missedCallGeneric(phone); // more than 12 h after the message (Wednesday 23:01 IST, closed): sent again
    expect(templatesTo(phone)).toEqual(['missed_call_thanks', 'missed_call_closed']);
  });

  it('two missed calls of the same number arriving together send only one message (review fix)', async () => {
    clock.at = WEDNESDAY_11;
    const { phone } = newNumber();
    const [a, b] = await Promise.all([missedCallGeneric(phone), missedCallGeneric(phone)]);
    expect(a.body.isDuplicate).toBe(false);
    expect(b.body.isDuplicate).toBe(false);
    expect(templatesTo(phone)).toEqual(['missed_call_thanks']);
    const marked = await prisma.callbackTask.count({ where: { phone, missedCallMessageAt: { not: null } } });
    expect(marked).toBe(1);
  });

  it('a number with a do-not-call (or wrong number) block on its record gets nothing; the missed call is still saved', async () => {
    clock.at = WEDNESDAY_11;
    const { phone } = newNumber();
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-M${stamp.slice(-5)}${seekerIds.length}`, name: 'Blocked Caller', phone, minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', trades: { create: { trade: 'Cook', isPrimary: true } } },
    });
    seekerIds.push(seeker.id);
    await prisma.contactBlock.create({
      data: { subjectType: 'job_seeker', subjectId: seeker.id, kind: 'do_not_call', phoneHash: phoneHash(phone), liveKey: liveKeyOf({ subjectType: 'job_seeker', subjectId: seeker.id }, 'do_not_call') },
    });
    const { callId } = await missedCallGeneric(phone);
    expect(templatesTo(phone)).toEqual([]);
    const saved = await task(callId);
    expect(saved).toMatchObject({ status: expect.stringMatching(/^(pending|assigned)$/), jobSeekerId: seeker.id });
    expect(saved.missedCallMessageAt).toBeNull();
  });

  it('a known job seeker gets it too, and it shows in his message history', async () => {
    clock.at = WEDNESDAY_11;
    const { phone } = newNumber();
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-M${stamp.slice(-5)}${seekerIds.length}`, name: 'Known Caller', phone, minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', trades: { create: { trade: 'Cook', isPrimary: true } } },
    });
    seekerIds.push(seeker.id);
    await missedCallGeneric(phone);
    expect(templatesTo(phone)).toEqual(['missed_call_thanks']);
    expect(await prisma.messageLog.count({ where: { subjectType: 'job_seeker', subjectId: seeker.id, template: 'missed_call_thanks', status: 'sent' } })).toBe(1);
    expect(await prisma.contactAttempt.count({ where: { jobSeekerId: seeker.id } })).toBe(0);
  });

  it('a failed send (for instance the template is not approved by Meta yet) never breaks the save, and a failure does not use up the 12 hours', async () => {
    clock.at = WEDNESDAY_11;
    const { phone } = newNumber();
    provider.fail = true;
    const first = await missedCallGeneric(phone);
    expect(first.body.isDuplicate).toBe(false);
    const saved = await task(first.callId);
    expect(saved).toMatchObject({ status: expect.stringMatching(/^(pending|assigned)$/) });
    expect(saved.missedCallMessageAt).toBeNull();
    expect(templatesTo(phone)).toEqual([]);
    expect(await prisma.messageLog.findFirstOrThrow({ where: { relatedType: 'callback_task', relatedId: saved.id } })).toMatchObject({ status: 'failed' });
    // The provider throwing is swallowed too.
    const original = provider.sendTemplateMessage.bind(provider);
    provider.sendTemplateMessage = async () => {
      throw new Error('network down');
    };
    const second = await missedCallGeneric(phone);
    expect(['pending', 'assigned']).toContain((await task(second.callId)).status); // saved (and handed out at once, 17 Dec 2026)
    provider.sendTemplateMessage = original;
    provider.fail = false;
    await missedCallGeneric(phone);
    expect(templatesTo(phone)).toEqual(['missed_call_thanks']);
  });

  it('when the person replies to it, the details bot starts', async () => {
    clock.at = WEDNESDAY_11;
    const { phone } = newNumber();
    await missedCallGeneric(phone);
    const raw = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: 'WABA', changes: [{ field: 'messages', value: {
        messaging_product: 'whatsapp',
        metadata: { display_phone_number: '918000000000', phone_number_id: '1' },
        contacts: [{ profile: { name: 'Caller' }, wa_id: phone.replace('+', '') }],
        messages: [{ from: phone.replace('+', ''), id: `wamid.MC.${stamp}.1`, timestamp: String(Math.floor(clock.now().getTime() / 1000)), type: 'text', text: { body: 'Ravi, I need a job' } }],
      } }] }],
    });
    const sig = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    await api().post('/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(raw).expect(200);
    const conv = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone } });
    // "I need a job" says job, so the one details message goes (owner, 22 Dec 2026).
    expect(conv.botStep).toBe('job_details');
    const bot = await prisma.whatsAppMessage.findFirstOrThrow({ where: { conversationId: conv.id, kind: 'bot' } });
    expect(bot.body).toContain('Welcome to Laboura!');
  });
});
