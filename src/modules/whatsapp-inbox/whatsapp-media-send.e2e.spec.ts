import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'crypto';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { LiveEventsService, LiveMessage } from '../../common/live/live-events.service';
import { WHATSAPP_PROVIDER } from '../../common/whatsapp/whatsapp.interface';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { sharedMemoryAgreementDocumentStorage } from '../consent/agreement-document.storage';
import { chromeLikeWebm, packet } from '../../test-support/webm-opus-fixture';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';
import { cleanupWhatsAppData } from './whatsapp-retention';

const APP_SECRET = 'whatsapp_app_secret_for_e2e_tests_32ch';
/** Wednesday 14 July 2027, 11:00 IST: a date no other suite opens attendance days on. */
const DAY_11 = new Date('2027-07-14T05:30:00.000Z');
const DAY = new Date('2027-07-14T00:00:00.000Z');
const MIN = 60_000;
const MB = 1024 * 1024;

class FrozenClock {
  at = DAY_11;
  now(): Date {
    return this.at;
  }
}

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from('JFIF photo bytes'), Buffer.from([0xff, 0xd9])]);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer\n%%EOF\n');

describe('WhatsApp inbox: agents send photos, voice notes and files (18 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let live: LiveEventsService;
  const clock = new FrozenClock();
  const provider = new MockWhatsAppProvider();
  const storage = sharedMemoryAgreementDocumentStorage;
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const phones: string[] = [];
  let n = 0;
  let wamid = 0;
  const newPhone = () => {
    const p = `+9177${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
    phones.push(p);
    return p;
  };

  type S = { id: string; role: string; code: string };
  let ceo: S;
  let manager: S;
  let tl: S;
  let tl2: S;
  let agentA: S;
  let agentB: S;
  let fieldAgent: S;
  let finance: S;

  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const api = () => request(app.getHttpServer());

  async function makeStaff(role: string, boss?: S): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `WM-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`,
        name: `Media ${role} ${i}`,
        email: `wm-${role}-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('WhatsApp-Password-1', 4),
        role,
        status: 'active',
        teamLeadId: boss && (role === 'call_agent' || role === 'field_agent') ? boss.id : null,
        reportsToId: boss?.id ?? null,
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }

  /** A signed webhook delivery: the person writes, so the 24-hour window opens. */
  function deliver(phone: string, body = 'Hi, I need a job') {
    const from = phone.replace('+', '');
    const raw = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: 'WABA', changes: [{ field: 'messages', value: {
        messaging_product: 'whatsapp',
        metadata: { display_phone_number: '918000000000', phone_number_id: '1' },
        contacts: [{ profile: { name: 'Media Person' }, wa_id: from }],
        messages: [{ from, id: `wamid.media.${stamp}.${(wamid += 1)}`, timestamp: String(Math.floor(clock.now().getTime() / 1000)), type: 'text', text: { body } }],
      } }] }],
    });
    const sig = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    return api().post('/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(raw);
  }
  const conv = (phone: string) => prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone } });
  /** A new chat from a new person, assigned to agent A (the only one on shift). */
  async function newChat(): Promise<{ id: string; phone: string }> {
    const phone = newPhone();
    await deliver(phone).expect(200);
    const c = await conv(phone);
    expect(c.assignedStaffId).toBe(agentA.id);
    return { id: c.id, phone };
  }
  const sendMedia = (who: S, id: string, file: Buffer | null, name: string, type: string, caption?: string) => {
    const req = api().post(`/whatsapp/conversations/${id}/media`).set('Authorization', bearer(who));
    if (caption !== undefined) req.field('caption', caption);
    if (file) req.attach('file', file, { filename: name, contentType: type });
    else req.field('nothing', 'here');
    return req;
  };

  beforeAll(async () => {
    process.env.WHATSAPP_APP_SECRET = APP_SECRET;
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WHATSAPP_PROVIDER)
      .useValue(provider)
      .overrideProvider(WhatsAppInboxClock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    live = app.get(LiveEventsService);
    ceo = await makeStaff('ceo');
    manager = await makeStaff('manager', ceo);
    tl = await makeStaff('team_lead', manager);
    tl2 = await makeStaff('team_lead', manager);
    agentA = await makeStaff('call_agent', tl);
    agentB = await makeStaff('call_agent', tl);
    fieldAgent = await makeStaff('field_agent', tl);
    finance = await makeStaff('finance', ceo);
    await prisma.attendanceDay.create({ data: { staffId: agentA.id, date: DAY, loginAt: clock.now(), dayType: 'open' } });
  }, 120000);

  afterAll(async () => {
    const convs = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    const convIds = convs.map((c) => c.id);
    const kept = await prisma.whatsAppMessage.findMany({ where: { conversationId: { in: convIds }, mediaStoragePath: { not: null } }, select: { mediaStoragePath: true } });
    for (const k of kept) await storage.delete(k.mediaStoragePath!);
    await prisma.notification.deleteMany({ where: { OR: [{ recipientStaffId: { in: staffIds } }, { subjectId: { in: convIds } }] } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.messageLog.deleteMany({ where: { OR: [{ subjectId: { in: convIds } }, { relatedId: { in: convIds } }] } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('the agent sends a photo with a caption: sent to WhatsApp, kept, shown like incoming media, the chat moves and is told live', async () => {
    const chat = await newChat();
    clock.at = new Date(DAY_11.getTime() + 5 * MIN);
    const events: LiveMessage[] = [];
    const sub = live.streamFor(agentA.id).subscribe((e) => events.push(e));
    const before = provider.sentMedia.length;
    const res = await sendMedia(agentA, chat.id, JPEG, 'IMG_2041.jpg', 'image/jpeg', '  Our office  ').expect(200);
    sub.unsubscribe();
    expect(res.body).toEqual({ sent: true, id: expect.any(String) });

    // The mock got exactly the photo (type from the bytes), with the caption.
    expect(provider.sentMedia).toHaveLength(before + 1);
    const sent = provider.sentMedia[provider.sentMedia.length - 1]!;
    expect(sent).toMatchObject({ phone: chat.phone, kind: 'image', contentType: 'image/jpeg', caption: 'Our office', voice: false });
    expect(sent.data).toEqual(JPEG);

    const row = await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row).toMatchObject({
      direction: 'out', kind: 'other', body: '📷 Photo Our office', templateName: 'free_media', status: 'sent', sentByStaffId: agentA.id,
      mediaType: 'image', mediaContentType: 'image/jpeg', mediaFileName: null, providerMessageId: sent.messageId, mediaId: sent.mediaId,
    });
    expect(row.mediaStoragePath).toBe(`whatsapp-media/${chat.id}/${row.id}.jpg`);
    expect(await storage.get(row.mediaStoragePath!)).toEqual(JPEG);

    const c = await conv(chat.phone);
    expect(c).toMatchObject({ lastMessagePreview: '📷 Photo Our office', waitingSince: null });
    expect(c.lastMessageAt?.toISOString()).toBe(clock.now().toISOString());
    expect(c.lastOutboundAt?.toISOString()).toBe(clock.now().toISOString());
    expect(events).toContainEqual(expect.objectContaining({ type: 'whatsapp_update', data: expect.objectContaining({ conversationId: chat.id }) }));

    // The thread shows it like incoming media; the agent and a senior open it from where it is kept.
    const thread = await api().get(`/whatsapp/conversations/${chat.id}`).set('Authorization', bearer(agentA)).expect(200);
    const bubble = thread.body.messages.find((m: { id: string }) => m.id === row.id);
    expect(bubble).toMatchObject({ direction: 'out', kind: 'other', text: '📷 Photo Our office', media: { type: 'image' }, status: 'sent', by: expect.stringContaining('Media call_agent') });
    const opened = await api().get(`/whatsapp/messages/${row.id}/media`).set('Authorization', bearer(agentA)).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (d: Buffer) => chunks.push(d));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(opened.headers['content-type']).toBe('image/jpeg');
    expect(opened.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.from(opened.body as Buffer)).toEqual(JPEG);
    await api().get(`/whatsapp/messages/${row.id}/media`).set('Authorization', bearer(tl)).expect(200);
    // WhatsApp media sent: another agent or another team cannot open it (404)
    await api().get(`/whatsapp/messages/${row.id}/media`).set('Authorization', bearer(agentB)).expect(404);
    await api().get(`/whatsapp/messages/${row.id}/media`).set('Authorization', bearer(tl2)).expect(404);

    // Audited with ids and kinds only: never the caption, the file or the number.
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { actorId: agentA.id, action: 'whatsapp.media_sent', entityCode: chat.id } });
    expect(audit.after).toEqual({ messageId: row.id, kind: 'image', contentType: 'image/jpeg', voice: false, status: 'sent' });
    expect(JSON.stringify(audit)).not.toContain('Our office');
    expect(JSON.stringify(audit)).not.toContain(chat.phone.slice(-10));
  });

  it('a PDF keeps a clean file name; a Word file is told by its content', async () => {
    const chat = await newChat();
    const res = await sendMedia(agentA, chat.id, PDF, '../../Offer "letter".PDF', 'application/octet-stream', 'Your offer').expect(200);
    const row = await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row).toMatchObject({ mediaType: 'document', mediaContentType: 'application/pdf', mediaFileName: 'Offer letter.pdf', body: '📄 Document Your offer' });
    expect(provider.sentMedia[provider.sentMedia.length - 1]).toMatchObject({ kind: 'document', filename: 'Offer letter.pdf', caption: 'Your offer' });
    const thread = await api().get(`/whatsapp/conversations/${chat.id}`).set('Authorization', bearer(agentA)).expect(200);
    expect(thread.body.messages.find((m: { id: string }) => m.id === row.id).media).toEqual({ type: 'document', fileName: 'Offer letter.pdf' });

    const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('....[Content_Types].xml....word/document.xml....')]);
    const word = await sendMedia(agentA, chat.id, docx, 'rates.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document').expect(200);
    expect(await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: word.body.id } })).toMatchObject({ mediaFileName: 'rates.docx', mediaContentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  });

  it('a Chrome voice note (WebM/Opus) is remuxed into Ogg/Opus and goes as a voice note; audio takes no caption', async () => {
    const chat = await newChat();
    const webm = chromeLikeWebm(Array.from({ length: 50 }, (_, i) => packet(i, 50)));
    const res = await sendMedia(agentA, chat.id, webm, 'voice-note.webm', 'audio/webm;codecs=opus').expect(200);
    const sent = provider.sentMedia[provider.sentMedia.length - 1]!;
    expect(sent).toMatchObject({ kind: 'audio', contentType: 'audio/ogg', voice: true });
    expect(sent.data.subarray(0, 4).toString('latin1')).toBe('OggS');
    expect(sent.data.indexOf('OpusHead')).toBe(28);
    const row = await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row).toMatchObject({ mediaType: 'audio', mediaContentType: 'audio/ogg', body: '🎤 Voice message' });
    expect(row.mediaStoragePath).toMatch(/\.ogg$/);
    expect(await storage.get(row.mediaStoragePath!)).toEqual(sent.data);

    const withCaption = await sendMedia(agentA, chat.id, webm, 'voice-note.webm', 'audio/webm', 'listen').expect(400);
    expect(withCaption.body.code).toBe('NO_CAPTION_ON_AUDIO');
    const broken = await sendMedia(agentA, chat.id, chromeLikeWebm([Buffer.from([0x03])]), 'voice-note.webm', 'audio/webm').expect(422);
    expect(broken.body.code).toBe('VOICE_NOT_READY');
  });

  it('refuses a file over its limit, a wrong type by content and an empty request, in plain words, and keeps nothing', async () => {
    const chat = await newChat();
    const rowsBefore = await prisma.whatsAppMessage.count({ where: { conversationId: chat.id } });
    const sentBefore = provider.sentMedia.length;

    const bigPhoto = Buffer.concat([JPEG, Buffer.alloc(5 * MB)]);
    const tooBig = await sendMedia(agentA, chat.id, bigPhoto, 'big.jpg', 'image/jpeg').expect(413);
    expect(tooBig.body).toMatchObject({ code: 'FILE_TOO_BIG', message: 'Photos can be at most 5 MB on WhatsApp.' });
    const huge = await sendMedia(agentA, chat.id, Buffer.concat([PDF, Buffer.alloc(16 * MB)]), 'huge.pdf', 'application/pdf').expect(413);
    expect(huge.body).toMatchObject({ code: 'FILE_TOO_BIG' });
    expect(huge.body.message).toContain('16 MB');

    const fake = await sendMedia(agentA, chat.id, Buffer.from('#!/bin/sh\necho not a photo\n'), 'photo.jpg', 'image/jpeg').expect(415);
    expect(fake.body.code).toBe('UNSUPPORTED_FILE');
    expect(fake.body.message).toContain('WhatsApp cannot take this file');
    await sendMedia(agentA, chat.id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'x.png', 'image/png').expect(415);
    await sendMedia(agentA, chat.id, Buffer.from('GIF89a......'), 'x.gif', 'image/gif').expect(415);

    const none = await sendMedia(agentA, chat.id, null, '', '').expect(400);
    expect(none.body.code).toBe('NO_FILE');
    await sendMedia(agentA, chat.id, JPEG, 'a.jpg', 'image/jpeg', 'x'.repeat(1001)).expect(400);

    expect(await prisma.whatsAppMessage.count({ where: { conversationId: chat.id } })).toBe(rowsBefore);
    expect(provider.sentMedia.length).toBe(sentBefore);
  });

  it('outside the 24-hour window free media is refused (409 WINDOW_CLOSED: send a template)', async () => {
    const chat = await newChat();
    const at = clock.at;
    clock.at = new Date(at.getTime() + 25 * 60 * MIN);
    try {
      const res = await sendMedia(agentA, chat.id, JPEG, 'a.jpg', 'image/jpeg').expect(409);
      expect(res.body.code).toBe('WINDOW_CLOSED');
      expect(await prisma.whatsAppMessage.count({ where: { conversationId: chat.id, direction: 'out', templateName: 'free_media' } })).toBe(0);
    } finally {
      clock.at = at;
    }
  });

  it('who may send: the chat\'s agent and seniors who see it (the chat stays with the agent; its unread number goes); nobody else', async () => {
    const chat = await newChat();
    await prisma.whatsAppConversation.update({ where: { id: chat.id }, data: { unreadCount: 2 } });
    // WhatsApp media send: another agent's or another team's conversation is refused
    await sendMedia(agentB, chat.id, JPEG, 'a.jpg', 'image/jpeg').expect(404);
    await sendMedia(tl2, chat.id, JPEG, 'a.jpg', 'image/jpeg').expect(404);
    await sendMedia(fieldAgent, chat.id, JPEG, 'a.jpg', 'image/jpeg').expect(403);
    await sendMedia(finance, chat.id, JPEG, 'a.jpg', 'image/jpeg').expect(403);
    await api().post(`/whatsapp/conversations/${chat.id}/media`).attach('file', JPEG, 'a.jpg').expect(401);
    expect(await prisma.whatsAppMessage.count({ where: { conversationId: chat.id, templateName: 'free_media' } })).toBe(0);

    // A call agent who can see an unassigned chat (to take it) still may not send in it.
    const loose = await newChat();
    await prisma.whatsAppConversation.update({ where: { id: loose.id }, data: { assignedStaffId: null } });
    const peek = await sendMedia(agentB, loose.id, JPEG, 'a.jpg', 'image/jpeg').expect(403);
    expect(peek.body.code).toBe('NOT_YOURS');

    for (const senior of [tl, manager, ceo]) {
      const res = await sendMedia(senior, chat.id, JPEG, 'a.jpg', 'image/jpeg').expect(200);
      expect(await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: res.body.id } })).toMatchObject({ sentByStaffId: senior.id, status: 'sent' });
    }
    // Owner, 22 Dec 2026: an answer clears the unread number, a senior's too; it never takes the chat.
    expect(await conv(chat.phone)).toMatchObject({ assignedStaffId: agentA.id, unreadCount: 0 });
  });

  it('a failed send shows as failed and Retry sends it again from the kept file, once', async () => {
    const chat = await newChat();
    provider.refuseMedia('131053');
    let failedId: string;
    try {
      const res = await sendMedia(agentA, chat.id, JPEG, 'a.jpg', 'image/jpeg', 'Map to the office').expect(502);
      expect(res.body.code).toBe('SEND_FAILED');
      const failed = await prisma.whatsAppMessage.findFirstOrThrow({ where: { conversationId: chat.id, templateName: 'free_media' } });
      expect(failed).toMatchObject({ status: 'failed', errorCode: '131053', providerMessageId: null });
      expect(await storage.get(failed.mediaStoragePath!)).toEqual(JPEG);
      failedId = failed.id;
      const thread = await api().get(`/whatsapp/conversations/${chat.id}`).set('Authorization', bearer(agentA)).expect(200);
      expect(thread.body.messages.find((m: { id: string }) => m.id === failedId)).toMatchObject({ status: 'failed', errorText: 'WhatsApp did not deliver it', media: { type: 'image' } });
      // The wait did not stop: nothing reached the person.
      expect((await conv(chat.phone)).waitingSince).not.toBeNull();
    } finally {
      provider.clearRefused();
    }

    // WhatsApp media retry: another agent's conversation is refused (404)
    await api().post(`/whatsapp/messages/${failedId}/retry`).set('Authorization', bearer(agentB)).expect(404);
    await api().post(`/whatsapp/messages/${failedId}/retry`).set('Authorization', bearer(fieldAgent)).expect(403);
    await api().post(`/whatsapp/messages/${failedId}/retry`).set('Authorization', bearer(tl2)).expect(404);
    const sentBefore = provider.sentMedia.length;
    const ok = await api().post(`/whatsapp/messages/${failedId}/retry`).set('Authorization', bearer(agentA)).expect(200);
    expect(provider.sentMedia).toHaveLength(sentBefore + 1);
    expect(provider.sentMedia[sentBefore]).toMatchObject({ kind: 'image', caption: 'Map to the office' });
    expect(provider.sentMedia[sentBefore]!.data).toEqual(JPEG);
    const copy = await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: ok.body.id } });
    expect(copy).toMatchObject({ status: 'sent', body: '📷 Photo Map to the office', mediaStoragePath: (await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: failedId } })).mediaStoragePath });
    expect((await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: failedId } })).status).toBe('failed');
    const again = await api().post(`/whatsapp/messages/${failedId}/retry`).set('Authorization', bearer(agentA)).expect(409);
    expect(again.body.code).toBe('ALREADY_SENT');
    await api().post(`/whatsapp/messages/${copy.id}/retry`).set('Authorization', bearer(agentA)).expect(409);
    const audit = await prisma.auditLog.findMany({ where: { actorId: agentA.id, action: 'whatsapp.media_sent', entityCode: chat.id }, orderBy: { createdAt: 'asc' } });
    expect(audit.map((a) => a.after)).toEqual([
      { messageId: failedId, kind: 'image', contentType: 'image/jpeg', voice: false, status: 'failed' },
      { messageId: copy.id, kind: 'image', contentType: 'image/jpeg', voice: false, status: 'sent', retryOf: failedId },
    ]);
    expect((await conv(chat.phone)).waitingSince).toBeNull();
  });

  it('retention: the kept file and caption go with the message text (12 months; anonymised or stale leads at once); a dry run removes nothing', async () => {
    const chat = await newChat();
    const res = await sendMedia(agentA, chat.id, PDF, 'Rates.pdf', 'application/pdf', 'Rates for you').expect(200);
    const row = await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: res.body.id } });
    const path = row.mediaStoragePath!;
    const old = new Date(clock.now().getTime() - 400 * 24 * 60 * MIN);
    await prisma.whatsAppMessage.updateMany({ where: { conversationId: chat.id }, data: { createdAt: old } });
    await prisma.whatsAppConversation.update({ where: { id: chat.id }, data: { lastMessageAt: old, lastInboundAt: old } });
    const deleteFile = (p: string) => storage.delete(p);

    const dry = await cleanupWhatsAppData(prisma, clock.now(), true, async () => new Set(), deleteFile);
    expect(dry.mediaFilesDeleted).toBeGreaterThanOrEqual(1);
    expect(storage.has(path)).toBe(true);
    expect(await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ mediaStoragePath: path, mediaFileName: 'Rates.pdf' });

    await cleanupWhatsAppData(prisma, clock.now(), false, async () => new Set(), deleteFile);
    expect(storage.has(path)).toBe(false);
    expect(await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ body: null, mediaStoragePath: null, mediaFileName: null, mediaType: 'document' });
    const gone = await api().get(`/whatsapp/messages/${row.id}/media`).set('Authorization', bearer(agentA)).expect(410);
    expect(gone.body.code).toBe('MEDIA_GONE');

    // A lead nobody registered, silent for 23 months: its number goes, and with it every kept file, however recent.
    const stale = await newChat();
    const recent = await sendMedia(agentA, stale.id, JPEG, 'a.jpg', 'image/jpeg', 'Hello').expect(200);
    const recentPath = (await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: recent.body.id } })).mediaStoragePath!;
    const longAgo = new Date(clock.now().getTime() - 800 * 24 * 60 * MIN);
    await prisma.whatsAppConversation.update({ where: { id: stale.id }, data: { lastInboundAt: longAgo } });
    // A failed delete keeps the path for the next night.
    await cleanupWhatsAppData(prisma, clock.now(), false, async () => new Set(), async () => {
      throw new Error('storage down');
    });
    expect(storage.has(recentPath)).toBe(true);
    expect((await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: recent.body.id } })).mediaStoragePath).toBe(recentPath);
    const result = await cleanupWhatsAppData(prisma, clock.now(), false, async () => new Set(), deleteFile);
    expect(result.mediaFilesDeleted).toBeGreaterThanOrEqual(1);
    expect(storage.has(recentPath)).toBe(false);
    expect(await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id: recent.body.id } })).toMatchObject({ body: null, mediaStoragePath: null, mediaFileName: null });
    const anon = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: stale.id } });
    expect(anon.phone).toBe(`anon:${stale.id}`);
    phones.push(anon.phone);
  });
});
