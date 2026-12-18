import {
  AgreementDocumentStorage,
  SupabaseAgreementDocumentStorage,
  sharedMemoryAgreementDocumentStorage,
} from '../consent/agreement-document.storage';

/**
 * Photos, voice notes and files an agent sent on WhatsApp (owner, 18 Dec 2026), kept so the agent and
 * seniors can open them again in the chat. Private, in the same document store as signed agreements,
 * staff papers and expense bills (Supabase Storage when AGREEMENT_STORAGE_MODE is "supabase", which
 * production requires; the server's memory otherwise, for laptops and tests), under `whatsapp-media/`.
 * That bucket is already in the nightly file backup. Read only through GET /whatsapp/messages/:id/media
 * by someone who may see the chat; removed with the message text (whatsapp-retention.ts).
 */
export const WHATSAPP_MEDIA_STORAGE = 'WHATSAPP_MEDIA_STORAGE';
export type WhatsAppMediaStorage = AgreementDocumentStorage;

export function whatsappMediaStorageFactory(): WhatsAppMediaStorage {
  return process.env.AGREEMENT_STORAGE_MODE === 'supabase' ? new SupabaseAgreementDocumentStorage() : sharedMemoryAgreementDocumentStorage;
}

/** Where one sent file is kept: `whatsapp-media/<conversation id>/<message id>.<ext>`. */
export function whatsappMediaPath(conversationId: string, messageId: string, extension: string): string {
  return `whatsapp-media/${conversationId}/${messageId}.${extension}`;
}

/** Only paths this feature wrote are ever read or deleted through it. */
export function isWhatsAppMediaPath(path: string | null | undefined): path is string {
  return typeof path === 'string' && /^whatsapp-media\/[A-Za-z0-9-]{1,64}\/[A-Za-z0-9-]{1,64}\.[a-z0-9]{1,8}$/.test(path);
}
