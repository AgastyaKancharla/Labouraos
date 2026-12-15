/**
 * The joining file, per role (HR plan section 3). The list lives in code on purpose: it is a rule, not a
 * setting, and HR cannot add an item that the plan does not allow. Nothing here ever asks for an Aadhaar
 * number or copy, a health paper, religion, caste or marital status (plan 3.5).
 *
 * "R" items must be done before the file is complete; "C" items are shown as "if it applies" and never
 * block it. The `hr` role has no column of its own in the plan: it follows the Finance column (office staff who
 * handle confidential records). Owner to confirm (listed in the report of HR wave 1d).
 */
export type ChecklistRole = 'call_agent' | 'field_agent' | 'team_lead' | 'manager' | 'finance' | 'hr';
export const CHECKLIST_ROLES: readonly ChecklistRole[] = ['call_agent', 'field_agent', 'team_lead', 'manager', 'finance', 'hr'];

/**
 * Every staff role HR manages (every role but the CEO's own record): the People list, the Role filter, the
 * Today page's counts and headcount-by-role all read this, not {@link CHECKLIST_ROLES}. BUG-HR-04: the
 * Quality Auditor role has no joining-file column of its own yet (nobody has written one), so it is rightly
 * left out of {@link CHECKLIST_ROLES} — but that is a reason to skip its joining-file items, never a reason
 * to leave the person out of who HR sees and counts. Add a role here, never to {@link CHECKLIST_ROLES},
 * unless the plan also gives it a joining-file column.
 */
export type HrPersonRole = ChecklistRole | 'quality_auditor';
export const HR_PEOPLE_ROLES: readonly HrPersonRole[] = [...CHECKLIST_ROLES, 'quality_auditor'];

export type Need = 'R' | 'C' | '-';
export type ChecklistGroup = 'identity' | 'education' | 'statutory' | 'agreements';

/** The note HR writes when a PF paper shows an Aadhaar number (it must be covered before scanning). */
export const AADHAAR_NOT_MASKED_NOTE = 'Aadhaar not masked';
/** The line shown where a PF form is uploaded. */
export const COVER_AADHAAR_HINT = 'Cover the Aadhaar number before scanning';

/** Where the answer lives: a paper HR has seen (StaffDocument) or a field on the HR profile. */
export type ChecklistSource = 'document' | 'profile';

interface ItemDef {
  key: string;
  label: string;
  group: ChecklistGroup;
  source: ChecklistSource;
  /** Call agent, field agent, team lead, manager, finance (the plan's five columns). */
  need: readonly [Need, Need, Need, Need, Need];
  /** The paper has an end date HR should track (two-wheeler licence). */
  hasExpiry?: boolean;
  /** A short line shown where the paper is uploaded. */
  hint?: string;
}

const R5: ItemDef['need'] = ['R', 'R', 'R', 'R', 'R'];
const C5: ItemDef['need'] = ['C', 'C', 'C', 'C', 'C'];

const ITEMS: readonly ItemDef[] = [
  // 3.1 Identity, address, tax, bank
  { key: 'passport_photo', label: 'Passport photo (ID card, ESI)', group: 'identity', source: 'document', need: R5 },
  { key: 'pan_card', label: 'PAN card copy', group: 'identity', source: 'document', need: R5 },
  { key: 'id_proof', label: 'ID proof other than Aadhaar (voter ID, driving licence, passport)', group: 'identity', source: 'document', need: R5 },
  { key: 'address_proof', label: 'Address proof (current and permanent)', group: 'identity', source: 'document', need: R5 },
  { key: 'driving_licence', label: 'Driving licence (two-wheeler)', group: 'identity', source: 'document', need: ['-', 'R', 'C', '-', '-'], hasExpiry: true },
  { key: 'vehicle_rc_insurance', label: 'Vehicle RC and insurance (own bike, only if Laboura pays fuel or allowance)', group: 'identity', source: 'document', need: ['-', 'C', '-', '-', '-'] },
  { key: 'bank_proof', label: 'Bank proof (cancelled cheque or passbook page)', group: 'identity', source: 'document', need: R5 },
  { key: 'emergency_contact', label: 'Emergency contact (name, relation, number)', group: 'identity', source: 'profile', need: R5 },
  { key: 'date_of_birth', label: 'Date of birth (18 or older)', group: 'identity', source: 'profile', need: R5 },
  // 3.2 Education and past jobs
  { key: 'education_certificate', label: 'Highest education certificate', group: 'education', source: 'document', need: ['C', 'C', 'R', 'R', 'R'] },
  { key: 'relieving_letter', label: 'Past employer relieving letter', group: 'education', source: 'document', need: ['C', 'C', 'R', 'R', 'R'] },
  { key: 'last_three_payslips', label: 'Last 3 payslips (only for salary talks; delete after the offer)', group: 'education', source: 'document', need: ['-', '-', 'C', 'C', 'C'] },
  { key: 'experience_letter', label: 'Experience letter', group: 'education', source: 'document', need: ['C', 'C', 'R', 'R', 'R'] },
  { key: 'reference_check', label: 'Reference from a past manager (note only "OK" or "not OK")', group: 'education', source: 'document', need: ['-', 'C', 'R', 'R', 'R'] },
  // PF, ESI, gratuity and tax papers (pre-joining plan A3, 15 Dec 2026). The Aadhaar number must be covered before scanning.
  { key: 'pf_form_11', label: 'PF Form 11 (Aadhaar masked; once PF applies, from 20 staff)', group: 'statutory', source: 'document', need: C5, hint: COVER_AADHAAR_HINT },
  { key: 'pf_form_2', label: 'PF and pension nomination (Form 2; once PF applies)', group: 'statutory', source: 'document', need: C5, hint: COVER_AADHAAR_HINT },
  { key: 'esi_declaration', label: 'ESI declaration (if ESI applies)', group: 'statutory', source: 'document', need: C5 },
  { key: 'gratuity_form_f', label: 'Gratuity nomination (if it applies)', group: 'statutory', source: 'document', need: C5 },
  { key: 'previous_form_16', label: 'Form 16 from the earlier job (if joining in the middle of a year)', group: 'statutory', source: 'document', need: C5 },
  // 3.4 Agreements and policies (signed at joining)
  { key: 'offer_letter', label: 'Offer letter (accepted)', group: 'agreements', source: 'document', need: R5 },
  { key: 'appointment_letter', label: 'Appointment letter', group: 'agreements', source: 'document', need: R5 },
  { key: 'nda', label: 'Confidentiality agreement (customer data)', group: 'agreements', source: 'document', need: R5 },
  { key: 'code_of_conduct', label: 'Code of conduct and discipline policy', group: 'agreements', source: 'document', need: R5 },
  { key: 'data_privacy_notice', label: 'Data privacy and staff data notice', group: 'agreements', source: 'document', need: R5 },
  { key: 'recording_policy', label: 'Call recording and monitoring policy', group: 'agreements', source: 'document', need: ['R', 'C', 'R', 'R', '-'] },
  { key: 'it_device_policy', label: 'IT and device use policy', group: 'agreements', source: 'document', need: R5 },
  { key: 'posh_acknowledgement', label: 'POSH policy acknowledgement', group: 'agreements', source: 'document', need: R5 },
  { key: 'leave_policy', label: 'Leave, attendance and holiday policy', group: 'agreements', source: 'document', need: R5 },
  { key: 'asset_form', label: 'Asset form (phone, SIM, ID card, bag), if Laboura gives one', group: 'agreements', source: 'document', need: C5 },
  { key: 'field_safety', label: 'Field safety and conduct in shops', group: 'agreements', source: 'document', need: ['-', 'R', 'C', '-', '-'] },
  { key: 'money_handling', label: 'Money handling and conflict of interest', group: 'agreements', source: 'document', need: ['-', '-', '-', 'C', 'R'] },
  { key: 'police_verification', label: 'Police verification certificate and consent (if the owner says yes)', group: 'agreements', source: 'document', need: ['-', 'C', 'C', '-', 'C'] },
  { key: 'bgv_consent', label: 'Background check consent and notice', group: 'agreements', source: 'document', need: R5 },
];

const COLUMN: Record<ChecklistRole, number> = { call_agent: 0, field_agent: 1, team_lead: 2, manager: 3, finance: 4, hr: 4 };

export interface ChecklistItemSpec {
  key: string;
  label: string;
  group: ChecklistGroup;
  source: ChecklistSource;
  required: boolean;
  hasExpiry: boolean;
  hint: string | null;
}

/** Every key a document row may carry (the plan's fixed list): anything else is refused. */
export const DOCUMENT_KINDS: readonly string[] = ITEMS.filter((i) => i.source === 'document').map((i) => i.key);

export const DOCUMENT_STATUSES = ['received', 'verified', 'rejected', 'not_needed'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export function isChecklistRole(role: string): role is ChecklistRole {
  return (CHECKLIST_ROLES as readonly string[]).includes(role);
}

/** The items one role is asked for, in plan order. The CEO has no joining file here (the CEO's record is not HR's). */
export function checklistFor(role: string): ChecklistItemSpec[] {
  if (!isChecklistRole(role)) return [];
  const col = COLUMN[role];
  return ITEMS.flatMap((i) => {
    const need = i.need[col];
    if (need === '-') return [];
    return [{ key: i.key, label: i.label, group: i.group, source: i.source, required: need === 'R', hasExpiry: Boolean(i.hasExpiry), hint: i.hint ?? null }];
  });
}

export type ItemState = 'done' | 'missing' | 'rejected' | 'not_needed';

/** A paper counts as done once HR has received or verified it, or marked it not needed. */
export function stateOf(status: DocumentStatus | null | undefined): ItemState {
  if (status === 'received' || status === 'verified') return 'done';
  if (status === 'not_needed') return 'not_needed';
  if (status === 'rejected') return 'rejected';
  return 'missing';
}
