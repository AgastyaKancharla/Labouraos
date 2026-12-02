import { WelcomeBotService } from './welcome-bot.service';

/** 3 Dec 2026 (pending list item 14): the WhatsApp welcome bot. */
describe('WelcomeBotService', () => {
  const now = new Date('2026-12-03T06:00:00Z');
  let conversation: Record<string, unknown>;
  const make = (agentWrote = false) => {
    const prisma = {
      whatsAppMessage: { findFirst: jest.fn().mockResolvedValue(agentWrote ? { id: 'm' } : null), create: jest.fn() },
      whatsAppConversation: {
        update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          for (const [k, v] of Object.entries(data)) if (v !== undefined) conversation[k] = v;
          return conversation;
        }),
        findMany: jest.fn(),
      },
    };
    const provider = {
      sendInteractive: jest.fn().mockResolvedValue({ status: 'sent', messageId: 'w1' }),
      sendTextMessage: jest.fn().mockResolvedValue({ status: 'sent', messageId: 'w2' }),
      sendTemplateMessage: jest.fn(),
    };
    return { bot: new WelcomeBotService(prisma as never, provider as never), prisma, provider };
  };
  const msg = (body: string, replyId?: string) => ({ providerMessageId: 'x', waId: '91', phone: '+919876543210', profileName: null, receivedAt: now, kind: 'text' as const, body, ...(replyId ? { replyId } : {}) });

  beforeEach(() => {
    process.env.WHATSAPP_WELCOME_BOT = 'on';
    conversation = { id: 'c1', phone: '+919876543210', subjectId: null, botStep: null, botStartedAt: null, botLanguage: null, botIntent: null, botAnswers: null };
  });
  afterAll(() => {
    delete process.env.WHATSAPP_WELCOME_BOT;
  });

  it('a new number: language list, then job/staff/refer buttons in that language, then the questions, then thanks', async () => {
    const { bot, provider, prisma } = make();
    expect(await bot.onInbound(conversation as never, msg('Hi, Reddy\'s referral'), now)).toBe(true);
    expect(provider.sendInteractive).toHaveBeenLastCalledWith('+919876543210', expect.objectContaining({ kind: 'list', rows: expect.arrayContaining([{ id: 'lang_kn', title: 'ಕನ್ನಡ (Kannada)' }]) }));
    await bot.onInbound(conversation as never, msg('ಕನ್ನಡ (Kannada)', 'lang_kn'), now);
    expect(provider.sendInteractive).toHaveBeenLastCalledWith('+919876543210', expect.objectContaining({ kind: 'buttons', buttons: [{ id: 'intent_job', title: 'ನನಗೆ ಕೆಲಸ ಬೇಕು' }, expect.anything(), expect.anything()] }));
    await bot.onInbound(conversation as never, msg('ನನಗೆ ಕೆಲಸ ಬೇಕು', 'intent_job'), now);
    expect(provider.sendTextMessage).toHaveBeenLastCalledWith('+919876543210', 'ನಿಮ್ಮ ಹೆಸರೇನು?');
    for (const answer of ['Ravi', 'Cook', 'JP Nagar', '3 years']) await bot.onInbound(conversation as never, msg(answer), now);
    expect(conversation.botStep).toBe('done');
    expect(provider.sendTextMessage).toHaveBeenLastCalledWith('+919876543210', expect.stringMatching(/^ಧನ್ಯವಾದಗಳು!/));
    expect(WelcomeBotService.draftOf(conversation as never)).toEqual(expect.objectContaining({
      intent: 'job', language: 'kn', name: 'Ravi', firstMessage: 'Hi, Reddy\'s referral',
      answers: [{ label: 'Name', value: 'Ravi' }, { label: 'Work', value: 'Cook' }, { label: 'Area', value: 'JP Nagar' }, { label: 'Experience', value: '3 years' }],
    }));
    expect(prisma.whatsAppMessage.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ body: expect.stringMatching(/^\[Welcome bot\] Needs a job/) }) }));
    expect(await bot.onInbound(conversation as never, msg('anything else'), now)).toBe(false);
  });

  it('typing a number works too, and an unclear answer asks again', async () => {
    const { bot, provider } = make();
    await bot.onInbound(conversation as never, msg('hello'), now);
    await bot.onInbound(conversation as never, msg('2'), now);
    expect(conversation.botLanguage).toBe('hi');
    await bot.onInbound(conversation as never, msg('maybe'), now);
    expect(conversation.botStep).toBe('intent');
    expect(provider.sendTextMessage).toHaveBeenCalledWith('+919876543210', 'कृपया ऊपर दिए गए विकल्पों में से एक दबाएँ।');
  });

  it('never for a known person, or when switched off, or once an agent has written', async () => {
    expect(await make().bot.onInbound({ ...conversation, subjectId: 'js1' } as never, msg('hi'), now)).toBe(false);
    expect(await make(true).bot.onInbound(conversation as never, msg('hi'), now)).toBe(false);
    process.env.WHATSAPP_WELCOME_BOT = 'off';
    expect(await make().bot.onInbound(conversation as never, msg('hi'), now)).toBe(false);
  });

  it('after 10 quiet minutes it hands over to the agent with what it has', async () => {
    const { bot, prisma } = make();
    prisma.whatsAppConversation.findMany.mockResolvedValue([{ id: 'c1', botIntent: 'staff', botLanguage: 'en', botAnswers: { q1: 'Sri Sai Bakery' } }]);
    expect(await bot.handOverIdle(now)).toBe(1);
    expect(conversation.botStep).toBe('handed');
    expect(prisma.whatsAppMessage.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ body: expect.stringContaining('Business: Sri Sai Bakery') }) }));
  });
});
