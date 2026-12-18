import { useMutation, useQueryClient } from '@tanstack/react-query';
import { sessionStore } from '../../../auth/session';
import { refreshSession } from '../../../auth/refresh';
import { ApiError, apiErrorFromBody } from '../../../lib/api/errors';

/**
 * Agents send photos, voice notes and files (owner, 18 Dec 2026): POST /whatsapp/conversations/:id/media,
 * multipart (`file` and an optional `caption`). The server reads the file's real type from its bytes and
 * remuxes Chrome's WebM voice note into Ogg/Opus; the checks here only save a pointless upload.
 */

const MB = 1024 * 1024;
/** Meta's limits: photos 5 MB, everything else 16 MB. */
export const PHOTO_MAX_BYTES = 5 * MB;
export const FILE_MAX_BYTES = 16 * MB;
/** The longest voice note the screen records. */
export const VOICE_MAX_SECONDS = 120;
export const CAPTION_MAX = 1000;

export type PickedKind = 'image' | 'audio' | 'document' | 'video';

/** What the picker offers (the server still checks the bytes). */
export const ACCEPT = [
  'image/jpeg', 'image/png', '.jpg', '.jpeg', '.png',
  'application/pdf', '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  'audio/ogg', 'audio/mpeg', 'audio/aac', 'audio/mp4', 'audio/amr', '.ogg', '.opus', '.mp3', '.aac', '.m4a', '.amr',
  'video/mp4', 'video/3gpp', '.mp4', '.3gp',
].join(',');

const BY_EXTENSION: Record<string, PickedKind> = {
  jpg: 'image', jpeg: 'image', png: 'image',
  pdf: 'document', doc: 'document', docx: 'document', xls: 'document', xlsx: 'document', ppt: 'document', pptx: 'document',
  ogg: 'audio', opus: 'audio', mp3: 'audio', aac: 'audio', m4a: 'audio', amr: 'audio', webm: 'audio',
  mp4: 'video', '3gp': 'video',
};

/** The kind of a picked file by its name or type (null: WhatsApp will not take it). */
export function pickedKind(file: { name: string; type: string }): PickedKind | null {
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? '';
  const byName = BY_EXTENSION[ext];
  if (byName) return byName;
  const type = file.type.toLowerCase();
  if (type === 'image/jpeg' || type === 'image/png') return 'image';
  if (type === 'application/pdf') return 'document';
  if (/^audio\/(ogg|mpeg|aac|mp4|amr|webm)/.test(type)) return 'audio';
  if (type === 'video/mp4' || type === 'video/3gpp') return 'video';
  return null;
}

/** "2.4 MB" / "830 KB". */
export function sizeText(bytes: number): string {
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** "1:05". */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The first recording type this browser has that WhatsApp can take (Ogg/Opus straight, or WebM/Opus for the server to remux). */
export function recorderType(isTypeSupported: ((type: string) => boolean) | undefined): string | undefined {
  if (!isTypeSupported) return undefined;
  return ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm'].find((type) => {
    try {
      return isTypeSupported(type);
    } catch {
      return false;
    }
  });
}

async function postMediaOnce(path: string, form: FormData, token: string | null): Promise<Response> {
  try {
    return await fetch(path, {
      method: 'POST',
      body: form,
      headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError({ status: 0, messages: ['Could not reach Laboura. Check the internet connection and try again.'], isNetworkError: true });
  }
}

/** Sends one file; a 401 renews the session once, as the JSON client does. */
export async function postMedia(conversationId: string, file: Blob, fileName: string, caption?: string): Promise<{ sent: boolean; id: string }> {
  const path = `/whatsapp/conversations/${encodeURIComponent(conversationId)}/media`;
  const build = () => {
    const form = new FormData();
    if (caption) form.append('caption', caption);
    form.append('file', file, fileName);
    return form;
  };
  const token = sessionStore.token();
  let response = await postMediaOnce(path, build(), token);
  if (response.status === 401 && token && (await refreshSession()) === 'renewed') response = await postMediaOnce(path, build(), sessionStore.token());
  const text = await response.text();
  let parsed: unknown = undefined;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = text;
  }
  if (!response.ok) throw apiErrorFromBody(response.status, parsed);
  return parsed as { sent: boolean; id: string };
}

export function useSendMedia(conversationId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ file, fileName, caption }: { file: Blob; fileName: string; caption?: string }) => postMedia(conversationId, file, fileName, caption),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['whatsapp'] });
    },
    // A failed send leaves a failed row (with Retry) in the chat: show it.
    onError: () => {
      void client.invalidateQueries({ queryKey: ['whatsapp', 'thread', conversationId] });
    },
  });
}
