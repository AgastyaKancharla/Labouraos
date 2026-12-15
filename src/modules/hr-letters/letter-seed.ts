/**
 * The first wording of every HR letter and staff policy, copied from the drafted text the owner is sending the
 * lawyer ("Laboura HR letters and policy sign-off: draft for lawyer review", 10 Dec 2026). They are stored as
 * DRAFT version 1 and cannot be issued or signed until the CEO marks that version approved (after the lawyer has
 * signed off). Nothing here is legal advice: the wording, the open points and the flags are the lawyer's to settle.
 *
 * Body markup (see placeholders.ts): {{name}}, {{#flag}}...{{/flag}}; "# " is the letterhead line, "## " a bold
 * heading, "**Label.**" bold words, "|" rows a table ("|*" a header row), a blank line starts a new paragraph.
 * Choices the draft left in square brackets (probation of 1 month, 30 days' notice, hours, leave) are written
 * out as the draft's own example values and listed in `reviewNotes` for the lawyer.
 */
export interface SeedTemplate {
  key: string;
  title: string;
  kind: string;
  refPrefix: string;
  needsMoney: boolean;
  body: string;
  reviewNotes: string;
}

export interface SeedPolicy {
  key: string;
  title: string;
  summary: string;
  appliesTo: string[];
  optionalFor: string[];
}

const LETTERHEAD = `# LABOURA PRIVATE LIMITED
No. 1718, Artemus Heights, Prashant Nagar, Bengaluru 560011`;

const PAY_TABLE = `|* Component | Probation | Confirmed |
| Basic pay (not less than 50% of gross) | {{pay_probation_basic}} | {{pay_confirmed_basic}} |
| House rent allowance | {{pay_probation_hra}} | {{pay_confirmed_hra}} |
| Other allowance | {{pay_probation_other}} | {{pay_confirmed_other}} |
| Gross monthly pay | {{pay_probation_gross}} | {{pay_confirmed_gross}} |
| Statutory deductions | As per law, where applicable (PF, ESI, professional tax) | Same |
| Incentive | Per incentive plan, not guaranteed | Same |`;

const SETTLEMENT = `Your wages up to your last working day, and any other amount due, will be paid within 2 working days of your last working day. A statement of the amounts is attached. Please return all Laboura property and sign the no-dues form. Your service certificate will be issued on request.`;

const SIGN_OFF_HR = `For Laboura Private Limited
{{issuer_name}}, {{issuer_designation}}
Signature: ____________`;

const OFFER = `${LETTERHEAD}

Ref: {{ref_no}} · Date: {{issue_date}}

To: {{employee_name}}, {{employee_code}}

Subject: Offer of employment as {{designation}}

Dear {{employee_first_name}},

Thank you for the time you gave us during the selection process. We are pleased to offer you employment with Laboura Private Limited ("Laboura") on the following terms.

**Position.** You will join as {{designation}}, reporting to {{team_lead_name}}.

**Place of work.** Your place of work is {{place_of_work}}. Laboura may change the place of work within Bengaluru with reasonable notice.

**Date of joining.** {{joining_date}}, 9:30 am, at the office. If you cannot join on this date, tell us in writing before it.

**Training and probation.** Your first 1 to 2 days are training. Your first 1 month is a probation period, after which you move automatically to confirmed employment — Laboura does not hold a review and does not send a confirmation letter. You continue in employment unless Laboura ends it, under the notice terms explained in your appointment letter.

**Pay.** Your monthly pay is in Annexure A. During probation you are paid the probation pay shown there; from the end of probation you are paid the confirmed pay shown there. The probation pay is not paid up later. Incentives, where they apply, follow the written incentive plan given to you on joining and are not guaranteed. Deductions are only those required by law or agreed with you in writing.

**Working hours and leave.** About 9:30 am to 7:00 pm, six days a week, with Sunday as the weekly off, and leave as set out in your appointment letter and the leave policy.

**Notice.** After you join, you or Laboura may end the employment by giving {{notice_days}} days' written notice, or pay in place of notice, as your appointment letter explains.

**Conditions of this offer.** The offer depends on: (a) you being 18 years or older; (b) you giving us copies, not originals, of the documents in Annexure B; (c) satisfactory verification of those documents and of your identity and police verification where the role needs it; (d) you not being bound by any other job or agreement that stops you joining; and (e) the information you gave us being true.

**Your documents and data.** We keep copies only and never hold your original certificates. For identity we keep only the last four digits of your Aadhaar number. We use your details only for hiring, payroll, legal compliance and managing your employment.

This letter is an offer, not the contract. Your terms of employment will be in the appointment letter issued on or before your joining date, which replaces this letter.

This offer is open until {{offer_valid_until}}. To accept, sign and return a copy of this letter by that date. Laboura may withdraw the offer if any condition above is not met.

We look forward to welcoming you.

For Laboura Private Limited
Agastya Kancharla, Director
Signature: ____________

Acceptance. I have read and understood this offer and accept it. Name: ____________ · Signature: ____________ · Date: ____________

## Annexure A: monthly pay
${PAY_TABLE}

## Annexure B: documents to bring (copies)
Photo ID and address proof; PAN; bank account proof; education certificates; previous employer's relieving letter, if any; photograph.`;

const APPOINTMENT = `${LETTERHEAD}

Ref: {{ref_no}} · Date: {{issue_date}}

To: {{employee_name}}, {{employee_code}}

Subject: Appointment as {{designation}}

Dear {{employee_first_name}},

Further to our offer dated {{offer_date}}, Laboura Private Limited ("Laboura") appoints you on the following terms. These terms replace the offer letter.

**1. Designation and duties.** You are appointed as {{designation}}, reporting to {{team_lead_name}}. Your duties are in Annexure C and any other reasonable duties of a similar level that Laboura gives you.

**2. Start and place.** Your employment starts on {{joining_date}}. Your place of work is {{place_of_work}}. Laboura may change the place of work within Bengaluru with reasonable notice.

**3. Training and probation.** You are on probation for 1 month from the start date, including 1 to 2 days of training. Probation ends automatically at the end of that month: Laboura does not hold a review and does not send a confirmation letter. You continue in employment after probation unless Laboura ends it, earlier or later, under clause 15.

**4. Pay.** Pay is in Annexure A: the probation pay during probation and the confirmed pay once probation ends. Salary is paid by bank transfer on or before the 7th of the following month. The probation pay is not paid up later. Incentives follow the written incentive plan and are not guaranteed.

**5. Deductions.** Only deductions required by law (such as income tax, and provident fund, ESI and professional tax where they apply to you) and amounts you agree to in writing.

**6. Hours.** 9:30 am to 7:00 pm, six days a week, with Sunday as the weekly off. Call agents work the shift on the roster. Time is recorded by the Laboura app. Late arrival and short working time are handled under the attendance policy.

**7. Leave and holidays.** As per the leave policy: 1 casual leave and 1 emergency leave a month, public holidays as published, and any leave the law requires. Unapproved absence is treated under the attendance policy.

**8. Statutory benefits.** Provident fund, ESI, gratuity, bonus and other benefits apply as the law requires, based on your pay and eligibility.

**9. Conduct.** You will follow the Code of Conduct and the policies listed in Annexure D, and you will sign the policy acknowledgement on joining. You will deal honestly with job seekers and businesses, never take money for yourself, never share log-in codes, and never help anyone bypass Laboura.

**10. Confidentiality.** You will keep confidential, during and after employment, any non-public information of Laboura and of the job seekers and businesses it serves, including phone numbers, documents, pay figures and business terms. This does not stop you from using your own general skills, or from giving information to a court, regulator or the police when the law requires it.

**11. Work for others.** During employment you will not work for, or earn from, another job, staffing business or Laboura competitor without Laboura's written permission.

**12. Laboura property and data.** Equipment, log-ins, call recordings, lead lists and records belong to Laboura. Return them when you leave. Work you create for Laboura in your job belongs to Laboura.

**13. Monitoring notice.** For quality, training, safety and dispute handling, Laboura records calls, logs work activity and attendance in its app, and, for field staff, records location only while your working day is open — at sign-in, at the start and finish of each shop visit, and at check-in with a business, never in the background, after you log out, or on a day off. Only people with a work reason can see these. Details and retention periods are in the Staff Data Notice (Annexure D).

**14. Safe workplace.** Laboura has a policy and an internal committee against sexual harassment. Complaints can be made as the policy states.

**15. Ending employment.** (a) Either side may end the employment by giving {{notice_days}} days' written notice, or pay for the days of notice not given. (b) Laboura may end the employment without notice for serious misconduct after giving you a written chance to reply, as the disciplinary policy states.

**16. On leaving.** You will complete handover and return all property. Laboura will pay all wages due within 2 working days of your last working day, and will issue your service certificate within 7 days of your request and in any case on leaving.

**17. Documents.** Laboura keeps copies only and does not hold your originals. Of your Aadhaar number only the last four digits are kept.

**18. Law and place.** Indian law applies. Courts in Bengaluru have jurisdiction. Complaints about this employment can first be raised with HR under the grievance policy.

**19. Whole agreement.** This letter, its annexures and the policies listed are the whole agreement. Changes must be in writing and signed by Laboura.

Please sign and return the duplicate copy to accept.

For Laboura Private Limited
Agastya Kancharla, Director
Signature: ____________

Acceptance. I have read this letter in a language I understand, had it explained if I asked, and accept it. Name: ____________ · Signature: ____________ · Date: ____________

## Annexure A: monthly pay
${PAY_TABLE}

## Annexure C: role duties
The duties of the role, from the job description for {{designation}}.

## Annexure D: policies
{{policy_list}}`;

const ACCEPTANCE = `${LETTERHEAD}

Ref: {{ref_no}} · Date: {{issue_date}}

To: {{employee_name}}, {{employee_code}}, {{designation}}

Subject: Acceptance of your resignation

Dear {{employee_first_name}},

We acknowledge your resignation letter dated {{resignation_date}}. Laboura accepts it. Under your appointment letter your notice period is {{notice_days}} days, so your last working day will be {{last_working_day}}.{{#shortened_notice}} Laboura agrees to relieve you on {{effective_date}}; no recovery of notice pay will be made.{{/shortened_notice}}{{#notice_not_served}} Pay in place of the {{notice_days_not_served}} days not served will be adjusted in your final settlement, as clause 15 of your appointment letter allows.{{/notice_not_served}}

Before your last day please: (1) hand over your work to {{team_lead_name}}; (2) return your phone, headset, ID card and any other Laboura property; (3) get your no-dues form signed (attached); (4) arrange your exit conversation with HR. Your final pay will be made within 2 working days of your last working day, with a statement of every item.

${SIGN_OFF_HR}`;

const RELIEVING = `${LETTERHEAD}

Ref: {{ref_no}} · Date: {{issue_date}}

To: {{employee_name}}, {{employee_code}}

Subject: Relieving letter

This is to confirm that {{employee_name}} was employed with Laboura Private Limited as {{designation}} from {{joining_date}} to {{last_working_day}}, and has been relieved from the close of business on {{last_working_day}} after {{notice_outcome}}.

All company property has been returned. Final wages and dues {{#statement_issued}}are settled as per the settlement statement dated {{settlement_date}}{{/statement_issued}}{{^statement_issued}}will be paid by {{payment_due_date}}, within 2 working days of the last working day{{/statement_issued}}. Laboura has no pending claim against the employee except as stated in that statement.

We thank {{employee_first_name}} for the work done and wish them well.

${SIGN_OFF_HR}`;

const CERTIFICATE = `${LETTERHEAD}

Ref: {{ref_no}} · Date: {{issue_date}}

## Service certificate

This is to certify that {{employee_name}}, Employee code {{employee_code}}, was employed with Laboura Private Limited from {{joining_date}} to {{last_working_day}} as {{designation}}. The nature of work was {{nature_of_work}}.{{#conduct_satisfactory}} During this period the employee's conduct was found satisfactory.{{/conduct_satisfactory}}

This certificate is issued at the employee's request.

${SIGN_OFF_HR}`;

const TERMINATION_HEAD = `${LETTERHEAD}

Ref: {{ref_no}} · Date: {{issue_date}}

To: {{employee_name}}, {{employee_code}}`;

const TERMINATION_A = `${TERMINATION_HEAD}

Subject: Outcome of your probation

Your probation, which began on {{probation_start_date}}, was reviewed on {{review_date}} against the role's expectations, including {{review_areas}}. The reviewer's findings were shared with you on {{findings_shared_date}}. Laboura has decided not to confirm you. Your employment will end on {{last_working_day}}, {{#pay_in_lieu}}with pay in place of notice for {{notice_days_not_served}} days{{/pay_in_lieu}}{{^pay_in_lieu}}after the notice period of {{notice_days}} days{{/pay_in_lieu}}.

${SETTLEMENT}

${SIGN_OFF_HR}`;

const TERMINATION_B = `${TERMINATION_HEAD}

Subject: Termination of employment on notice

Following the improvement plan that ran from {{plan_start_date}} to {{plan_end_date}}, and the review dated {{review_date}}, Laboura gives you {{notice_days}} days' notice under clause 15 of your appointment letter. {{#pay_in_lieu}}Laboura relieves you today and pays {{notice_days_not_served}} days' pay in place of notice.{{/pay_in_lieu}}{{^pay_in_lieu}}Your last working day will be {{last_working_day}}.{{/pay_in_lieu}}

${SETTLEMENT}

${SIGN_OFF_HR}`;

const TERMINATION_C = `${TERMINATION_HEAD}

Subject: Termination of employment

A show-cause notice dated {{show_cause_date}} told you of the charge: {{charge}}. {{#replied}}You replied on {{reply_date}}.{{/replied}}{{^replied}}You did not reply by {{reply_date}}.{{/replied}} A hearing was held on {{hearing_date}}; {{#attended_hearing}}you attended.{{/attended_hearing}}{{^attended_hearing}}you did not attend.{{/attended_hearing}} Having considered your reply and the evidence, Laboura finds the charge proved and decides to end your employment with effect from {{effective_date}} without notice. You may appeal in writing to {{appeal_to}} within {{appeal_days}} days.

${SETTLEMENT}

${SIGN_OFF_HR}`;

const ACK_FORM = `${LETTERHEAD}

Ref: {{ref_no}} · Date: {{issue_date}}

## Policy acknowledgement

I, {{employee_name}}, employee code {{employee_code}}, joined Laboura Private Limited on {{joining_date}}.

I have been given the policies listed above, in a language I understand, and had the chance to ask questions.

I understand that these policies are part of my terms of employment and that breaking them can lead to action under the discipline policy.

I have read the staff data notice and the call recording and monitoring policy and understand what is recorded and why.

I know how to raise a grievance and a safe-workplace complaint, and who to go to.

I will tell HR in writing if my address, phone number, bank details or emergency contact change.

Policy versions acknowledged: {{policy_list}}

Name: ____________ · Signature: ____________ · Date: ____________ · Witness (HR): ____________`;

export const SEED_TEMPLATES: readonly SeedTemplate[] = [
  {
    key: 'offer_letter',
    title: 'Offer letter',
    kind: 'offer',
    refPrefix: 'OFFER',
    needsMoney: true,
    body: OFFER,
    reviewNotes:
      '15 Dec 2026: how probation ENDS is now settled by the owner (1 month, automatic, no review, no confirmation letter — clause text updated to match) and needs no lawyer sign-off; that is a business rule, not a statutory question. Still open for the lawyer — Flag 1: whether 1 month of probation is itself long enough under the Model Standing Orders 2026 (which default to 6 months, extendable by 3) is independent of how it ends, and is unresolved. Flag 2: lower pay during probation, the Karnataka minimum wage floor and the line that the difference is not paid back. Flag 3: 30 days notice either side during probation. Flag 4: PF, ESI and professional tax wording. Confirm the training days (1 to 2), hours, weekly off, place of work, the signatory and board authority, and add the CIN, e-mail and phone to the letterhead once confirmed. Letters that carry pay are issued by the CEO only.',
  },
  {
    key: 'appointment_letter',
    title: 'Appointment letter',
    kind: 'appointment',
    refPrefix: 'APPT',
    needsMoney: true,
    body: APPOINTMENT,
    reviewNotes:
      'Flags 1 to 4 as in the offer letter (Flag 1 on probation LENGTH is still open for the lawyer; probation ending automatically, with no confirmation letter, is already settled — 15 Dec 2026). Clause 15(c): whether a shorter probation notice or pay in lieu is allowed. Clause 5: wording on recovery of advances. Clause 8: which statutory benefits apply at our headcount (lawyer and CA). Karnataka law needs the letter within 30 days of joining; we issue it on day one. Do we also need a Kannada copy? Annexure C (role duties) is attached from the job description and is not generated. Annexure D lists the approved policies for the role. Letters that carry pay are issued by the CEO only.',
  },
  {
    key: 'resignation_acceptance',
    title: 'Acceptance of resignation',
    kind: 'acceptance',
    refPrefix: 'EXIT',
    needsMoney: false,
    body: ACCEPTANCE,
    reviewNotes: 'Goes out within 2 working days of the resignation. The no-dues form is attached separately. Confirm the wording on shortened notice and on pay in place of notice not served.',
  },
  {
    key: 'relieving_letter',
    title: 'Relieving letter',
    kind: 'relieving',
    refPrefix: 'REL',
    needsMoney: false,
    body: RELIEVING,
    reviewNotes:
      'Issued on the last working day and never held back over a pending recovery. (1) Do we need an acknowledgement line on the relieving letter? (2) If the employee leaves without notice or without handover, is different wording needed that still gives a service certificate, as Karnataka requires?',
  },
  {
    key: 'service_certificate',
    title: 'Experience and service certificate',
    kind: 'certificate',
    refPrefix: 'CERT',
    needsMoney: false,
    body: CERTIFICATE,
    reviewNotes:
      'Facts only: role, dates and nature of work. The conduct line is optional and never added if there was a dispute unless the lawyer approves. Should the certificate mention the reason for leaving? Recommendation: no. If the person served less than 30 days, is it still issued? Recommendation: yes. Karnataka: within 7 days of the request.',
  },
  {
    key: 'termination_probation_not_confirmed',
    title: 'Termination variant A: end of probation, not confirmed',
    kind: 'termination',
    refPrefix: 'TERM',
    needsMoney: false,
    body: TERMINATION_A,
    reviewNotes:
      'Only on the written recommendation of HR after the review decision. The letter shows only facts from those records. Nothing about a complaint under the sexual-harassment policy appears in any letter. The software does not yet check for a closed discipline case or review decision: that comes with the discipline and probation pieces.',
  },
  {
    key: 'termination_on_notice',
    title: 'Termination variant B: on notice (performance or other non-misconduct reason)',
    kind: 'termination',
    refPrefix: 'TERM',
    needsMoney: false,
    body: TERMINATION_B,
    reviewNotes:
      'As variant A. The draft says the CEO approves variants B and C; this build lets HR issue them as instructed by the owner, so the CEO approval step is to be confirmed with the lawyer.',
  },
  {
    key: 'termination_misconduct',
    title: 'Termination variant C: misconduct after an enquiry',
    kind: 'termination',
    refPrefix: 'TERM',
    needsMoney: false,
    body: TERMINATION_C,
    reviewNotes:
      'Termination for misconduct is the CEO decision. Confirm the appeal route and period. As variant A, the check for a closed discipline case is not built yet. The draft says the CEO approves this variant; this build lets HR issue it as instructed by the owner, to be confirmed with the lawyer.',
  },
  {
    key: 'policy_acknowledgement_form',
    title: 'Policy acknowledgement form (one page)',
    kind: 'acknowledgement',
    refPrefix: 'ACK',
    needsMoney: false,
    body: ACK_FORM,
    reviewNotes:
      'The form says "understood", not "consent to everything", on purpose: confirm this works for call recording and location, or give the exact wording. A Kannada version is needed. What happens when a policy changes: re-sign by everyone, or notice plus acknowledgement of the change? (This build asks for a fresh acknowledgement of each new approved version.)',
  },
];

const ALL_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'finance', 'hr'];

export const SEED_POLICIES: readonly SeedPolicy[] = [
  {
    key: 'code_of_conduct',
    title: 'Code of conduct and discipline',
    summary:
      'Be honest and respectful; no abuse of callers; no taking money for yourself; no help to anyone to bypass Laboura; the list of misconduct and the steps before any action (show-cause, reply, hearing, decision, appeal).',
    appliesTo: ALL_ROLES,
    optionalFor: [],
  },
  {
    key: 'confidentiality',
    title: 'Confidentiality',
    summary: 'Job seeker and business details, pay figures and business terms stay inside Laboura, during and after employment.',
    appliesTo: ALL_ROLES,
    optionalFor: [],
  },
  {
    key: 'staff_data_notice',
    title: 'Staff data notice',
    summary: 'What Laboura keeps about you (identity copies, bank details, attendance, reviews), why, who sees it, and how long it is kept after you leave.',
    appliesTo: ALL_ROLES,
    optionalFor: [],
  },
  {
    key: 'field_location_shift_only',
    title: 'Location only during your shift (field staff)',
    summary:
      "Laboura Field reads your phone's location only while your working day is open: when you sign in, when you start and finish a shop visit (board photo and proof), and when you check in at a business. It never tracks you in the background, after you log out, on your weekly off, on a holiday or on leave. Your Team Lead, Manager and the CEO see these points to check visits and for your safety. How long they are kept is in the Staff data notice.",
    appliesTo: ['field_agent'],
    optionalFor: ['team_lead'],
  },
  {
    key: 'call_recording_monitoring',
    title: 'Call recording and monitoring',
    summary:
      'Calls are recorded for quality, training and disputes; app activity and attendance are logged; field staff location is recorded at sign-in only; who can listen and how long recordings are kept.',
    appliesTo: ['call_agent', 'team_lead', 'manager'],
    optionalFor: ['field_agent'],
  },
  {
    key: 'it_device_use',
    title: 'IT and device use',
    summary: 'Never share your log-in or codes; use only approved devices; report a lost phone at once.',
    appliesTo: ALL_ROLES,
    optionalFor: [],
  },
  {
    key: 'leave_attendance_holidays',
    title: 'Leave, attendance and holidays',
    summary: 'Shift roster, late grace, how absence and leave are counted, how to apply for leave.',
    appliesTo: ALL_ROLES,
    optionalFor: [],
  },
  {
    key: 'safe_workplace',
    title: 'Safe workplace (sexual harassment)',
    summary: 'Zero tolerance; names the Internal Committee; how to complain; protection from retaliation.',
    appliesTo: ALL_ROLES,
    optionalFor: [],
  },
  {
    key: 'field_safety_conduct',
    title: 'Field safety and conduct in shops',
    summary: 'Never take cash from a business; wear your ID card; how to report trouble.',
    appliesTo: ['field_agent'],
    optionalFor: ['team_lead'],
  },
  {
    key: 'money_handling',
    title: 'Money handling',
    summary: 'Only Finance releases money; conflicts of interest are declared (for Finance and Managers).',
    appliesTo: ['finance', 'hr'],
    optionalFor: ['manager'],
  },
  {
    key: 'grievance',
    title: 'Grievance',
    summary: 'How to raise a complaint and who answers it within the stated time.',
    appliesTo: ALL_ROLES,
    optionalFor: [],
  },
];
