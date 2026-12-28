import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../auth/AuthProvider';
import { api } from '../../../lib/api/client';
import { usePortal } from '../../../portals/PortalContext';
import { DRAFTS_EVENT, FORM_OF, readRecord, removeRecord, writeRecord, type DraftKind, type DraftRecord } from './draftStore';
import { openOnNextVisit } from './useDraft';
import type { MobileState } from './kit';

/**
 * Unfinished registrations (Master Guide rev 204, 21 Nov): in the call agent console the drafts kept in this browser
 * are also saved on the server (only that agent can read them), so they can be resumed from another browser. Any number
 * of them (owner, 28 Dec 2026): each is saved under its own slot, the draft's id.
 */
export interface ServerDraft {
  id: string;
  kind: DraftKind;
  slot?: string;
  name: string | null;
  phone: string | null;
  phoneVerified: boolean;
  data: Record<string, unknown>;
  updatedAt: string;
}

export const draftsKey = ['registration-drafts'] as const;

/** A server row with no slot (an older console's single draft of its kind) is listed as "legacy-<kind>". */
export const draftIdOf = (d: ServerDraft): string => d.slot || `legacy-${d.kind}`;
const slotOf = (id: string): string | undefined => (id.startsWith('legacy-') ? undefined : id);

export const draftsApi = {
  mine: () => api.get<{ drafts: ServerDraft[] }>('/registration-drafts'),
  save: (body: { kind: DraftKind; slot?: string; data: unknown; name: string | null; mobile: string | null; otpRequestId?: string | null }) =>
    api.put<ServerDraft>('/registration-drafts', body),
  discard: (kind: DraftKind, id: string) => api.delete<{ deleted: number }>('/registration-drafts', { query: { kind, slot: slotOf(id) } }),
};

/** What the create routes take for a resumed draft whose number was checked by OTP. */
export function draftOtpRequestId(kind: DraftKind): string {
  return `draft:${kind}`;
}

/** Drafts deleted in this tab: a save still on its way must not bring one back. */
const removed = new Set<string>();

const VERIFIED_PREFIX = 'laboura.draft.verified.';

function tabStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Resume: the number the draft keeps checked by OTP (this tab only). */
export function rememberResumedCheck(kind: DraftKind, staffId: string | undefined, mobile: string | null) {
  try {
    if (mobile) tabStore()?.setItem(`${VERIFIED_PREFIX}${kind}.${staffId ?? 'anon'}`, mobile);
    else tabStore()?.removeItem(`${VERIFIED_PREFIX}${kind}.${staffId ?? 'anon'}`);
  } catch {
    /* storage blocked: the number is checked again */
  }
}

function resumedCheck(kind: DraftKind, staffId: string | undefined): string | null {
  try {
    return tabStore()?.getItem(`${VERIFIED_PREFIX}${kind}.${staffId ?? 'anon'}`) ?? null;
  } catch {
    return null;
  }
}

/** 10 national digits of a mobile typed or stored any way ("+919845012345" → "9845012345"). */
export function nationalDigits(value: string | null | undefined): string {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/**
 * The form's first mobile state: a resumed draft whose number was checked by
 * OTP opens already checked (requestId "draft:<kind>"); otherwise unchecked.
 */
export function initialMobileState(kind: DraftKind, staffId: string | undefined, formMobile: string): MobileState {
  const checked = resumedCheck(kind, staffId);
  if (checked && formMobile && nationalDigits(checked) === nationalDigits(formMobile)) {
    return { mobile: formMobile, requestId: draftOtpRequestId(kind), verifiedAt: null };
  }
  return { mobile: formMobile, requestId: null, verifiedAt: null };
}

/** True only in the call agent console (drafts are the call agent's, not the CEO's or a Team Lead's). */
export function useConsoleDrafts(): boolean {
  const portal = usePortal();
  return portal.key === 'call-agent';
}

/**
 * Mirrors the form's draft on the server each time it is written in this browser (debounced). The OTP request id travels
 * only while the code is fresh, so the server can mark the number checked for this draft.
 */
export function useServerDraftSync(kind: DraftKind, draft: { id: string; saved: DraftRecord | null }, mobile: MobileState) {
  const enabled = useConsoleDrafts();
  const { session } = useAuth();
  const staffId = session?.staff.id;
  const queryClient = useQueryClient();
  const { saved, id } = draft;
  // A number proved without a code (NO_CODE_PROOF) has no code request to keep with the draft.
  const otpRequestId = mobile.requestId && !mobile.proof && !mobile.requestId.startsWith('draft:') ? mobile.requestId : null;
  const previous = useRef<string | null>(null);

  const forget = (draftId: string | null) => {
    rememberResumedCheck(kind, staffId, null);
    if (!draftId) return;
    removed.add(draftId);
    if (!enabled) return;
    void draftsApi
      .discard(kind, draftId)
      .then(() => queryClient.invalidateQueries({ queryKey: draftsKey }))
      .catch(() => undefined);
  };

  useEffect(() => {
    const before = previous.current;
    previous.current = saved?.id ?? null;
    if (!saved) {
      // Everything was rubbed out: the server copy goes too (a submit or Discard changes the id and calls forget).
      if (before === id) {
        forget(before);
        removed.delete(before);
      }
      return;
    }
    if (mobile.requestId !== draftOtpRequestId(kind)) rememberResumedCheck(kind, staffId, null);
    if (!enabled) return;
    const timer = setTimeout(() => {
      removed.delete(saved.id);
      draftsApi
        .save({ kind, slot: slotOf(saved.id), data: saved.data, name: saved.name, mobile: saved.mobile ?? (mobile.mobile || null), otpRequestId })
        .then(() => {
          // Discarded or submitted while this save was on its way.
          if (removed.has(saved.id)) return draftsApi.discard(kind, saved.id).then(() => undefined);
          return queryClient.invalidateQueries({ queryKey: draftsKey });
        })
        .catch(() => undefined);
    }, 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when a new copy is written or the number is checked
  }, [saved, enabled, otpRequestId]);

  return {
    /** After the registration is saved, or Discard on the form: the server copy of that draft goes too. */
    forget,
  };
}

/** The drafts list: this browser's and, in the call agent console, the server's. Newest first. */
export function mergeDrafts(local: DraftRecord[], server: ServerDraft[]): Array<DraftRecord & { server?: ServerDraft }> {
  const byId = new Map<string, DraftRecord & { server?: ServerDraft }>(local.map((r) => [r.id, r]));
  for (const d of server) {
    const id = draftIdOf(d);
    const mine = byId.get(id);
    if (mine && Date.parse(mine.updatedAt) >= Date.parse(d.updatedAt)) byId.set(id, { ...mine, server: d });
    else byId.set(id, { id, kind: d.kind, name: d.name, mobile: d.phone ?? (d.data.mobile as string) ?? null, section: mine?.section ?? null, updatedAt: d.updatedAt, data: d.data, server: d });
  }
  return [...byId.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export function useServerDraftList(): ServerDraft[] {
  const enabled = useConsoleDrafts();
  const { session } = useAuth();
  const drafts = useQuery({ queryKey: draftsKey, queryFn: draftsApi.mine, enabled: enabled && Boolean(session?.staff.id), retry: false, staleTime: 15_000 });
  return enabled ? (drafts.data?.drafts ?? []).filter((d) => !removed.has(draftIdOf(d))) : [];
}

/** Resume: the form opens with every field, and the number checked when the server draft kept it. */
export function prepareResume(draft: DraftRecord & { server?: ServerDraft }, staffId: string | undefined) {
  if (!readRecord(staffId, draft.id) || draft.server) {
    const { server: _server, ...record } = draft;
    writeRecord(staffId, record);
  }
  openOnNextVisit(FORM_OF[draft.kind], staffId, `id:${draft.id}`);
  rememberResumedCheck(draft.kind, staffId, draft.server?.phoneVerified ? draft.server.phone : null);
}

/** Discard from the list: this browser's copy and the server copy. */
export async function discardEverywhere(draft: DraftRecord, staffId: string | undefined, console: boolean) {
  removed.add(draft.id);
  removeRecord(staffId, draft.id);
  rememberResumedCheck(draft.kind, staffId, null);
  if (console) await draftsApi.discard(draft.kind, draft.id);
  window.dispatchEvent(new Event(DRAFTS_EVENT));
}
