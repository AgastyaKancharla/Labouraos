import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../i18n/I18nProvider';
import { followCallResult } from '../../../phone/callResult';
import { outcomeGateStore } from '../../../phone/outcomeOwed';
import { ApiError } from '../../../lib/api/errors';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { outcomeKeys } from '../../shared/ContactOutcome/api';
import { readSkipped, useCallNext, usePlaceCall, type CallNextResult, type PlaceCallInput } from './api';

/** 409 OUTCOME_REQUIRED: the id of the answered call that still needs its outcome (owner, 21 Dec 2026). */
export function outcomeOwedBy(err: unknown): string | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const d = err.details as { code?: string; callRecordId?: string } | undefined;
  return d?.code === 'OUTCOME_REQUIRED' && typeof d.callRecordId === 'string' ? d.callRecordId : null;
}

/** The consent refusals in plain words: the server's own sentence names a database field. */
export function consentRefusal(err: unknown): string | null {
  if (!(err instanceof ApiError) || err.status !== 403) return null;
  if (/call_recording/.test(err.message)) return 'This person has not agreed to call recording, so this call cannot be placed. Finish their consent first.';
  if (/job_matching/.test(err.message)) return 'This person has not agreed to job matching yet, so we cannot call about jobs. Finish their consent first.';
  return null;
}

/**
 * Who has a Call button: a portal with the on-call page (call agents), and the CEO, who may place calls through the calling
 * system from anywhere (owner, 29 Dec 2026: "I don't see a button to call"). The server checks the role again.
 */
export function canPlaceCalls(portal: { key: string; screens: ReadonlyArray<{ id: string }> }): boolean {
  return portal.key === 'ceo' || portal.screens.some((s) => s.id === 'CA05-OnCall');
}

/**
 * Starting calls from any console screen. Every call goes through the
 * calling system (POST /calls rings the agent's phone first, then the
 * person). Owner, 28 Dec 2026: on the call agent console the agent stays on
 * the page they called from; the phone bar and the outcome box do the rest.
 * Follow-up and offer-reply calls have their own answer forms, so they (and
 * "Call next") still open the call's page.
 */
export function useCallActions() {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const to = useScreenPath();
  const portal = usePortal();
  const callAgent = portal.key === 'call-agent';
  /** The CEO has no on-call page: he stays where he is and the phone bar shows the call. */
  const hasCallPage = portal.screens.some((s) => s.id === 'CA05-OnCall');
  const qc = useQueryClient();
  const place = usePlaceCall();
  const next = useCallNext();

  const openCall = (callRecordId: string, back?: string) =>
    navigate(to('CA05-OnCall', { id: callRecordId }), { state: back ? { back } : undefined });

  const call = (input: PlaceCallInput, back?: string) =>
    place.mutate(input, {
      onSuccess: (res) => {
        outcomeGateStore.rememberIntent(null);
        if (!hasCallPage) {
          toast.success('Calling. Your own phone in this software rings first.');
          return;
        }
        if (callAgent) {
          followCallResult(res.callRecordId);
          const ownForm = back || input.relatedType === 'follow_up_task' || (input.purpose === 'offer' && input.relatedType === 'interview');
          if (!ownForm) return;
        }
        openCall(res.callRecordId, back);
      },
      onError: (err) => {
        // 21 Dec 2026: the last answered call has no outcome yet. With the outcome gate on, remember whom the agent tried to call
        // (the gate offers "Now call <name>" after the save, a button the agent presses) and let the gate open on this page.
        // With the gate off, the old call's outcome box opens on this page.
        const owed = outcomeOwedBy(err);
        if (owed) {
          toast.error(err instanceof ApiError ? err.message : '');
          if (outcomeGateStore.get().active) {
            outcomeGateStore.rememberIntent({
              subjectType: input.subjectType,
              subjectId: input.subjectId,
              purpose: input.purpose,
              relatedType: input.relatedType,
              relatedId: input.relatedId,
              extraNumberId: input.extraNumberId,
            });
            void qc.invalidateQueries({ queryKey: outcomeKeys.pending });
            return;
          }
          if (callAgent) outcomeGateStore.openBox(owed);
          else if (hasCallPage) openCall(owed);
          return;
        }
        toast.error(consentRefusal(err) ?? (err instanceof ApiError ? err.message : t('ca.call.failed')));
      },
    });

  const explainBlocked = (res: CallNextResult) => {
    switch (res.blocked) {
      case 'not_available':
        return t('ca.blocked.not_available');
      case 'nothing_to_call':
        return t('ca.blocked.nothing_to_call');
      default:
        return t('ca.blocked.call_refused', { message: res.message ?? '' });
    }
  };

  const callNext = () =>
    next.mutate(readSkipped(), {
      onSuccess: (res) => {
        if (res.placed && res.callRecordId) {
          if (callAgent) followCallResult(res.callRecordId);
          openCall(res.callRecordId);
          return;
        }
        if (res.outcomeRequiredCallId) {
          toast.error(res.message ?? '');
          if (outcomeGateStore.get().active) void qc.invalidateQueries({ queryKey: outcomeKeys.pending });
          else if (callAgent) outcomeGateStore.openBox(res.outcomeRequiredCallId);
          else openCall(res.outcomeRequiredCallId);
          return;
        }
        if (res.blocked === 'call_refused' && res.item) {
          toast.error(explainBlocked(res));
          navigate(to('CA04-Profile', { id: res.item.code ?? res.item.subjectId }));
          return;
        }
        toast.error(explainBlocked(res));
      },
      onError: (err) => toast.error(err instanceof ApiError ? err.message : t('ca.call.failed')),
    });

  return { call, callNext, placing: place.isPending, callingNext: next.isPending };
}
