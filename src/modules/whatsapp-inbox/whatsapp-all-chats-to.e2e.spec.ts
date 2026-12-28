import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CHAT_FOLLOWS_CALLS_FROM } from './lead-assignment';
import { WhatsAppInboxService } from './whatsapp-inbox.service';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';

/** "All WhatsApp chats to" (owner, 22 Dec 2026): every open chat, old and new, goes to the call agents the CEO names. */
describe('All WhatsApp chats to (runtime switch all_chats_to)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let inbox: WhatsAppInboxService;
  const stamp = String(Date.now()).slice(-8);
  type S = { id: string; role: string; code: string };
  let ceo: S;
  let agent: S;
  let owner1: S;
  let owner2: S;
  let manager: S;
  const chatIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  const callbackIds: string[] = [];
  const callRecordIds: string[] = [];
  let n = 0;

  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const setSwitch = (s: S, value: string) =>
    request(app.getHttpServer()).put('/runtime-switches/all_chats_to').set('Authorization', bearer(s)).send({ value, reason: 'testing all chats' });

  async function makeStaff(role: string, isOwnerAccount = false): Promise<S> {
    n += 1;
    const s = await prisma.staff.create({
      data: { code: `AC-${role.slice(0, 2).toUpperCase()}-${stamp}-${n}`, name: `All ${role} ${n}`, email: `ac-${stamp}-${n}@laboura.local`, passwordHash: 'x', role, status: 'active', isOwnerAccount },
    });
    return { id: s.id, role: s.role, code: s.code };
  }

  async function chat(holder: S | null, reason: string | null, options: { waiting?: boolean; status?: string; assignedAt?: Date; phone?: string; subject?: { type: string; id: string } } = {}) {
    n += 1;
    const now = new Date();
    const c = await prisma.whatsAppConversation.create({
      data: {
        phone: options.phone ?? `+9171${stamp.slice(-6)}${String(n).padStart(2, '0')}`,
        subjectType: options.subject?.type ?? null,
        subjectId: options.subject?.id ?? null,
        status: options.status ?? 'open',
        assignedStaffId: holder?.id ?? null,
        assignedAt: holder ? options.assignedAt ?? new Date(now.getTime() - 60 * 60_000) : null,
        assignmentReason: reason,
        waitingSince: options.waiting ? now : null,
        openedAt: now,
        lastInboundAt: now,
        lastMessageAt: now,
      },
    });
    chatIds.push(c.id);
    return c.id;
  }
  const holderOf = async (id: string) => (await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id } })).assignedStaffId;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    inbox = app.get(WhatsAppInboxService);
    ceo = await makeStaff('ceo');
    manager = await makeStaff('manager');
    agent = await makeStaff('call_agent');
    owner1 = await makeStaff('call_agent', true);
    owner2 = await makeStaff('call_agent', true);
  });

  afterAll(async () => {
    await prisma.runtimeSwitch.deleteMany({ where: { key: 'all_chats_to' } });
    await prisma.callbackTask.deleteMany({ where: { id: { in: callbackIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: callRecordIds } } });
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: chatIds } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: chatIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await app.close();
  });

  it('only the CEO sets it, and only to active call agents', async () => {
    await setSwitch(manager, owner1.code).expect(403);
    await setSwitch(ceo, 'on').expect(400);
    await setSwitch(ceo, `${owner1.code},NOBODY-1`).expect(400);
    await setSwitch(ceo, ceo.code).expect(400);
  });

  it('moves every open chat, waiting or not, taken or unassigned, to an owner account that is not signed in; closed ones stay', async () => {
    const waiting = await chat(agent, 'fair_share', { waiting: true });
    const quiet = await chat(agent, 'fair_share');
    const taken = await chat(agent, 'taken');
    const byHand = await chat(agent, 'manual');
    const nobody = await chat(null, null, { waiting: true });
    const closed = await chat(agent, 'fair_share', { status: 'closed' });

    // Off: a quiet chat stays with its agent.
    await inbox.sweep(new Date());
    expect(await holderOf(quiet)).toBe(agent.id);

    await setSwitch(ceo, owner1.code.toLowerCase()).expect(200);
    await inbox.sweep(new Date());
    for (const id of [waiting, quiet, taken, byHand, nobody]) expect(await holderOf(id)).toBe(owner1.id);
    expect(await holderOf(closed)).toBe(agent.id);
    // Nothing is sent to the people.
    expect(await prisma.whatsAppMessage.count({ where: { conversationId: { in: chatIds } } })).toBe(0);
    const log = await prisma.auditLog.findFirst({ where: { action: 'whatsapp.all_chats_moved', actorId: ceo.id } });
    expect(log).not.toBeNull();
  });

  it('a new chat goes there on the next sweep; a chat handed to someone by hand afterwards stays with them', async () => {
    const fresh = await chat(null, null, { waiting: true });
    const handed = await chat(owner1, 'manual');
    await request(app.getHttpServer()).post(`/whatsapp/conversations/${handed}/assign`).set('Authorization', bearer(ceo)).send({ staffId: agent.id }).expect((r) => {
      if (r.status >= 300) throw new Error(`assign ${r.status}`);
    });
    await inbox.sweep(new Date());
    expect(await holderOf(fresh)).toBe(owner1.id);
    expect(await holderOf(handed)).toBe(agent.id);
  });

  it('two people share equally; changing the list moves the chats of someone taken off it', async () => {
    for (let i = 0; i < 4; i += 1) await chat(agent, 'fair_share');
    await prisma.whatsAppConversation.updateMany({ where: { id: { in: chatIds }, status: 'open' }, data: { assignedStaffId: agent.id, assignmentReason: 'fair_share' } });
    await setSwitch(ceo, `${owner1.code},${owner2.code}`).expect(200);
    await inbox.sweep(new Date());
    const count = (s: S) => prisma.whatsAppConversation.count({ where: { id: { in: chatIds }, status: 'open', assignedStaffId: s.id } });
    const [a, b] = [await count(owner1), await count(owner2)];
    expect(a + b).toBe(chatIds.length - 1);
    expect(Math.abs(a - b)).toBeLessThanOrEqual(1);

    await setSwitch(ceo, owner2.code).expect(200);
    await inbox.sweep(new Date());
    expect(await count(owner2)).toBe(chatIds.length - 1);
  });

  it('off again: chats stay where they are', async () => {
    await setSwitch(ceo, 'off').expect(200);
    await inbox.sweep(new Date());
    expect(await prisma.whatsAppConversation.count({ where: { id: { in: chatIds }, assignedStaffId: owner2.id } })).toBe(chatIds.length - 1);
  });

  describe('chats follow the call agent who already handles the person (owner decision, 23 Dec 2026; missed-call tasks do not count)', () => {
    let holderA: S;
    let holderB: S;
    let tenDigits = 0;
    const phoneOf = () => {
      tenDigits += 1;
      return `7${stamp.slice(-6)}${String(tenDigits).padStart(3, '0')}`;
    };
    async function callback(staffId: string | null, ten: string, status: string, spelled = `+91${ten}`) {
      n += 1;
      const task = await prisma.callbackTask.create({ data: { callId: `ac-${stamp}-${n}`, phone: spelled, status, assignedToStaffId: staffId } });
      callbackIds.push(task.id);
      return task.id;
    }
    async function seeker(assignedStaffId: string | null, ten: string) {
      n += 1;
      const row = await prisma.jobSeeker.create({ data: { code: `JS-AC-${stamp}-${n}`, name: 'Follow Seeker', phone: `+91${ten}`, status: 'lead', minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', assignedStaffId } });
      seekerIds.push(row.id);
      return row.id;
    }
    async function business(accountAgentId: string | null, ten: string) {
      n += 1;
      const row = await prisma.business.create({ data: { code: `BZ-AC-${stamp}-${n}`, name: 'Follow Shop', phone: `+91${ten}`, ownerName: 'Owner', verificationStatus: 'lead', accountAgentId } });
      businessIds.push(row.id);
      return row.id;
    }
    const reasonOf = async (id: string) => (await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id } })).assignmentReason;

    beforeAll(async () => {
      holderA = await makeStaff('call_agent');
      holderB = await makeStaff('call_agent');
      await setSwitch(ceo, owner1.code).expect(200);
    });

    it('sweep: a profile owned by a call agent, or an own_agent chat, keeps the chat with the call agent; everyone else goes to the chosen account', async () => {
      const [ten3, ten4, ten5, ten6, ten7] = [phoneOf(), phoneOf(), phoneOf(), phoneOf(), phoneOf()];
      const seekerId = await seeker(holderA.id, ten3);
      const businessId = await business(holderB.id, ten4);

      const bySeeker = await chat(owner1, 'manual', { phone: `+91${ten3}`, subject: { type: 'job_seeker', id: seekerId } });
      const byBusiness = await chat(agent, 'morning_share', { phone: `+91${ten4}`, subject: { type: 'business', id: businessId } });
      const bySeekerNobody = await chat(null, null, { phone: `+91${phoneOf()}`, waiting: true, subject: { type: 'job_seeker', id: seekerId } });
      const alreadyOwn = await chat(holderB, 'own_agent', { phone: `+91${ten5}` });
      const noHolderWithAgent = await chat(agent, 'fair_share_off_shift', { phone: `+91${ten6}` });
      const noHolderUnassigned = await chat(null, null, { phone: `+91${ten7}` });

      await inbox.sweep(new Date());

      expect(await holderOf(bySeeker)).toBe(holderA.id);
      expect(await reasonOf(bySeeker)).toBe('own_agent');
      expect(await holderOf(byBusiness)).toBe(holderB.id);
      expect(await holderOf(bySeekerNobody)).toBe(holderA.id);
      expect(await holderOf(alreadyOwn)).toBe(holderB.id);
      expect(await holderOf(noHolderWithAgent)).toBe(owner1.id);
      expect(await holderOf(noHolderUnassigned)).toBe(owner1.id);
      expect(await prisma.whatsAppMessage.count({ where: { conversationId: { in: chatIds } } })).toBe(0);
    });

    it('missed-call tasks do not keep a chat with an agent; an owner-account profile owner or a staff member who is not an active call agent does not count either', async () => {
      const [open1, open2, ownerTask, otherSeeker, gone] = [phoneOf(), phoneOf(), phoneOf(), phoneOf(), phoneOf()];
      await callback(holderA.id, open1, 'pending');
      await callback(holderA.id, open2, 'assigned', `0${open2}`);
      await callback(owner2.id, ownerTask, 'assigned');
      const ownerSeeker = await seeker(owner2.id, otherSeeker);
      const leaver = await makeStaff('call_agent');
      await prisma.staff.update({ where: { id: leaver.id }, data: { status: 'inactive' } });
      const leaverSeeker = await seeker(leaver.id, gone);
      const ids = [
        await chat(holderA, 'fair_share', { phone: `+91${open1}` }),
        await chat(agent, 'fair_share', { phone: `+91${open2}` }),
        await chat(agent, 'fair_share', { phone: `+91${ownerTask}` }),
        await chat(agent, 'fair_share', { phone: `+91${otherSeeker}`, subject: { type: 'job_seeker', id: ownerSeeker } }),
        await chat(agent, 'fair_share', { phone: `+91${gone}`, subject: { type: 'job_seeker', id: leaverSeeker } }),
      ];
      await inbox.sweep(new Date());
      for (const id of ids) expect(await holderOf(id)).toBe(owner1.id);
    });

    it('a chat with an agent for a plain share and a person nobody owns moves; an own_agent chat whose agent is no longer an active call agent moves too', async () => {
      const leaver = await makeStaff('call_agent');
      await prisma.staff.update({ where: { id: leaver.id }, data: { status: 'inactive' } });
      const id = await chat(leaver, 'own_agent', { phone: `+91${phoneOf()}` });
      await inbox.sweep(new Date());
      expect(await holderOf(id)).toBe(owner1.id);
    });

    it('a chat with the chosen account goes to the agent who owns the profile, and once it is a plain share with nobody owning the profile it goes back to the chosen account', async () => {
      const ten = phoneOf();
      const seekerId = await seeker(holderA.id, ten);
      const id = await chat(owner1, 'manual', { phone: `+91${ten}`, subject: { type: 'job_seeker', id: seekerId } });
      await inbox.sweep(new Date());
      expect(await holderOf(id)).toBe(holderA.id);
      // It is now an own_agent chat, so it stays with the agent.
      await prisma.jobSeeker.update({ where: { id: seekerId }, data: { assignedStaffId: null } });
      await inbox.sweep(new Date());
      expect(await holderOf(id)).toBe(holderA.id);
      // A plain share with nobody owning the profile moves to the chosen account.
      await prisma.whatsAppConversation.update({ where: { id }, data: { assignmentReason: 'fair_share' } });
      await inbox.sweep(new Date());
      expect(await holderOf(id)).toBe(owner1.id);
    });

    it('a chat a senior handed over, or an agent took, after the switch was set stays even when a call agent owns the profile', async () => {
      const [ten1, ten2] = [phoneOf(), phoneOf()];
      const s1 = await seeker(holderA.id, ten1);
      const s2 = await seeker(holderA.id, ten2);
      const handed = await chat(agent, 'manual', { phone: `+91${ten1}`, subject: { type: 'job_seeker', id: s1 }, assignedAt: new Date(Date.now() + 60_000) });
      const taken = await chat(holderB, 'taken', { phone: `+91${ten2}`, subject: { type: 'job_seeker', id: s2 }, assignedAt: new Date(Date.now() + 60_000) });
      await inbox.sweep(new Date());
      expect(await holderOf(handed)).toBe(agent.id);
      expect(await holderOf(taken)).toBe(holderB.id);
    });

    it('a new message from a person a call agent owns goes to that agent; from anyone else (even with a missed-call task) to the chosen account', async () => {
      const [ten1, ten2] = [phoneOf(), phoneOf()];
      const seekerId = await seeker(holderB.id, ten1);
      await callback(holderA.id, ten2, 'assigned');
      const mine = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: await chat(null, null, { phone: `+91${ten1}`, subject: { type: 'job_seeker', id: seekerId } }) } });
      const other = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: await chat(agent, 'fair_share', { phone: `+91${ten2}` }) } });
      const assign = (c: typeof mine) => (inbox as unknown as { assign: (c: typeof mine, now: Date, o: { allowAutoReply: boolean; inbound: boolean }) => Promise<typeof mine> }).assign(c, new Date(), { allowAutoReply: true, inbound: true });
      const first = await assign(mine);
      expect(first.assignedStaffId).toBe(holderB.id);
      expect(first.assignmentReason).toBe('own_agent');
      expect((await assign(other)).assignedStaffId).toBe(owner1.id);
      expect(await prisma.whatsAppMessage.count({ where: { conversationId: { in: [mine.id, other.id] } } })).toBe(0);
    });

    async function dialled(by: S, ten: string | null, options: { minutesAgo?: number; direction?: string; answered?: boolean; at?: Date; subject?: { type: string; id: string } } = {}) {
      n += 1;
      const row = await prisma.callRecord.create({
        data: {
          code: `CL-AC-${stamp}-${n}`, provider: 'mock', providerCallId: `ac-dial-${stamp}-${n}`, direction: options.direction ?? 'outbound', staffId: by.id,
          subjectType: options.subject?.type ?? null, subjectId: options.subject?.id ?? null, providerStatus: 'initiated', answered: options.answered ?? false,
          customerPhoneHash: ten ? phoneProofHash(`+91${ten}`) : null, createdAt: options.at ?? new Date(Date.now() - (options.minutesAgo ?? 5) * 60_000),
        },
      });
      callRecordIds.push(row.id);
    }
    const inboundFrom = async (id: string) => {
      const c = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id } });
      return (inbox as unknown as { assign: (x: typeof c, now: Date, o: { allowAutoReply: boolean; inbound: boolean }) => Promise<typeof c> }).assign(c, new Date(), { allowAutoReply: true, inbound: true });
    };

    it('a new message from a number a call agent dialled goes to that agent', async () => {
      const ten = phoneOf();
      await dialled(holderA, ten);
      const result = await inboundFrom(await chat(null, null, { phone: `+91${ten}`, waiting: true }));
      expect(result.assignedStaffId).toBe(holderA.id);
      expect(result.assignmentReason).toBe('own_agent');
    });

    it('sweep: a chat with the chosen account moves to the agent after the agent dials the number; a number nobody called goes to the chosen account', async () => {
      const [ten, nobody, byRecord] = [phoneOf(), phoneOf(), phoneOf()];
      const id = await chat(owner1, 'manual', { phone: `+91${ten}` });
      const uncalled = await chat(agent, 'fair_share', { phone: `+91${nobody}` });
      const seekerId = await seeker(null, byRecord);
      const linked = await chat(null, null, { phone: `+91${byRecord}`, subject: { type: 'job_seeker', id: seekerId } });
      await inbox.sweep(new Date());
      expect(await holderOf(id)).toBe(owner1.id);
      expect(await holderOf(uncalled)).toBe(owner1.id);
      expect(await holderOf(linked)).toBe(owner1.id);

      await dialled(holderA, ten);
      // A call without the number's hash is matched by the record the chat is linked to.
      await dialled(holderB, null, { subject: { type: 'job_seeker', id: seekerId } });
      await inbox.sweep(new Date());
      expect(await holderOf(id)).toBe(holderA.id);
      expect(await reasonOf(id)).toBe('own_agent');
      expect(await holderOf(linked)).toBe(holderB.id);
      expect(await holderOf(uncalled)).toBe(owner1.id);
    });

    it('the latest caller wins, over an earlier caller, an own_agent chat and the profile owner', async () => {
      const ten = phoneOf();
      const seekerId = await seeker(holderA.id, ten);
      await dialled(holderA, ten, { minutesAgo: 120 });
      const id = await chat(holderA, 'own_agent', { phone: `+91${ten}`, subject: { type: 'job_seeker', id: seekerId } });
      await inbox.sweep(new Date());
      expect(await holderOf(id)).toBe(holderA.id);
      await dialled(holderB, ten);
      await inbox.sweep(new Date());
      expect(await holderOf(id)).toBe(holderB.id);
      expect((await inboundFrom(id)).assignedStaffId).toBe(holderB.id);
    });

    it('calls by a CEO, an owner account or an inactive agent, and unanswered incoming calls, do not count', async () => {
      const [ten1, ten2] = [phoneOf(), phoneOf()];
      const leaver = await makeStaff('call_agent');
      await prisma.staff.update({ where: { id: leaver.id }, data: { status: 'inactive' } });
      await dialled(ceo, ten1);
      await dialled(owner2, ten1);
      await dialled(leaver, ten1);
      await dialled(holderA, ten1, { direction: 'inbound' });
      // An earlier call by an active agent still counts when the later ones do not.
      await dialled(holderB, ten2, { minutesAgo: 60 });
      await dialled(ceo, ten2);
      const none = await chat(agent, 'fair_share', { phone: `+91${ten1}` });
      const earlier = await chat(agent, 'fair_share', { phone: `+91${ten2}` });
      await inbox.sweep(new Date());
      expect(await holderOf(none)).toBe(owner1.id);
      expect(await holderOf(earlier)).toBe(holderB.id);
    });

    it('an incoming call the agent answered counts, and someone who only dialled later does not take the chat', async () => {
      const ten = phoneOf();
      await dialled(holderA, ten, { minutesAgo: 60, direction: 'inbound', answered: true });
      await dialled(holderB, ten);
      const id = await chat(owner1, 'manual', { phone: `+91${ten}` });
      await inbox.sweep(new Date());
      expect(await holderOf(id)).toBe(holderA.id);
      expect((await inboundFrom(id)).assignedStaffId).toBe(holderA.id);
    });

    it('the agent who talks moves the chat from one who only dialled; the first speaker who holds it keeps it', async () => {
      const ten = phoneOf();
      await dialled(holderA, ten, { minutesAgo: 60 });
      const id = await chat(null, null, { phone: `+91${ten}` });
      await inbox.sweep(new Date());
      expect(await holderOf(id)).toBe(holderA.id);
      await dialled(holderB, ten, { minutesAgo: 30, answered: true });
      await inbox.sweep(new Date());
      expect(await holderOf(id)).toBe(holderB.id);
      await dialled(holderA, ten, { answered: true });
      await inbox.sweep(new Date());
      expect(await holderOf(id)).toBe(holderB.id);
    });

    it('a chat handed over by hand after the switch stays even when another agent called the number', async () => {
      const ten = phoneOf();
      await dialled(holderA, ten);
      const id = await chat(holderB, 'manual', { phone: `+91${ten}`, assignedAt: new Date(Date.now() + 60_000) });
      await inbox.sweep(new Date());
      expect(await holderOf(id)).toBe(holderB.id);
    });

    it('a call made before the start date (28 Dec 2026, IST) does not move a chat', async () => {
      const [ten1, ten2] = [phoneOf(), phoneOf()];
      const before = new Date(CHAT_FOLLOWS_CALLS_FROM.getTime() - 60_000);
      await dialled(holderA, ten1, { at: before });
      await dialled(holderA, ten2, { at: before, answered: true, direction: 'inbound' });
      const ids = [await chat(owner1, 'manual', { phone: `+91${ten1}` }), await chat(owner1, 'manual', { phone: `+91${ten2}` })];
      await inbox.sweep(new Date());
      for (const id of ids) {
        expect(await holderOf(id)).toBe(owner1.id);
        expect((await inboundFrom(id)).assignedStaffId).toBe(owner1.id);
      }
    });

    it('with the switch off nothing of this applies: chats stay where they are', async () => {
      await setSwitch(ceo, 'off').expect(200);
      const ten = phoneOf();
      const seekerId = await seeker(holderA.id, ten);
      const id = await chat(agent, 'fair_share', { phone: `+91${ten}`, subject: { type: 'job_seeker', id: seekerId } });
      await dialled(holderB, ten);
      await inbox.sweep(new Date());
      expect(await holderOf(id)).toBe(agent.id);
    });
  });
});
