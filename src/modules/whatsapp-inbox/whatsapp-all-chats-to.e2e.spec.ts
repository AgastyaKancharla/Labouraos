import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WhatsAppInboxService } from './whatsapp-inbox.service';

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

  async function chat(holder: S | null, reason: string | null, options: { waiting?: boolean; status?: string; assignedAt?: Date } = {}) {
    n += 1;
    const now = new Date();
    const c = await prisma.whatsAppConversation.create({
      data: {
        phone: `+9171${stamp.slice(-6)}${String(n).padStart(2, '0')}`,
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
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: chatIds } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: chatIds } } });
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
});
