import { BadRequestException } from '@nestjs/common';

/**
 * Chat labels (owner, 18 Dec 2026): a fixed set an agent or a senior puts on a WhatsApp chat so it can be
 * found again (list filter chips, small coloured tags). Not personal data; kept when the chat closes or
 * reopens, cleared with the chat's other fields on anonymisation (whatsapp-retention.ts).
 * The web app keeps the same three names (CA18-WhatsApp/QuickReplies.tsx `CHAT_LABELS`).
 */
export const WHATSAPP_LABELS = ['paid', 'vacancy', 'future'] as const;
export type WhatsAppLabel = (typeof WHATSAPP_LABELS)[number];

/** The English names shown on the screen. */
export const WHATSAPP_LABEL_NAMES: Record<WhatsAppLabel, string> = { paid: 'Paid', vacancy: 'Vacancy', future: 'Future' };

export function isWhatsAppLabel(value: unknown): value is WhatsAppLabel {
  return typeof value === 'string' && (WHATSAPP_LABELS as readonly string[]).includes(value);
}

/** A label from a request (body or ?label=); anything outside the fixed set is 400. */
export function parseWhatsAppLabel(value: unknown, name = 'label'): WhatsAppLabel {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : value;
  if (!isWhatsAppLabel(text)) throw new BadRequestException(`${name} must be one of ${WHATSAPP_LABELS.join(', ')}`);
  return text;
}

/** The stored labels in the fixed order, unknown or repeated values left out (the column is plain text). */
export function orderedLabels(stored: readonly string[] | null | undefined): WhatsAppLabel[] {
  const have = new Set(stored ?? []);
  return WHATSAPP_LABELS.filter((l) => have.has(l));
}
