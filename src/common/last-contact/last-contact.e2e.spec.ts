import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { attachLastContact, contactKey, loadLastContact } from './last-contact';

/** WP7 (23 Dec 2026): the standard row's last call and last chat line, read from existing tables; chats only where the viewer may read them. */
describe('loadLastContact', () => {
  let prisma: PrismaService;
  const stamp = String(Date.now());
  const ids = { seekers: [] as string[], staff: [] as string[], convs: [] as string[] };
  let n = 0;
  const ten = () => `79${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ providers: [PrismaService] }).compile();
    prisma = mod.get(PrismaService);
  });
  afterAll(async () => {
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: ids.convs } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: ids.convs } } });
    await prisma.callRecord.deleteMany({ where: { subjectId: { in: ids.seekers } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: ids.seekers } } });
    await prisma.staff.deleteMany({ where: { id: { in: ids.staff } } });
    await prisma.$disconnect();
  });

  async function seeker(phone: string) {
    n += 1;
    const s = await prisma.jobSeeker.create({ data: { code: `JS-LC-${stamp}-${n}`, name: `Last Contact ${n}`, phone: `+91${phone}`, status: 'active', minSalary: 1000000, maxSalary: 1500000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '18:00' } as never });
    ids.seekers.push(s.id);
    return s;
  }
  async function staff(name: string) {
    n += 1;
    const s = await prisma.staff.create({ data: { code: `LC-${stamp}-${n}`, name, email: `lc-${stamp}-${n}@laboura.local`, passwordHash: 'x', role: 'call_agent', status: 'active' } as never });
    ids.staff.push(s.id);
    return s;
  }
  async function chat(phone: string, assignedStaffId: string | null, subject?: { type: string; id: string }) {
    const c = await prisma.whatsAppConversation.create({ data: { phone: `+91${phone}`, assignedStaffId, subjectType: subject?.type ?? null, subjectId: subject?.id ?? null, lastMessageAt: new Date('2031-03-12T05:00:00Z') } });
    ids.convs.push(c.id);
    await prisma.whatsAppMessage.create({ data: { conversationId: c.id, direction: 'in', kind: 'text', body: 'older', status: 'received', createdAt: new Date('2031-03-12T04:00:00Z') } });
    await prisma.whatsAppMessage.create({ data: { conversationId: c.id, direction: 'in', kind: 'text', body: 'Can I come tomorrow?', status: 'received', createdAt: new Date('2031-03-12T05:00:00Z') } });
    return c;
  }
  const call = (subjectId: string, over: Record<string, unknown>) => {
    n += 1;
    return prisma.callRecord.create({ data: { code: `LC-C-${stamp}-${n}`, provider: 'mock', providerCallId: `lc-${stamp}-${n}`, providerStatus: 'completed', answered: true, direction: 'outbound', subjectType: 'job_seeker', subjectId, ...over } as never });
  };

  it('gives the newest call and the newest chat line, found by the number when the chat is not linked', async () => {
    const agent = await staff('Sneha Agent');
    const p = ten();
    const s = await seeker(p);
    await call(s.id, { staffId: agent.id, createdAt: new Date('2031-03-10T05:00:00Z') });
    await call(s.id, { staffId: agent.id, answered: false, createdAt: new Date('2031-03-12T06:00:00Z'), startedAt: new Date('2031-03-12T06:00:00Z') });
    await call(s.id, { staffId: agent.id, providerStatus: 'failed', createdAt: new Date('2031-03-13T06:00:00Z') });
    await chat(p, null);
    const got = (await loadLastContact(prisma, [{ type: 'job_seeker', id: s.id }])).get(contactKey('job_seeker', s.id))!;
    expect(got.call).toEqual({ at: '2031-03-12T06:00:00.000Z', direction: 'out', answered: false, by: 'Sneha Agent' });
    expect(got.chat).toEqual({ from: 'them', at: '2031-03-12T05:00:00.000Z', text: 'Can I come tomorrow?' });
  });

  it('keeps another agent\'s chat words hidden but shows a chat nobody holds; the CEO reads all; a person with nothing has none', async () => {
    const mine = await staff('Mine');
    const other = await staff('Other');
    const a = await seeker(ten());
    const b = await seeker(ten());
    const c = await seeker(ten());
    await chat(a.phone.slice(3), other.id, { type: 'job_seeker', id: a.id });
    await chat(b.phone.slice(3), null, { type: 'job_seeker', id: b.id });
    const subjects = [a, b, c].map((s) => ({ type: 'job_seeker' as const, id: s.id }));
    const agentView = await loadLastContact(prisma, subjects, { chatPeople: [mine.id] });
    expect(agentView.get(contactKey('job_seeker', a.id))!.chat).toBeNull();
    expect(agentView.get(contactKey('job_seeker', b.id))!.chat?.text).toBe('Can I come tomorrow?');
    expect(agentView.get(contactKey('job_seeker', c.id))).toEqual({ call: null, chat: null });
    const ceoView = await loadLastContact(prisma, subjects, { chatPeople: null });
    expect(ceoView.get(contactKey('job_seeker', a.id))!.chat?.text).toBe('Can I come tomorrow?');
    expect(JSON.stringify([...ceoView.values()])).not.toMatch(/\+91|₹|paise/i);
  });

  it('attachLastContact keeps every field of a row and adds lastContact (null with no subject)', async () => {
    const s = await seeker(ten());
    const rows = await attachLastContact(prisma, [{ id: s.id, name: 'X' }, { id: 'none', name: 'Y' }], (r) => (r.id === 'none' ? null : { type: 'job_seeker', id: r.id }));
    expect(rows[0]).toMatchObject({ id: s.id, name: 'X', lastContact: { call: null, chat: null } });
    expect(rows[1]).toMatchObject({ id: 'none', lastContact: null });
  });
});
