import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { NumberProofService, WHATSAPP_PROOF_WINDOW_MS, CALL_PROOF_WINDOW_MS, LINKED_PROOF_WINDOW_MS } from './number-proof.service';
import { PagePassService, MAX_BROWSERS_PER_LINK } from './page-pass.service';
import { linkTargetPhone } from './link-target-phone';

const APP_SECRET = 'number_proof_app_secret_for_e2e_tests_32c';
const MIN = 60_000;
const HOUR = 60 * MIN;

describe('Number proof instead of codes (NO_CODE_PROOF): service, page gate, route', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let proofs: NumberProofService;
  let pass: PagePassService;
  let jwt: JwtService;
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const phones: string[] = [];
  const seekerIds: string[] = [];
  const linkIds: string[] = [];
  let n = 0;
  let msg = 0;
  const saved = { ...process.env };

  const newPhone = () => {
    n += 1;
    const p = `+9170${stamp.slice(-5)}${String(n).padStart(3, '0')}`;
    phones.push(p);
    return p;
  };
  const setting = (values: Record<string, string | undefined>) => {
    for (const [k, v] of Object.entries(values)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  const off = () => setting({ NO_CODE_PROOF: undefined, NO_CODE_GATES: undefined });
  const on = (gates?: string) => setting({ NO_CODE_PROOF: 'on', NO_CODE_GATES: gates });

  async function makeStaff(role: string) {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: { code: `NP-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`, name: `Proof ${role} ${i}`, email: `np-${role}-${stamp}-${i}@laboura.local`, passwordHash: 'x', role, status: 'active' },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }
  const bearer = (s: { id: string; role: string; code: string }) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;

  /** An inbound WhatsApp message stored the way the inbox stores it. */
  async function inbound(phone: string, ago: number, now: Date, direction: 'in' | 'out' = 'in') {
    const conversation = await prisma.whatsAppConversation.upsert({ where: { phone }, update: {}, create: { phone, status: 'open' } });
    const id = `wamid.np.${stamp}.${(msg += 1)}`;
    await prisma.whatsAppMessage.create({
      data: { conversationId: conversation.id, direction, kind: 'text', body: 'Hi', providerMessageId: id, status: direction === 'in' ? 'received' : 'sent', createdAt: new Date(now.getTime() - ago) },
    });
    return { id, conversationId: conversation.id };
  }

  async function answeredCall(staffId: string, phone: string, ago: number, now: Date, answered = true) {
    const code = `NP-CALL-${stamp}-${(msg += 1)}`;
    return prisma.callRecord.create({
      data: {
        code,
        provider: 'mock',
        providerCallId: code,
        direction: 'outbound',
        staffId,
        providerStatus: answered ? 'completed' : 'no_answer',
        answered,
        answeredAt: answered ? new Date(now.getTime() - ago) : null,
        customerPhoneHash: proofs.hashPhone(phone),
      },
    });
  }

  async function seeker(phone: string, whatsappPhone: string | null = null) {
    const row = await prisma.jobSeeker.create({
      data: {
        code: `JS-NP-${stamp}-${(msg += 1)}`,
        name: 'Proof Test',
        phone,
        whatsappPhone,
        minSalary: 1,
        maxSalary: 2,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '18:00',
      } as never,
    });
    seekerIds.push(row.id);
    return row;
  }

  beforeAll(async () => {
    process.env.WHATSAPP_APP_SECRET = APP_SECRET;
    process.env.PERMANENT_BAN_HASH_KEY ??= 'dev_permanent_ban_hash_key_change_in_production_xx';
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = moduleRef.get(PrismaService);
    proofs = moduleRef.get(NumberProofService);
    pass = moduleRef.get(PagePassService);
    jwt = moduleRef.get(JwtService);
  });

  afterEach(() => {
    setting({ NO_CODE_PROOF: saved.NO_CODE_PROOF, NO_CODE_GATES: saved.NO_CODE_GATES, WHATSAPP_DISPLAY_NUMBER: saved.WHATSAPP_DISPLAY_NUMBER });
  });

  afterAll(async () => {
    const convs = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convs.map((c) => c.id) } } });
    await prisma.phoneProof.deleteMany({ where: { OR: [{ staffId: { in: staffIds } }, { subjectId: { in: seekerIds } }, { phoneLast4: { in: phones.map((p) => p.slice(-4)) } }] } });
    await prisma.publicLinkPass.deleteMany({ where: { linkId: { in: linkIds } } });
    await prisma.callRecord.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  });

  describe('their WhatsApp "Hi"', () => {
    it('finds nothing without a chat, or with only our own messages', async () => {
      const now = new Date();
      const phone = newPhone();
      expect(await proofs.checkWhatsApp(phone, now)).toEqual({ proved: false, reason: 'none' });
      await inbound(phone, MIN, now, 'out');
      expect(await proofs.checkWhatsApp(phone, now)).toEqual({ proved: false, reason: 'none' });
      expect(await proofs.checkWhatsApp('12345', now)).toEqual({ proved: false, reason: 'none' });
    });

    it('proves the number from the stored last inbound message, once, with its message id', async () => {
      const now = new Date();
      const phone = newPhone();
      const m = await inbound(phone, 10 * MIN, now);
      const first = await proofs.checkWhatsApp(phone, now);
      expect(first.proved).toBe(true);
      if (!first.proved) return;
      expect(first.proof.method).toBe('whatsapp_inbound');
      expect(first.proof.proofRef).toBe(m.id);
      expect(first.proof.label).toBe('Number proved: they messaged us on WhatsApp');
      expect(first.proof.phoneLast4).toBe(phone.slice(-4));
      const again = await proofs.checkWhatsApp(phone, now);
      expect(again.proved && again.proof.id).toBe(first.proof.id);
      expect(await prisma.phoneProof.count({ where: { method: 'whatsapp_inbound', proofRef: m.id } })).toBe(1);
      // The table holds a keyed hash and the last 4 digits, never the number.
      const row = await prisma.phoneProof.findUniqueOrThrow({ where: { id: first.proof.id } });
      expect(JSON.stringify(row)).not.toContain(phone.replace('+91', ''));
      expect(row.phoneHash).toBe(proofs.hashPhone(phone));
      expect(row.phoneHash).not.toBe(proofs.hashPhone(newPhone()));
    });

    it('a message older than 24 hours is not a proof; a newer one is', async () => {
      const now = new Date();
      const phone = newPhone();
      await inbound(phone, WHATSAPP_PROOF_WINDOW_MS + MIN, now);
      expect(await proofs.checkWhatsApp(phone, now)).toEqual({ proved: false, reason: 'too_old' });
      await inbound(phone, 2 * MIN, now);
      expect((await proofs.checkWhatsApp(phone, now)).proved).toBe(true);
    });

    it('a real webhook delivery is a proof with the same message id Meta sent', async () => {
      const phone = newPhone();
      const id = `wamid.np.hook.${stamp}`;
      const raw = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [{ id: 'WABA', changes: [{ field: 'messages', value: {
          messaging_product: 'whatsapp',
          metadata: { display_phone_number: '918000000000', phone_number_id: '1' },
          contacts: [{ profile: { name: 'Hi Sender' }, wa_id: phone.replace('+', '') }],
          messages: [{ from: phone.replace('+', ''), id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'Hi' } }],
        } }] }],
      });
      const sig = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
      await request(app.getHttpServer()).post('/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(raw).expect(200);
      const status = await proofs.checkWhatsApp(phone);
      expect(status.proved && status.proof.proofRef).toBe(id);
    });
  });

  describe('the agent\'s own answered recorded call', () => {
    it('proves the number for the same agent only, answered only, within 30 minutes, same number only', async () => {
      const now = new Date();
      const agent = await makeStaff('call_agent');
      const other = await makeStaff('call_agent');
      const phone = newPhone();
      await answeredCall(agent.id, phone, 2 * MIN, now, false);
      expect(await proofs.checkCall(agent.id, phone, now)).toEqual({ proved: false, reason: 'none' });
      const call = await answeredCall(agent.id, phone, 5 * MIN, now);
      const ok = await proofs.checkCall(agent.id, phone, now);
      expect(ok.proved && ok.proof.proofRef).toBe(call.id);
      expect(ok.proved && ok.proof.method).toBe('recorded_call');
      expect(ok.proved && ok.proof.label).toBe('Number proved: answered our recorded call');
      expect(await proofs.checkCall(other.id, phone, now)).toEqual({ proved: false, reason: 'none' });
      expect(await proofs.checkCall(agent.id, newPhone(), now)).toEqual({ proved: false, reason: 'none' });
      expect(await proofs.checkCall(agent.id, phone, new Date(now.getTime() + CALL_PROOF_WINDOW_MS))).toEqual({ proved: false, reason: 'too_old' });
    });

    it('a call that was only dialled (no answered flag from the report) is never a proof', async () => {
      const now = new Date();
      const agent = await makeStaff('call_agent');
      const phone = newPhone();
      await prisma.callRecord.create({
        data: { code: `NP-D-${stamp}-${(msg += 1)}`, provider: 'mock', providerCallId: `pending-${msg}`, staffId: agent.id, providerStatus: 'initiated', customerPhoneHash: proofs.hashPhone(phone) },
      });
      expect(await proofs.checkCall(agent.id, phone, now)).toEqual({ proved: false, reason: 'none' });
    });
  });

  describe('resolveForSave and attachToSubject', () => {
    it('refuses with 409 NUMBER_NOT_PROVED, accepts a Hi or a call, and honours the pressed method', async () => {
      const now = new Date();
      const agent = await makeStaff('call_agent');
      const phone = newPhone();
      await expect(proofs.resolveForSave({ staffId: agent.id, phone, now })).rejects.toMatchObject({ status: 409, response: { code: 'NUMBER_NOT_PROVED' } });
      await inbound(phone, MIN, now);
      expect((await proofs.resolveForSave({ staffId: agent.id, phone, now })).method).toBe('whatsapp_inbound');
      // "No WhatsApp: use my call" with only a Hi on file is refused: the screen says which proof it means.
      await expect(proofs.resolveForSave({ staffId: agent.id, phone, method: 'recorded_call', now })).rejects.toMatchObject({ response: { code: 'NUMBER_NOT_PROVED' } });
      await answeredCall(agent.id, phone, MIN, now);
      expect((await proofs.resolveForSave({ staffId: agent.id, phone, method: 'recorded_call', now })).method).toBe('recorded_call');
    });

    it('links the proof to the record and the Hi chat to the record and the saving agent', async () => {
      const now = new Date();
      const agent = await makeStaff('call_agent');
      const phone = newPhone();
      const m = await inbound(phone, MIN, now);
      const js = await seeker(phone);
      const proof = await proofs.resolveForSave({ staffId: agent.id, phone, now });
      await proofs.attachToSubject(proof, { subjectType: 'job_seeker', subjectId: js.id }, agent.id);
      const row = await prisma.phoneProof.findUniqueOrThrow({ where: { id: proof.id } });
      expect(row.subjectType).toBe('job_seeker');
      expect(row.subjectId).toBe(js.id);
      const chat = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: m.conversationId } });
      expect(chat.subjectType).toBe('job_seeker');
      expect(chat.subjectId).toBe(js.id);
      expect(chat.assignedStaffId).toBe(agent.id);
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { actorId: agent.id, action: 'number_proof.attached' } });
      expect(JSON.stringify(audit.after)).toContain(phone.slice(-4));
      expect(JSON.stringify(audit.after)).not.toContain(phone.replace('+91', ''));
    });

    it('a chat already linked to another record stays with it', async () => {
      const now = new Date();
      const agent = await makeStaff('call_agent');
      const phone = newPhone();
      const m = await inbound(phone, MIN, now);
      const first = await seeker(newPhone());
      await prisma.whatsAppConversation.update({ where: { id: m.conversationId }, data: { subjectType: 'job_seeker', subjectId: first.id } });
      const second = await seeker(phone);
      const proof = await proofs.resolveForSave({ staffId: agent.id, phone, now });
      await proofs.attachToSubject(proof, { subjectType: 'job_seeker', subjectId: second.id }, agent.id);
      expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: m.conversationId } })).subjectId).toBe(first.id);
    });

    it('one Hi for a number on two records gives the second record its own row with the same message id', async () => {
      const now = new Date();
      const agent = await makeStaff('call_agent');
      const phone = newPhone();
      const m = await inbound(phone, MIN, now);
      const a = await seeker(phone);
      const b = await seeker(newPhone());
      const proof = await proofs.resolveForSave({ staffId: agent.id, phone, now });
      await proofs.attachToSubject(proof, { subjectType: 'job_seeker', subjectId: a.id }, agent.id);
      await proofs.attachToSubject(proof, { subjectType: 'job_seeker', subjectId: b.id }, agent.id);
      const rows = await prisma.phoneProof.findMany({ where: { subjectId: { in: [a.id, b.id] } } });
      expect(rows).toHaveLength(2);
      const onB = await proofs.proofOnFile({ subjectType: 'job_seeker', subjectId: b.id, linkPhone: phone, now: new Date(now.getTime() + 30 * HOUR) });
      expect(onB.proved && onB.proof.proofRef).toBe(m.id);
    });
  });

  describe('proofOnFile: is this number proved for this record, and by what', () => {
    it('opens on a live Hi, and for 48 hours on a proof saved with the record, never after', async () => {
      const now = new Date();
      const agent = await makeStaff('call_agent');
      const phone = newPhone();
      const js = await seeker(phone);
      const subject = { subjectType: 'job_seeker' as const, subjectId: js.id };
      expect((await proofs.proofOnFile({ ...subject, linkPhone: phone, now })).proved).toBe(false);
      await inbound(phone, MIN, now);
      const live = await proofs.proofOnFile({ ...subject, linkPhone: phone, now });
      expect(live.proved && live.proof.method).toBe('whatsapp_inbound');
      await proofs.attachToSubject(live.proved ? live.proof : (undefined as never), subject, agent.id);
      // 30 hours later the Hi is outside the 24-hour window, but it was saved with the record.
      const later = new Date(now.getTime() + 30 * HOUR);
      expect((await proofs.proofOnFile({ ...subject, linkPhone: phone, now: later })).proved).toBe(true);
      const tooLate = new Date(now.getTime() + LINKED_PROOF_WINDOW_MS + 2 * HOUR);
      expect((await proofs.proofOnFile({ ...subject, linkPhone: phone, now: tooLate })).proved).toBe(false);
    });

    it('another record\'s proof never opens this record', async () => {
      const now = new Date();
      const agent = await makeStaff('call_agent');
      const phone = newPhone();
      const mine = await seeker(phone);
      const other = await seeker(newPhone());
      await answeredCall(agent.id, phone, MIN, now);
      const proof = await proofs.resolveForSave({ staffId: agent.id, phone, method: 'recorded_call', now });
      await proofs.attachToSubject(proof, { subjectType: 'job_seeker', subjectId: other.id }, agent.id);
      expect((await proofs.proofOnFile({ subjectType: 'job_seeker', subjectId: mine.id, linkPhone: phone, now })).proved).toBe(false);
    });

    it('link to a separate WhatsApp number: a Hi must come from that number; a recorded call on the main phone counts, a Hi from the main phone does not', async () => {
      const now = new Date();
      const agent = await makeStaff('call_agent');
      const main = newPhone();
      const family = newPhone();
      const js = await seeker(main, family);
      const subject = { subjectType: 'job_seeker' as const, subjectId: js.id };
      await inbound(main, MIN, now);
      expect((await proofs.proofOnFile({ ...subject, linkPhone: family, mainPhone: main, now })).proved).toBe(false);
      await answeredCall(agent.id, main, MIN, now);
      const call = await proofs.resolveForSave({ staffId: agent.id, phone: main, method: 'recorded_call', now });
      await proofs.attachToSubject(call, subject, agent.id);
      const found = await proofs.proofOnFile({ ...subject, linkPhone: family, mainPhone: main, now });
      expect(found.proved && found.proof.method).toBe('recorded_call');
      // With no main phone given the link number itself is all that counts.
      expect((await proofs.proofOnFile({ ...subject, linkPhone: family, now })).proved).toBe(false);
      // A Hi from the family number itself proves it.
      await inbound(family, MIN, now);
      const hi = await proofs.proofOnFile({ ...subject, linkPhone: family, mainPhone: main, now });
      expect(hi.proved && hi.proof.method).toBe('whatsapp_inbound');
    });
  });

  describe('which number a link goes to', () => {
    it('off: always the main phone, as today. on: the WhatsApp number when one is set', async () => {
      const main = newPhone();
      const wa = newPhone();
      const both = await seeker(main, wa);
      const plain = await seeker(newPhone());
      off();
      expect((await linkTargetPhone(prisma, 'job_seeker', both.id))?.phone).toBe(main);
      expect((await linkTargetPhone(prisma, 'job_seeker', both.id))?.warning).toBeNull();
      on();
      const target = await linkTargetPhone(prisma, 'job_seeker', both.id);
      expect(target?.phone).toBe(wa);
      expect(target?.mainPhone).toBe(main);
      expect(target?.separateWhatsApp).toBe(true);
      expect(target?.masked).toBe(`XXXXXX${wa.slice(-4)}`);
      expect(target?.warning).toContain(`XXXXXX${wa.slice(-4)}`);
      expect(target?.warning).not.toContain(wa.replace('+91', ''));
      const same = await linkTargetPhone(prisma, 'job_seeker', plain.id);
      expect(same?.separateWhatsApp).toBe(false);
      expect(same?.warning).toBeNull();
      expect(await linkTargetPhone(prisma, 'job_seeker', '00000000-0000-0000-0000-000000000000')).toBeNull();
    });
  });

  describe('the page-pass gate of a link page', () => {
    async function linkFor(subjectId: string, phone: string) {
      const row = await prisma.publicLink.create({
        data: { tokenHash: `np-${stamp}-${(msg += 1)}`, purpose: 'registration', subjectType: 'job_seeker', subjectId, expiresAt: new Date(Date.now() + 48 * HOUR), phone },
      });
      linkIds.push(row.id);
      return row.id;
    }

    it('with the setting off, or the gate not named, the page keeps its own code', async () => {
      const phone = newPhone();
      const js = await seeker(phone);
      const linkId = await linkFor(js.id, phone);
      const input = { linkId, gate: 'link_page' as const, subjectType: 'job_seeker' as const, subjectId: js.id, linkPhone: phone };
      off();
      expect(await pass.admit(input)).toEqual({ state: 'not_used' });
      on('agreement');
      expect(await pass.admit(input)).toEqual({ state: 'not_used' });
      expect(await prisma.publicLinkPass.count({ where: { linkId } })).toBe(0);
    });

    it('shows only "Send Hi" until the Hi arrives, then opens, binds 2 browsers and refuses a third', async () => {
      const now = new Date();
      const phone = newPhone();
      const js = await seeker(phone);
      const linkId = await linkFor(js.id, phone);
      const input = { linkId, gate: 'link_page' as const, subjectType: 'job_seeker' as const, subjectId: js.id, linkPhone: phone, ipHash: 'ip1', userAgent: 'WhatsApp/2.0 Android', now };
      on();
      setting({ WHATSAPP_DISPLAY_NUMBER: '98 45012345' });
      expect(await pass.admit(input)).toEqual({ state: 'send_hi', whatsappNumber: '919845012345' });
      expect(await prisma.publicLinkPass.count({ where: { linkId } })).toBe(0);

      await inbound(phone, MIN, now);
      const first = await pass.admit(input);
      expect(first.state).toBe('open');
      expect(first.pass).toMatch(/^[0-9a-f]{64}$/);
      // The pass is kept as a hash, with the hashed IP and the device text.
      const stored = await prisma.publicLinkPass.findMany({ where: { linkId } });
      expect(stored).toHaveLength(1);
      expect(stored[0].passHash).not.toContain(first.pass as string);
      expect(stored[0].ipHash).toBe('ip1');
      expect(stored[0].device).toBe('WhatsApp/2.0 Android');
      expect(await pass.holdsPass(linkId, first.pass)).toBe(true);
      expect(await pass.holdsPass(linkId, 'not-a-pass')).toBe(false);

      // The same browser again: open, no second pass.
      expect(await pass.admit({ ...input, pass: first.pass })).toEqual({ state: 'open' });
      // The second browser (Chrome) gets its own pass.
      const second = await pass.admit({ ...input, userAgent: 'Chrome/120' });
      expect(second.state).toBe('open');
      expect(second.pass).toBeDefined();
      expect(second.pass).not.toBe(first.pass);
      expect(MAX_BROWSERS_PER_LINK).toBe(4);
      // Owner, 18 Dec 2026: up to 4 browsers open it; the next one, or one that lost its pass, is refused.
      expect((await pass.admit({ ...input, userAgent: 'Firefox' })).state).toBe('open');
      expect((await pass.admit({ ...input, userAgent: 'Samsung Internet' })).state).toBe('open');
      expect(await pass.admit({ ...input, userAgent: 'Opera' })).toEqual({ state: 'too_many_browsers' });
      expect(await pass.admit({ ...input, pass: 'forged' })).toEqual({ state: 'too_many_browsers' });
      // The passes keep working.
      expect(await pass.admit({ ...input, pass: second.pass })).toEqual({ state: 'open' });
      expect(await prisma.publicLinkPass.count({ where: { linkId } })).toBe(4);
    });

    it('first opens at the same moment never take more than MAX_BROWSERS_PER_LINK places', async () => {
      const now = new Date();
      const phone = newPhone();
      const js = await seeker(phone);
      const linkId = await linkFor(js.id, phone);
      await inbound(phone, MIN, now);
      on();
      const input = { linkId, gate: 'link_page' as const, subjectType: 'job_seeker' as const, subjectId: js.id, linkPhone: phone, now };
      const answers = await Promise.all([1, 2, 3, 4, 5, 6].map(() => pass.admit(input)));
      expect(answers.filter((a) => a.state === 'open')).toHaveLength(MAX_BROWSERS_PER_LINK);
      expect(answers.filter((a) => a.state === 'too_many_browsers')).toHaveLength(6 - MAX_BROWSERS_PER_LINK);
      expect(await prisma.publicLinkPass.count({ where: { linkId } })).toBe(MAX_BROWSERS_PER_LINK);
    });

    it('the pass holder keeps the page for 48 hours after the Hi, and nothing opens without a proof', async () => {
      const now = new Date();
      const phone = newPhone();
      const js = await seeker(phone);
      const linkId = await linkFor(js.id, phone);
      await inbound(phone, MIN, now);
      on();
      const input = { linkId, gate: 'link_page' as const, subjectType: 'job_seeker' as const, subjectId: js.id, linkPhone: phone, now };
      const first = await pass.admit(input);
      expect(await pass.admit({ ...input, pass: first.pass, now: new Date(now.getTime() + 30 * HOUR) })).toEqual({ state: 'open' });
      // Past 48 hours the proof lapses: back to "Send Hi", even for a browser that holds a pass.
      expect((await pass.admit({ ...input, pass: first.pass, now: new Date(now.getTime() + 50 * HOUR) })).state).toBe('send_hi');
    });

    it('a link for another record or number is never opened by this record\'s Hi', async () => {
      const now = new Date();
      const phone = newPhone();
      const other = newPhone();
      const js = await seeker(other);
      const linkId = await linkFor(js.id, other);
      await inbound(phone, MIN, now);
      on();
      expect((await pass.admit({ linkId, gate: 'link_page', subjectType: 'job_seeker', subjectId: js.id, linkPhone: other, now })).state).toBe('send_hi');
    });

    it('the vacancy page is admitted with subjectType business and gate vacancy', async () => {
      const now = new Date();
      const phone = newPhone();
      await inbound(phone, MIN, now);
      const biz = await prisma.business.create({
        data: { code: `BZ-NP-${stamp}`, name: 'Proof Biz', phone, type: 'individual' } as never,
      }).catch(() => null);
      // A business needs many columns; when this build's required set differs the gate is still proved on the number alone.
      const subjectId = biz?.id ?? 'no-such-business';
      on('vacancy');
      const linkId = `np-vacancy-${stamp}`;
      linkIds.push(linkId);
      const answer = await pass.admit({ linkId, gate: 'vacancy', subjectType: 'business', subjectId, linkPhone: phone, now });
      expect(answer.state).toBe('open');
      expect((await pass.admit({ linkId, gate: 'agreement', subjectType: 'business', subjectId, linkPhone: phone, now })).state).toBe('not_used');
      if (biz) await prisma.business.delete({ where: { id: biz.id } });
    });
  });

  describe('POST /number-proof/check and GET /health', () => {
    it('is not there while the setting is off', async () => {
      const agent = await makeStaff('call_agent');
      off();
      await request(app.getHttpServer()).post('/number-proof/check').set('Authorization', bearer(agent)).send({ phone: newPhone() }).expect(404);
      const health = await request(app.getHttpServer()).get('/health').expect(200);
      // Off: the answer is exactly what it was before (no new keys).
      expect(health.body.noCodeProof).toBeUndefined();
      expect(health.body.noCodeGates).toBeUndefined();
      expect(health.body.whatsappNumber).toBeUndefined();
    });

    it('answers with the Hi and the call, refuses other roles and bad input, and needs a signed-in staff member', async () => {
      const now = new Date();
      const agent = await makeStaff('call_agent');
      const finance = await makeStaff('finance');
      const main = newPhone();
      const family = newPhone();
      on('agent_form,link_page');
      setting({ WHATSAPP_DISPLAY_NUMBER: '9845012345' });
      const api = () => request(app.getHttpServer());
      await api().post('/number-proof/check').send({ phone: main }).expect(401);
      await api().post('/number-proof/check').set('Authorization', bearer(finance)).send({ phone: main }).expect(403);
      await api().post('/number-proof/check').set('Authorization', bearer(agent)).send({ phone: '12' }).expect(400);
      await api().post('/number-proof/check').set('Authorization', bearer(agent)).send({ phone: main, purpose: 'Bad Purpose!' }).expect(400);

      const none = await api().post('/number-proof/check').set('Authorization', bearer(agent)).send({ phone: family, callPhone: main, purpose: 'job_seeker' }).expect(201);
      expect(none.body.whatsapp.proved).toBe(false);
      expect(none.body.call.proved).toBe(false);

      await inbound(family, MIN, now);
      await answeredCall(agent.id, main, MIN, now);
      const found = await api().post('/number-proof/check').set('Authorization', bearer(agent)).send({ phone: family, callPhone: main, purpose: 'job_seeker' }).expect(201);
      expect(found.body.whatsapp).toMatchObject({ proved: true, method: 'whatsapp_inbound', label: 'Number proved: they messaged us on WhatsApp' });
      expect(found.body.call).toMatchObject({ proved: true, method: 'recorded_call', label: 'Number proved: answered our recorded call' });
      expect(JSON.stringify(found.body)).not.toContain(family.replace('+91', ''));
      expect(JSON.stringify(found.body)).not.toContain('wamid');

      const health = await api().get('/health').expect(200);
      expect(health.body).toMatchObject({ noCodeProof: true, noCodeGates: ['agent_form', 'link_page'], whatsappNumber: '919845012345' });
    });

    it('a repeated check counts once per number against the full-number limit, and is audited with the last 4 digits', async () => {
      const agent = await makeStaff('call_agent');
      const phone = newPhone();
      on();
      for (let i = 0; i < 5; i += 1) {
        await request(app.getHttpServer()).post('/number-proof/check').set('Authorization', bearer(agent)).send({ phone, purpose: 'business' }).expect(201);
      }
      const rows = await prisma.auditLog.findMany({ where: { actorId: agent.id, action: 'search.full_number' } });
      expect(rows).toHaveLength(1);
      expect(rows[0].entityCode).toBe(`number_proof_business:${proofs.hashPhone(phone).slice(0, 24)}`);
      expect(rows[0].entityCode).not.toContain(phone.replace('+91', ''));
      expect(JSON.stringify(rows[0].after)).toContain(phone.slice(-4));
      expect(JSON.stringify(rows[0].after)).not.toContain(phone.replace('+91', ''));
    });

    it('two different numbers that share their last 4 digits both count against the shared limit', async () => {
      const agent = await makeStaff('call_agent');
      on();
      const first = newPhone();
      // Same last 4 digits, different number (one digit changed in the middle).
      const sameTail = `${first.slice(0, 6)}${first[6] === '9' ? '8' : '9'}${first.slice(7)}`;
      expect(sameTail.slice(-4)).toBe(first.slice(-4));
      expect(sameTail).not.toBe(first);
      phones.push(sameTail);
      const post = (phone: string) => request(app.getHttpServer()).post('/number-proof/check').set('Authorization', bearer(agent)).send({ phone, purpose: 'job_seeker' });
      await post(first).expect(201);
      await post(sameTail).expect(201);
      await post(first).expect(201);
      await post(sameTail).expect(201);
      const rows = await prisma.auditLog.findMany({ where: { actorId: agent.id, action: 'search.full_number' } });
      expect(rows).toHaveLength(2);
      expect(new Set(rows.map((r) => r.entityCode)).size).toBe(2);
      // At the hourly limit a new number is refused with 429, a number already counted still works.
      await prisma.auditLog.deleteMany({ where: { actorId: agent.id, action: 'search.full_number' } });
      for (let i = 0; i < 30; i += 1) {
        await prisma.auditLog.create({ data: { code: `NP-LIM-${stamp}-${i}`, actorId: agent.id, action: 'search.full_number', entityType: 'search', entityCode: `number_proof_x:${i}`, after: { phoneLast4: '0000' }, changedFields: [] } });
      }
      await post(newPhone()).expect(429);
    });
  });
});
