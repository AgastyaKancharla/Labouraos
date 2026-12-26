import { randomUUID } from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { checkedAnswer } from './app-assistant.service';
import { answerSheet } from './app-chat-answers';
import { nextOpening, teamIsOpen, withoutPrivateNumbers } from './app-chat.constants';
import { AppChatDeskService, AppChatService } from './app-chat.service';

const at = (ist: string) => new Date(`${ist}+05:30`);

describe('App chat rules', () => {
  it('a person answers Monday to Saturday, 9 AM to 7 PM India time', () => {
    expect(teamIsOpen(at('2026-12-28T09:00:00'))).toBe(true);
    expect(teamIsOpen(at('2026-12-28T08:59:00'))).toBe(false);
    expect(teamIsOpen(at('2026-12-28T19:00:00'))).toBe(false);
    expect(teamIsOpen(at('2026-12-27T11:00:00'))).toBe(false); // Sunday
    expect(nextOpening(at('2026-12-26T20:00:00'))).toEqual(at('2026-12-28T09:00:00')); // Saturday night -> Monday
    expect(nextOpening(at('2026-12-29T07:00:00'))).toEqual(at('2026-12-29T09:00:00'));
  });

  it('long numbers, codes, UPI IDs and emails never go to the AI company', () => {
    expect(withoutPrivateNumbers('my aadhaar 1234 5678 9012, phone +91 98765 43210, code 482913, pay ravi@okaxis')).toBe('my aadhaar [hidden number], phone [hidden number], code [hidden code], pay [hidden]');
    expect(withoutPrivateNumbers('I paid 499 on 24 December, pay is 20000')).toBe('I paid 499 on 24 December, pay is 20000');
  });

  it('an answer with a web address or another phone number is not shown', () => {
    const answer = { text: 'Open Me.', topic: 'log_in', needPerson: false, reason: 'unsure', summary: 'Asked where the PIN is.' };
    expect(checkedAnswer(answer, '080 4831 8000')).toMatchObject({ text: 'Open Me.', topic: 'log_in' });
    expect(checkedAnswer({ ...answer, text: 'Call 080 4831 8000.' }, '080 4831 8000')).not.toBeNull();
    expect(checkedAnswer({ ...answer, text: 'Call 98765 43210.' }, '080 4831 8000')).toBeNull();
    expect(checkedAnswer({ ...answer, text: 'See www.example.com' }, null)).toBeNull();
    expect(checkedAnswer({ text: 'x' }, null)).toBeNull();
  });

  it('the answer sheet takes every amount from Pricing', () => {
    const sheet = answerSheet({ activationFeePaise: 59_900, firstHireFeePaise: 69_900, placementFeePercent: 12, gstPercent: 18, jobSeekerGuaranteeDays: 30, appSeekerInterviews: 3, appSeekerPayHours: 24, appFullPlanPeople: 3, referralPayoutPaise: 15_000 }, { phone: null, email: null });
    for (const words of ['₹599', '₹699 plus 18% GST', '12% of one month', '₹150']) expect(sheet).toContain(words);
    expect(sheet).not.toMatch(/undefined|NaN/);
  });
});

describe('App chat, against the real database', () => {
  const prisma = new PrismaService();
  let now = at('2026-12-28T11:00:00');
  const clock = { now: () => now } as never;
  const answer = jest.fn();
  const isOn = jest.fn(async () => true);
  const assistant = { isOn, answer, facts: async () => ({ firstName: null, facts: [] }) } as never;
  const notifySafely = jest.fn(async () => null);
  const chats = new AppChatService(prisma, clock, {} as never, assistant);
  const desk = new AppChatDeskService(prisma, clock, { notifySafely } as never, new ReportingScopeService(prisma));
  let accountId = '';
  let staff: { id: string; role: string }[] = [];
  const tell = (needPerson: boolean, reason = 'unsure') => ({ text: 'Tap Forgot PIN.', topic: 'log_in', needPerson, reason, summary: 'Wants the PIN.' });

  beforeEach(async () => {
    now = at('2026-12-28T11:00:00');
    answer.mockReset(); isOn.mockResolvedValue(true); notifySafely.mockClear();
    accountId = (await prisma.customerAccount.create({ data: { createdVia: 'phone', phone: `+9172${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}` } })).id;
    staff = [];
    for (const role of ['team_lead', 'call_agent', 'call_agent', 'team_lead'] as const) {
      const tag = randomUUID().slice(0, 8);
      const row = await prisma.staff.create({ data: { code: `T-${tag}`, name: `Chat ${tag}`, role, status: 'active', email: `${tag}@laboura.local`, passwordHash: 'x', ...(staff.length === 1 ? { teamLeadId: staff[0]!.id, reportsToId: staff[0]!.id } : {}) } });
      staff.push({ id: row.id, role });
    }
    // 0 and 1: agents (0 is in the lead's team); 2: that lead; 3: another team's lead.
    staff = [staff[1]!, staff[2]!, staff[0]!, staff[3]!];
  });
  afterEach(async () => {
    await prisma.customerAccount.delete({ where: { id: accountId } });
    await prisma.staff.deleteMany({ where: { id: { in: [staff[0]!.id, staff[1]!.id, staff[3]!.id] } } });
    await prisma.staff.deleteMany({ where: { id: staff[2]!.id } });
  });
  afterAll(() => prisma.$disconnect());

  it('the assistant answers only after a yes; without it the question goes to the team', async () => {
    const page = await chats.send(accountId, { text: 'I forgot my PIN' });
    expect(answer).not.toHaveBeenCalled();
    expect(page.chat?.status).toBe('waiting');
  });

  it('answers, then hands over when a person is needed, with a note for the team', async () => {
    answer.mockResolvedValueOnce(tell(false)).mockResolvedValueOnce({ ...tell(true, 'money'), text: 'Our team will take this over.' });
    const first = await chats.send(accountId, { text: 'I forgot my PIN', assistantAgreed: true });
    expect(first.chat?.messages.map((m) => [m.sender, m.text])).toEqual([['customer', 'I forgot my PIN'], ['assistant', 'Tap Forgot PIN.']]);
    expect(first.assistant.agreed).toBe(true);
    now = new Date(now.getTime() + 1000);
    expect((await chats.send(accountId, { text: 'I want my money back' })).chat?.status).toBe('waiting');
    const list = await desk.list(staff[0]!, undefined);
    expect(list.chats.find((c) => c.id === first.chat!.id)).toMatchObject({ reason: 'money', summary: 'Wants the PIN.' });
  });

  it('a computer that fails means a person, never an error', async () => {
    answer.mockResolvedValue(null);
    expect((await chats.send(accountId, { text: 'Hello', assistantAgreed: true })).chat?.status).toBe('waiting');
  });

  it('one agent takes it, another agent and another team cannot see it, his own lead can; the reply rings the phone and shows unread', async () => {
    const page = await chats.send(accountId, { text: 'Help', toTeam: true });
    const id = page.chat!.id;
    await desk.take(staff[0]!, id);
    for (const other of [staff[1]!, staff[3]!]) {
      await expect(desk.take(other, id)).rejects.toThrow('Chat not found');
      await expect(desk.reply(other, id, { text: 'x' })).rejects.toThrow('Chat not found');
      await expect(desk.close(other, id, {})).rejects.toThrow('Chat not found');
      await expect(desk.one(other, id)).rejects.toThrow('Chat not found');
    }
    now = new Date(now.getTime() + 60_000);
    await desk.reply(staff[0]!, id, { text: 'Hello, how can I help?' });
    expect(notifySafely).toHaveBeenCalledWith({ accountId }, 'chat_reply', {}, expect.anything());
    expect(await chats.unread(accountId)).toEqual({ unread: 1 });
    now = new Date(now.getTime() + 1000);
    await chats.read(accountId);
    expect(await chats.unread(accountId)).toEqual({ unread: 0 });
    expect((await desk.take(staff[2]!, id)).mine).toBe(true);
    now = new Date(now.getTime() + 1000);
    // A new message waits for a person again; the assistant stays out.
    await chats.send(accountId, { text: 'One more thing' });
    expect(answer).not.toHaveBeenCalled();
    expect((await desk.one(staff[2]!, id)).waitingSince).toEqual(now);
    await desk.close(staff[2]!, id, { topic: 'log_in' });
    expect((await chats.mine(accountId)).chat?.status).toBe('closed');
    answer.mockResolvedValue(tell(false));
    expect((await chats.send(accountId, { text: 'New question', assistantAgreed: true })).chat?.id).not.toBe(id);
  });

  it('a chat nobody wrote in for a day closes, but never one that waits for us', async () => {
    answer.mockResolvedValue(tell(false));
    await chats.send(accountId, { text: 'Hello', assistantAgreed: true });
    now = new Date(now.getTime() + 25 * 3600_000);
    expect((await chats.mine(accountId)).chat?.status).toBe('closed');
    await chats.send(accountId, { text: 'Refund', toTeam: true });
    now = new Date(now.getTime() + 60 * 3600_000);
    expect((await chats.mine(accountId)).chat?.status).toBe('waiting');
  });

  it('a bad answer can be reported, only by the person who got it; the CEO sees it in the numbers', async () => {
    answer.mockResolvedValue(tell(false));
    const page = await chats.send(accountId, { text: 'Hello', assistantAgreed: true });
    const bad = page.chat!.messages.find((m) => m.sender === 'assistant')!;
    await expect(chats.report(randomUUID(), bad.id)).rejects.toThrow('Message not found');
    expect((await chats.report(accountId, bad.id)).chat!.messages.find((m) => m.id === bad.id)?.reported).toBe(true);
    expect((await desk.numbers(7)).reported.some((r) => r.id === bad.id)).toBe(true);
  });

  it('two messages at once open one chat', async () => {
    await Promise.all([chats.send(accountId, { text: 'One', toTeam: true }), chats.send(accountId, { text: 'Two', toTeam: true })]);
    expect(await prisma.appChat.count({ where: { accountId } })).toBe(1);
  });
});
