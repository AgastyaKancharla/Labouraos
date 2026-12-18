import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../auth/AuthProvider';
import { api } from '../../../lib/api/client';
import { addDaysToKey, istDateKey, istLocalInputToIso, istStartOfDay } from '../../../lib/format/date';
import { seedRegistrationDraft } from '../CA18-WhatsApp/api';

/**
 * "Call back later" leads (owner, 19 Dec 2026): someone on a call gave part of their details, then said no, hung up or
 * stopped picking up. The agent saves the form with a time to call back. It is NOT a job seeker and never counts as a
 * registration; Resume opens the registration form with what was typed, and saving that registration closes the lead.
 */
export interface CallbackLead {
  id: string;
  kind: 'job_seeker';
  name: string | null;
  /** Canonical +91…; call agents see whole numbers. */
  phone: string;
  data: Record<string, unknown>;
  note: string | null;
  callBackAt: string;
  overdue: boolean;
  status: 'open' | 'done' | 'dropped';
  registered: { id: string; code: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface SaveLeadBody {
  data: unknown;
  name: string | null;
  mobile: string;
  note: string | null;
  callBackAt: string;
}

export const callbackLeadsKey = ['callback-leads'] as const;

export const callbackLeadsApi = {
  mine: () => api.get<{ leads: CallbackLead[] }>('/callback-leads'),
  create: (body: SaveLeadBody) => api.post<CallbackLead>('/callback-leads', { kind: 'job_seeker', ...body }),
  update: (id: string, body: Partial<SaveLeadBody>) => api.patch<CallbackLead>(`/callback-leads/${encodeURIComponent(id)}`, body),
  done: (id: string, jobSeekerId?: string | null) => api.post<{ id: string }>(`/callback-leads/${encodeURIComponent(id)}/done`, jobSeekerId ? { jobSeekerId } : {}),
  drop: (id: string) => api.post<{ id: string }>(`/callback-leads/${encodeURIComponent(id)}/drop`, {}),
};

export function useCallbackLeads(enabled = true) {
  return useQuery({ queryKey: callbackLeadsKey, queryFn: callbackLeadsApi.mine, enabled, retry: false });
}

export function useInvalidateCallbackLeads() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: callbackLeadsKey });
}

/** The quick choices of the dialog. */
export type WhenChoice = 'hour' | 'evening' | 'tomorrow' | 'pick';

const HOUR_MS = 60 * 60 * 1000;

/** "This evening 6 PM" is offered until 5:30 PM India time. */
export function eveningOffered(now: Date): boolean {
  return now.getTime() < istStartOfDay(istDateKey(now)).getTime() + 17.5 * HOUR_MS;
}

/** The call-back time (ISO) of a choice, or '' when a picked time is missing or not later than now. */
export function callBackAtOf(choice: WhenChoice, now: Date, picked: string): string {
  const today = istStartOfDay(istDateKey(now)).getTime();
  switch (choice) {
    case 'hour':
      return new Date(now.getTime() + HOUR_MS).toISOString();
    case 'evening':
      return new Date(today + 18 * HOUR_MS).toISOString();
    case 'tomorrow':
      return new Date(istStartOfDay(addDaysToKey(istDateKey(now), 1)).getTime() + 10 * HOUR_MS).toISOString();
    case 'pick': {
      const iso = istLocalInputToIso(picked);
      return iso && new Date(iso).getTime() > now.getTime() ? iso : '';
    }
  }
}

/** "9845012345" from "+919845012345". */
export function tenDigits(phone: string | null | undefined): string {
  const d = String(phone ?? '').replace(/\D/g, '');
  return d.length > 10 ? d.slice(-10) : d;
}

/** "Electrician · JP Nagar" from what was typed (either part may be missing). */
export function workLine(data: Record<string, unknown>, otherTrade: string): string {
  const trades = Array.isArray(data.trades) ? (data.trades as Array<Record<string, unknown>>) : [];
  const first = trades[0];
  const trade = first ? (first.trade === otherTrade ? String(first.other ?? '').trim() : String(first.trade ?? '').trim()) : '';
  const place = data.place && typeof data.place === 'object' ? (data.place as Record<string, unknown>) : null;
  const area = place && typeof place.area === 'string' ? place.area.trim() : '';
  return [trade, area].filter(Boolean).join(' · ');
}

const RESUME_PREFIX = 'laboura.callbackLead.resume.';

function tabStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function resumeKey(staffId: string | undefined) {
  return `${RESUME_PREFIX}${staffId ?? 'anon'}`;
}

/** Resume: the registration form opens with what was typed, and remembers (this tab) which lead it came from. */
export function prepareCallbackResume(lead: CallbackLead, staffId: string | undefined) {
  seedRegistrationDraft('job-seeker', staffId, { ...lead.data, mobile: tenDigits((lead.data.mobile as string | undefined) || lead.phone) });
  try {
    tabStore()?.setItem(resumeKey(staffId), lead.id);
  } catch {
    /* storage blocked: the lead is closed by hand */
  }
}

function readResumed(staffId: string | undefined): string | null {
  try {
    return tabStore()?.getItem(resumeKey(staffId)) ?? null;
  } catch {
    return null;
  }
}

function writeResumed(staffId: string | undefined, id: string | null) {
  try {
    if (id) tabStore()?.setItem(resumeKey(staffId), id);
    else tabStore()?.removeItem(resumeKey(staffId));
  } catch {
    /* nothing to do */
  }
}

/**
 * On the registration form: the call-back lead it was resumed from (if any). While the form is open the tab remembers it
 * (a reload keeps it); leaving the form forgets it, so a later new registration never closes a lead by mistake.
 * `finish(jobSeekerId)` after the registration is saved closes the lead with that job seeker.
 */
export function useResumedCallbackLead() {
  const { session } = useAuth();
  const staffId = session?.staff.id;
  const [leadId, setLeadId] = useState<string | null>(() => readResumed(staffId));
  const invalidate = useInvalidateCallbackLeads();
  useEffect(() => {
    if (!leadId) return;
    writeResumed(staffId, leadId);
    return () => writeResumed(staffId, null);
  }, [leadId, staffId]);
  return {
    leadId,
    /** The registration was saved: the lead is done (best effort; the list shows "Already registered" otherwise). */
    finish: (jobSeekerId: string) => {
      if (!leadId) return;
      const id = leadId;
      setLeadId(null);
      void callbackLeadsApi
        .done(id, jobSeekerId)
        .then(() => invalidate())
        .catch(() => undefined);
    },
    /** Saved again for a call back: the form is no longer this lead's. */
    forget: () => setLeadId(null),
  };
}

/** Save the form as a lead (or, resumed from one, save over that lead). */
export function useSaveCallbackLead(leadId: string | null) {
  const invalidate = useInvalidateCallbackLeads();
  return useMutation({
    mutationFn: (body: SaveLeadBody) => (leadId ? callbackLeadsApi.update(leadId, body) : callbackLeadsApi.create(body)),
    onSuccess: () => invalidate(),
  });
}
