/**
 * Where a business really is, worked out on the server from the facts, for the status pill of the
 * business lists and the line under a business page's name (CEO, Manager and Team Lead portals).
 *
 * 18 Dec 2026 (owner, live on app.laboura.in): BZ-00011 Vital dresses read "Lead · visit needed"
 * although its field agent had visited it that day (GPS at the pin, photos). Its
 * verificationStatus was still `lead` only because the owner had not signed the agreement yet
 * (its journey: "Agree and sign" not started). The words now say that.
 *
 * Display only: verificationStatus itself, the Status filter (the "lead" option still finds
 * lead and pending_visit) and every rule that reads the status stay as they were.
 */

import { businessCheckRequired } from './business-check-switch';

export type BusinessStageCode =
  | 'paused'
  | 'rejected'
  | 'verified'
  | 'check'
  | 'visited_waiting_sign'
  | 'visit_assigned'
  | 'visit_needed'
  | 'lead_visit_needed'
  | 'signed_not_verified'
  | 'other';

export interface BusinessStage {
  code: BusinessStageCode;
  label: string;
}

export interface BusinessStageFacts {
  verificationStatus: string | null;
  paused: boolean;
  /** An agreement has been signed (any version). */
  agreementSigned: boolean;
  /** A field agent has visited the shop (a BusinessVisit on this business). */
  visited: boolean;
  /** A visit is assigned to a field agent and not done yet (VisitAssignment status `assigned`). */
  visitAssigned: boolean;
  /** pending_tl_check only: whose check it waits for ("Waiting for the CEO's check"), when known. */
  checkWaitingFor?: string | null;
  /** Waits for a person because of a possible permanent-ban match (heldForPermanentBan). */
  heldForBan?: boolean;
}

export function businessStage(f: BusinessStageFacts): BusinessStage {
  if (f.paused) return { code: 'paused', label: 'Paused' };
  const status = f.verificationStatus ?? 'lead';
  if (status === 'verified') return { code: 'verified', label: 'Verified' };
  if (status === 'rejected') return { code: 'rejected', label: 'Rejected' };
  // 27 Dec 2026: with the business check off nothing waits for a check (a ban match still does) or for a visit.
  const required = businessCheckRequired();
  if (status === 'pending_tl_check' && (required || f.heldForBan)) return { code: 'check', label: f.checkWaitingFor || 'Team Lead check' };
  if (!required) {
    if (f.agreementSigned) return { code: 'signed_not_verified', label: 'Agreement signed' };
    if (f.visited) return { code: 'visited_waiting_sign', label: 'Visited · waiting for owner to sign' };
    if (f.visitAssigned) return { code: 'visit_assigned', label: 'Visit assigned' };
    return { code: 'lead_visit_needed', label: 'Saved by phone · agreement not signed' };
  }
  if (status !== 'lead' && status !== 'pending_visit') return { code: 'other', label: status.replace(/_/g, ' ') };
  // lead or pending_visit: not verified yet.
  if (!f.agreementSigned) {
    if (f.visited) return { code: 'visited_waiting_sign', label: 'Visited · waiting for owner to sign' };
    if (f.visitAssigned) return { code: 'visit_assigned', label: 'Visit assigned' };
    return status === 'pending_visit' ? { code: 'visit_needed', label: 'Visit needed' } : { code: 'lead_visit_needed', label: 'Saved by phone · agreement not signed' };
  }
  // Signed, not verified yet: a household still waits for its visit; otherwise the business check.
  if (status === 'pending_visit' && !f.visited) {
    return f.visitAssigned ? { code: 'visit_assigned', label: 'Signed · visit assigned' } : { code: 'visit_needed', label: 'Signed · visit needed' };
  }
  return { code: 'signed_not_verified', label: 'Signed · not verified yet' };
}
