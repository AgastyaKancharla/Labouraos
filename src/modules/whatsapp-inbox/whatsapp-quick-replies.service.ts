import { BadRequestException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, WhatsAppQuickReply } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { codedError } from '../../common/http/coded-error';

/** Lower-case letters, digits and dashes, starting with a letter or digit ("video", "call-back"). */
export const QUICK_REPLY_SHORTCUT = /^[a-z0-9][a-z0-9-]{0,29}$/;
export const QUICK_REPLY_TITLE_MAX = 60;
/** The same limit as a typed reply (WhatsAppInboxService.reply). */
export const QUICK_REPLY_TEXT_MAX = 1000;
/** A sane ceiling for one row of buttons and the management list. */
export const QUICK_REPLIES_MAX = 100;

export interface QuickReplyActor {
  id: string;
  role: string;
}

export interface QuickReplyView {
  id: string;
  shortcut: string;
  title: string;
  text: string;
  sortOrder: number;
  active: boolean;
  updatedAt: string;
}

function view(row: WhatsAppQuickReply): QuickReplyView {
  return { id: row.id, shortcut: row.shortcut, title: row.title, text: row.text, sortOrder: row.sortOrder, active: row.active, updatedAt: row.updatedAt.toISOString() };
}

/** What the audit log keeps of a quick reply: everything (it is wording, not personal data). */
function snapshot(row: WhatsAppQuickReply): Record<string, unknown> {
  return { shortcut: row.shortcut, title: row.title, text: row.text, sortOrder: row.sortOrder, active: row.active };
}

/** "/Video " and "video" are the same shortcut; anything but lower-case letters, digits and dashes is 400. */
export function parseShortcut(value: unknown): string {
  const text = typeof value === 'string' ? value.trim().replace(/^\//, '').toLowerCase() : '';
  if (!QUICK_REPLY_SHORTCUT.test(text)) {
    throw new BadRequestException('The shortcut is 1 to 30 lower-case letters, digits or dashes, for example video');
  }
  return text;
}

export function parseTitle(value: unknown): string {
  const text = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!text) throw new BadRequestException('Give the quick reply a name');
  if (text.length > QUICK_REPLY_TITLE_MAX) throw new BadRequestException(`The name is at most ${QUICK_REPLY_TITLE_MAX} characters`);
  return text;
}

/** Any language (Kannada included); line breaks are kept, spaces at the ends are not. */
export function parseText(value: unknown): string {
  const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
  if (!text) throw new BadRequestException('Type the words of the quick reply');
  if ([...text].length > QUICK_REPLY_TEXT_MAX) throw new BadRequestException(`A quick reply is at most ${QUICK_REPLY_TEXT_MAX} characters`);
  return text;
}

function parseActive(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new BadRequestException('active must be true or false');
  return value;
}

const isUniqueClash = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
const shortcutTaken = () => codedError(HttpStatus.CONFLICT, 'SHORTCUT_TAKEN', 'Another quick reply already has this shortcut.');

/**
 * Quick replies (owner, 18 Dec 2026): saved answers agents put into the WhatsApp composer with one tap.
 * Everyone who answers in the inbox reads the switched-on ones; the CEO and the Manager add, edit, reorder
 * and switch them off (the controller's roles), each change audited with its before and after values.
 * Nothing here sends a message: the agent checks the text in the composer and sends it as a reply.
 */
@Injectable()
export class WhatsAppQuickRepliesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The switched-on ones, in their order, for the composer. */
  async active(): Promise<{ rows: QuickReplyView[] }> {
    const rows = await this.prisma.whatsAppQuickReply.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] });
    return { rows: rows.map(view) };
  }

  /** Every one, switched off too, for the management screen. */
  async all(): Promise<{ rows: QuickReplyView[] }> {
    const rows = await this.prisma.whatsAppQuickReply.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] });
    return { rows: rows.map(view) };
  }

  async create(actor: QuickReplyActor, body: Record<string, unknown> | undefined): Promise<QuickReplyView> {
    const shortcut = parseShortcut(body?.shortcut);
    const title = parseTitle(body?.title);
    const text = parseText(body?.text);
    const active = body?.active === undefined ? true : parseActive(body.active);
    const count = await this.prisma.whatsAppQuickReply.count();
    if (count >= QUICK_REPLIES_MAX) throw codedError(HttpStatus.CONFLICT, 'TOO_MANY', `There are already ${QUICK_REPLIES_MAX} quick replies. Switch one off and change its words instead.`);
    if (await this.prisma.whatsAppQuickReply.findUnique({ where: { shortcut }, select: { id: true } })) throw shortcutTaken();
    const last = await this.prisma.whatsAppQuickReply.aggregate({ _max: { sortOrder: true } });
    const sortOrder = (last._max.sortOrder ?? 0) + 1;
    let row: WhatsAppQuickReply;
    try {
      row = await this.prisma.whatsAppQuickReply.create({
        data: { shortcut, title, text, active, sortOrder, createdByStaffId: actor.id, updatedByStaffId: actor.id },
      });
    } catch (error) {
      if (isUniqueClash(error)) throw shortcutTaken();
      throw error;
    }
    await this.audit.log({
      actorId: actor.id,
      action: 'whatsapp.quick_reply_created',
      entityType: 'whatsapp_quick_reply',
      entityCode: row.id,
      before: null,
      after: snapshot(row),
    });
    return view(row);
  }

  /** Change the shortcut, name or words, or switch it off / on. Only the fields sent change. */
  async update(actor: QuickReplyActor, id: string, body: Record<string, unknown> | undefined): Promise<QuickReplyView> {
    const current = typeof id === 'string' && id.length <= 64 ? await this.prisma.whatsAppQuickReply.findUnique({ where: { id } }) : null;
    if (!current) throw new NotFoundException('Quick reply not found');
    const shortcut = body?.shortcut === undefined ? current.shortcut : parseShortcut(body.shortcut);
    const title = body?.title === undefined ? current.title : parseTitle(body.title);
    const text = body?.text === undefined ? current.text : parseText(body.text);
    const active = body?.active === undefined ? current.active : parseActive(body.active);
    const changed = [
      shortcut !== current.shortcut ? 'shortcut' : null,
      title !== current.title ? 'title' : null,
      text !== current.text ? 'text' : null,
      active !== current.active ? 'active' : null,
    ].filter((f): f is string => Boolean(f));
    if (changed.length === 0) return view(current);
    if (shortcut !== current.shortcut && (await this.prisma.whatsAppQuickReply.findUnique({ where: { shortcut }, select: { id: true } }))) throw shortcutTaken();
    let row: WhatsAppQuickReply;
    try {
      row = await this.prisma.whatsAppQuickReply.update({ where: { id: current.id }, data: { shortcut, title, text, active, updatedByStaffId: actor.id } });
    } catch (error) {
      if (isUniqueClash(error)) throw shortcutTaken();
      throw error;
    }
    await this.audit.log({
      actorId: actor.id,
      action: changed.length === 1 && changed[0] === 'active' ? (active ? 'whatsapp.quick_reply_switched_on' : 'whatsapp.quick_reply_switched_off') : 'whatsapp.quick_reply_updated',
      entityType: 'whatsapp_quick_reply',
      entityCode: row.id,
      before: snapshot(current),
      after: snapshot(row),
      changedFields: changed,
    });
    return view(row);
  }

  /** The new order: every quick reply's id, each once (switched-off ones too). The list changed meanwhile = 409. */
  async reorder(actor: QuickReplyActor, ids: unknown): Promise<{ rows: QuickReplyView[] }> {
    if (!Array.isArray(ids) || ids.length === 0 || ids.some((v) => typeof v !== 'string') || ids.length > QUICK_REPLIES_MAX) {
      throw new BadRequestException('ids must be the list of quick reply ids in the new order');
    }
    const order = ids as string[];
    if (new Set(order).size !== order.length) throw new BadRequestException('Each quick reply comes once in the order');
    const result = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.whatsAppQuickReply.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] });
      const known = new Set(rows.map((r) => r.id));
      if (rows.length !== order.length || order.some((id) => !known.has(id))) {
        throw codedError(HttpStatus.CONFLICT, 'LIST_CHANGED', 'The list of quick replies changed. Reload and try again.');
      }
      const before = rows.map((r) => r.shortcut);
      for (const [index, id] of order.entries()) {
        const row = rows.find((r) => r.id === id)!;
        if (row.sortOrder !== index + 1) await tx.whatsAppQuickReply.update({ where: { id }, data: { sortOrder: index + 1, updatedByStaffId: actor.id } });
      }
      const after = order.map((id) => rows.find((r) => r.id === id)!.shortcut);
      return { before, after };
    });
    if (result.before.join(',') !== result.after.join(',')) {
      await this.audit.log({
        actorId: actor.id,
        action: 'whatsapp.quick_replies_reordered',
        entityType: 'whatsapp_quick_reply',
        entityCode: 'order',
        before: { order: result.before },
        after: { order: result.after },
      });
    }
    return this.all();
  }
}
