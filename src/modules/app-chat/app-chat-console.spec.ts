import { ForbiddenException, HttpException, NotFoundException } from '@nestjs/common';
import { ROLES_METADATA_KEY } from '../../common/rbac/roles.decorator';
import { AppChatAgentPicker } from './app-chat-agent-picker';
import { AppChatClock } from './app-chat.clock';
import { AppChatConsoleController } from './app-chat-console.controller';
import { AppChatConsoleService } from './app-chat-console.service';
import { AppChatStore } from './app-chat-store';
import { AppChatFakePrisma } from './testing/app-chat-fake-prisma';

/** IST wall-clock time on 21 Dec 2026 as a UTC instant. */
function ist(hhmm: string, day = 21): Date {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 11, day, h, m) - 330 * 60 * 1000);
}

class FixedClock extends AppChatClock {
  constructor(public at: Date) {
    super();
  }
  now(): Date {
    return this.at;
  }
}

function codeOf(error: unknown): string | undefined {
  return error instanceof HttpException ? (error.getResponse() as { code?: string }).code : undefined;
}

const CA1 = { id: 'ca-1', role: 'call_agent' };
const CA2 = { id: 'ca-2', role: 'call_agent' };
const TL1 = { id: 'tl-1', role: 'team_lead' };
const TL2 = { id: 'tl-2', role: 'team_lead' };
const MG1 = { id: 'mg-1', role: 'manager' };
const CEO = { id: 'ceo-1', role: 'ceo' };

function setup(opts: { at?: Date } = {}) {
  const prisma = new AppChatFakePrisma();
  prisma.tables.staff.push(
    { id: 'ca-1', name: 'Priya S', role: 'call_agent', status: 'active', code: 'CA-00001' },
    { id: 'ca-2', name: 'Manoj K', role: 'call_agent', status: 'active', code: 'CA-00002' },
    { id: 'ca-3', name: 'Deepa R', role: 'call_agent', status: 'active', code: 'CA-00003' },
    { id: 'tl-1', name: 'Lead One', role: 'team_lead', status: 'active', code: 'TL-00001' },
  );
  prisma.tables.jobSeeker.push({ id: 'js-1', code: 'JS-00001', name: 'Ravi Kumar' }, { id: 'js-2', code: 'JS-00002', name: 'Sunita M' });
  prisma.tables.customerProfile.push({ id: 'prof-js', accountId: 'acc-1', status: 'active', jobSeekerId: 'js-1', businessId: null, referralId: null });
  const base = {
    customerAccountId: 'acc-1', profileKind: 'job_seeker', profileCode: 'JS-00001', language: 'kn', handoffTopic: 'talk_to_person',
    lastAgentAt: null, closedAt: null, closedByStaffId: null, createdAt: ist('10:00'), updatedAt: ist('10:30'),
  };
  // Team Lead 1 has ca-1 and ca-2; Team Lead 2 has ca-3. The Manager has both teams.
  prisma.tables.appChatConversation.push(
    { ...base, id: 'chat-ca1', profileId: 'js-1', status: 'waiting', handoffAt: ist('10:30'), waitingSince: ist('10:30'), lastCustomerAt: ist('10:30'), assignedStaffId: 'ca-1', assignedAt: ist('10:30') },
    { ...base, id: 'chat-open', profileId: 'js-2', customerAccountId: 'acc-2', profileCode: 'JS-00002', status: 'waiting', handoffAt: ist('10:20'), waitingSince: ist('10:20'), lastCustomerAt: ist('10:20'), assignedStaffId: null, assignedAt: null },
    { ...base, id: 'chat-ca3', profileId: 'js-3', customerAccountId: 'acc-3', status: 'with_agent', handoffAt: ist('09:00'), waitingSince: null, lastCustomerAt: ist('09:00'), assignedStaffId: 'ca-3', assignedAt: ist('09:00') },
    { ...base, id: 'chat-bot', profileId: 'js-4', customerAccountId: 'acc-4', status: 'bot', handoffAt: null, waitingSince: null, lastCustomerAt: ist('10:00'), assignedStaffId: null, assignedAt: null, handoffTopic: null },
  );
  prisma.tables.appChatMessage.push(
    { id: 'm1', conversationId: 'chat-ca1', sender: 'customer', staffId: null, body: null, textKey: null, params: null, englishText: null, buttons: null, tappedButtonId: 'talk_to_person', createdAt: ist('10:29') },
    { id: 'm2', conversationId: 'chat-ca1', sender: 'system', staffId: null, body: null, textKey: 'appchat.sys.handoffNow', params: null, englishText: 'An agent will reply soon.', buttons: null, tappedButtonId: null, createdAt: ist('10:30') },
  );
  const peopleUnder: Record<string, string[]> = { 'tl-1': ['ca-1', 'ca-2'], 'tl-2': ['ca-3'], 'mg-1': ['tl-1', 'tl-2', 'ca-1', 'ca-2', 'ca-3'] };
  const scope = { peopleUnder: jest.fn(async (id: string) => peopleUnder[id] ?? []) };
  const clock = new FixedClock(opts.at ?? ist('11:00'));
  const audit = { log: jest.fn(async () => undefined) };
  const picker = { round: jest.fn(async () => ({ pick: () => 'ca-2' })) };
  const store = new AppChatStore(prisma as never, audit as never, picker as unknown as AppChatAgentPicker);
  const notifications = { notifySafely: jest.fn(async () => null) };
  const service = new AppChatConsoleService(prisma as never, clock, store, audit as never, scope as never, notifications as never);
  return { prisma, service, clock, audit, picker, notifications };
}

const chat = (t: ReturnType<typeof setup>, id: string) => t.prisma.tables.appChatConversation.find((c) => c.id === id)!;

describe('App chats console: who sees what (the WhatsApp inbox scoping)', () => {
  it('a call agent sees his own chats and the waiting ones nobody has, never another agent\'s or a bot-only chat', async () => {
    const t = setup({ at: ist('20:00') });
    const all = await t.service.list(CA1, 'all');
    expect(all.items.map((i) => i.id).sort()).toEqual(['chat-ca1', 'chat-open']);
    expect(all.items.map((i) => i.id)).not.toContain('chat-ca3');
    expect(all.items.map((i) => i.id)).not.toContain('chat-bot');
    const mine = await t.service.list(CA1, 'mine');
    expect(mine.items.map((i) => i.id)).toEqual(['chat-ca1']);
    const item = all.items.find((i) => i.id === 'chat-ca1')!;
    expect(item).toMatchObject({ profileKind: 'job_seeker', profileCode: 'JS-00001', displayName: 'Ravi', language: 'kn', status: 'waiting', handoffTopic: 'talk_to_person', assignedAgentName: 'Priya S' });
    expect(item.lastMessage).toMatchObject({ sender: 'system', preview: 'An agent will reply soon.' });
    expect(JSON.stringify(all)).not.toMatch(/phone/i);
  });

  it('a Team Lead sees his team\'s and the unassigned ones; a Manager his tree; the CEO all handed-off chats', async () => {
    const t = setup({ at: ist('20:00') });
    expect((await t.service.list(TL1, 'all')).items.map((i) => i.id).sort()).toEqual(['chat-ca1', 'chat-open']);
    expect((await t.service.list(TL2, 'all')).items.map((i) => i.id).sort()).toEqual(['chat-ca3', 'chat-open']);
    expect((await t.service.list(MG1, 'all')).items.map((i) => i.id).sort()).toEqual(['chat-ca1', 'chat-ca3', 'chat-open']);
    expect((await t.service.list(CEO, 'all')).items.map((i) => i.id).sort()).toEqual(['chat-ca1', 'chat-ca3', 'chat-open']);
  });

  it('the thread shows bot and system messages in English and a tap as its label', async () => {
    const t = setup();
    const res = await t.service.thread(CA1, 'chat-ca1');
    expect(res.messages.map((m) => m.text)).toEqual(['[Talk to a person]', 'An agent will reply soon.']);
    expect(res.conversation).toMatchObject({ canReply: true, canTake: false, displayName: 'Ravi' });
  });

  it('refuses another agent\'s chat everywhere (404), and an unassigned one he has not taken for a reply (403)', async () => {
    const t = setup();
    // App chat thread: another agent's chat is 404
    await expect(t.service.thread(CA2, 'chat-ca1')).rejects.toBeInstanceOf(NotFoundException);
    // App chat take: another agent's chat is 404
    await expect(t.service.take(CA2, 'chat-ca1')).rejects.toBeInstanceOf(NotFoundException);
    // App chat reply: another agent's chat is 404
    await expect(t.service.reply(CA2, 'chat-ca1', 'hello')).rejects.toBeInstanceOf(NotFoundException);
    // App chat close: another agent's chat is 404
    await expect(t.service.close(CA2, 'chat-ca1')).rejects.toBeInstanceOf(NotFoundException);
    // A Team Lead of another team does not see it either.
    await expect(t.service.thread(TL2, 'chat-ca1')).rejects.toBeInstanceOf(NotFoundException);
    // An unassigned waiting chat: visible, but take it first.
    const err = await t.service.reply(CA2, 'chat-open', 'hello').catch((e: unknown) => e);
    expect(codeOf(err)).toBe('NOT_YOURS');
    expect((err as HttpException).getStatus()).toBe(403);
    expect(t.prisma.tables.appChatMessage.filter((m) => m.sender === 'agent')).toHaveLength(0);
  });

  it('assign: Team Lead, Manager or CEO only, inside their view and team', async () => {
    const t = setup();
    // App chat assign: another team's chat is 404 for a Team Lead
    await expect(t.service.assign(TL2, 'chat-ca1', 'ca-3')).rejects.toBeInstanceOf(NotFoundException);
    // App chat assign body:staffId: a Team Lead cannot hand it to another team's agent (403)
    await expect(t.service.assign(TL1, 'chat-open', 'ca-3')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(t.service.assign(CA1, 'chat-open', 'ca-1')).rejects.toBeInstanceOf(ForbiddenException);
    const done = await t.service.assign(TL1, 'chat-open', 'ca-2');
    expect(done).toEqual({ assigned: true, staffCode: 'CA-00002' });
    expect(chat(t, 'chat-open')).toMatchObject({ assignedStaffId: 'ca-2', assignedAt: ist('11:00') });
    expect(t.audit.log).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'tl-1', action: 'app_chat.assigned', entityCode: 'chat-open' }));
    expect(await t.service.assign(CEO, 'chat-ca3', 'ca-1')).toMatchObject({ assigned: true });
  });

  it('only RequireRoles call_agent, team_lead, manager and ceo reach the console; only seniors assign; only agents take', () => {
    const roles = (handler: keyof AppChatConsoleController) => Reflect.getMetadata(ROLES_METADATA_KEY, AppChatConsoleController.prototype[handler]);
    expect(roles('list')).toEqual(['call_agent', 'team_lead', 'manager', 'ceo']);
    expect(roles('assign')).toEqual(['team_lead', 'manager', 'ceo']);
    expect(roles('take')).toEqual(['call_agent']);
    expect(roles('reply')).not.toContain('field_agent');
    expect(roles('reply')).not.toContain('finance');
  });
});

describe('App chats console: take, reply, close', () => {
  it('take: a call agent takes a waiting chat nobody has; then it is his and no one else\'s', async () => {
    const t = setup();
    expect(await t.service.take(CA2, 'chat-open')).toEqual({ taken: true });
    expect(chat(t, 'chat-open')).toMatchObject({ assignedStaffId: 'ca-2' });
    await expect(t.service.take(CA1, 'chat-open')).rejects.toBeInstanceOf(NotFoundException);
    await expect(t.service.take(TL1, 'chat-open')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('reply: with_agent, nothing waiting, "joined" once, and the customer is told once per turn', async () => {
    const t = setup();
    const first = await t.service.reply(CA1, 'chat-ca1', '  Hello Ravi, I am checking your payment.  ');
    expect(first).toMatchObject({ status: 'with_agent' });
    expect(chat(t, 'chat-ca1')).toMatchObject({ status: 'with_agent', waitingSince: null, lastAgentAt: ist('11:00') });
    const added = t.prisma.tables.appChatMessage.filter((m) => m.conversationId === 'chat-ca1').slice(2);
    expect(added.map((m) => [m.sender, m.textKey ?? m.body])).toEqual([
      ['system', 'appchat.sys.agentJoined'],
      ['agent', 'Hello Ravi, I am checking your payment.'],
    ]);
    expect(added[0].params).toEqual({ name: 'Priya' });
    expect(t.notifications.notifySafely).toHaveBeenCalledTimes(1);
    expect(t.notifications.notifySafely).toHaveBeenCalledWith(
      { accountId: 'acc-1', profileId: 'prof-js' },
      'app_chat_reply',
      {},
      expect.objectContaining({ dedupeKey: expect.stringContaining('app_chat_reply:') }),
    );
    // Audited without the text.
    expect(JSON.stringify(t.audit.log.mock.calls)).not.toContain('checking your payment');

    // A second line before the customer writes again: no second "joined", no second push.
    await t.service.reply(CA1, 'chat-ca1', 'One minute please.');
    expect(t.prisma.tables.appChatMessage.filter((m) => m.textKey === 'appchat.sys.agentJoined')).toHaveLength(1);
    expect(t.notifications.notifySafely).toHaveBeenCalledTimes(1);

    // The customer writes, then the agent answers: told again.
    chat(t, 'chat-ca1').lastCustomerAt = new Date(ist('11:00').getTime() + 60_000);
    t.clock.at = new Date(ist('11:00').getTime() + 120_000);
    await t.service.reply(CA1, 'chat-ca1', 'Done, it is confirmed.');
    expect(t.notifications.notifySafely).toHaveBeenCalledTimes(2);
  });

  it('reply: refuses an empty or too long text and a closed chat', async () => {
    const t = setup();
    await expect(t.service.reply(CA1, 'chat-ca1', '  ')).rejects.toThrow('Type a reply');
    await expect(t.service.reply(CA1, 'chat-ca1', 'x'.repeat(1001))).rejects.toThrow('1000');
    await t.service.close(CA1, 'chat-ca1');
    const err = await t.service.reply(CA1, 'chat-ca1', 'hello').catch((e: unknown) => e);
    expect(codeOf(err)).toBe('CHAT_CLOSED');
  });

  it('close: status closed by the agent, a system message for the customer, audited', async () => {
    const t = setup();
    expect(await t.service.close(CA1, 'chat-ca1')).toEqual({ closed: true });
    expect(chat(t, 'chat-ca1')).toMatchObject({ status: 'closed', closedAt: ist('11:00'), closedByStaffId: 'ca-1', waitingSince: null });
    const last = t.prisma.tables.appChatMessage.filter((m) => m.conversationId === 'chat-ca1').pop()!;
    expect(last).toMatchObject({ sender: 'system', textKey: 'appchat.sys.closedByAgent' });
    expect(t.audit.log).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'ca-1', action: 'app_chat.closed', entityCode: 'chat-ca1' }));
    // Closing again changes nothing.
    expect(await t.service.close(CA1, 'chat-ca1')).toEqual({ closed: true });
    expect(t.prisma.tables.appChatMessage.filter((m) => m.textKey === 'appchat.sys.closedByAgent')).toHaveLength(1);
  });

  it('the list and badge assign waiting chats nobody has, but only inside the agents\' hours', async () => {
    const night = setup({ at: ist('20:00') });
    await night.service.list(CA1, 'waiting');
    expect(chat(night, 'chat-open').assignedStaffId).toBeNull();
    expect(night.picker.round).not.toHaveBeenCalled();

    const morning = setup({ at: ist('10:05', 22) });
    const badge = await morning.service.unread(CA2);
    expect(chat(morning, 'chat-open')).toMatchObject({ assignedStaffId: 'ca-2', assignedAt: ist('10:05', 22) });
    expect(badge).toEqual({ count: 1, unassigned: 0 });
  });
});
