/**
 * WhatsApp message templates (Master Guide rev 202, 21 Nov; rev 211, 25 Nov), as config.
 *
 * WhatsApp only lets a business start a conversation (or write after the
 * 24-hour reply window has closed) with a template Meta approved beforehand.
 * Each entry here is the English text submitted for approval: the name must
 * match the approved template in WhatsApp Manager, and `variables` are the
 * named parameters in the order they appear in the text. The same name is used
 * for the SMS backup (its DLT template id comes from SMS_DLT_TEMPLATE_IDS).
 *
 * Meta's rules (rev 211; checked by whatsapp-templates.spec.ts):
 * - variables are written here in camelCase (`{{firstName}}`) and go to Meta
 *   as lowercase with underscores (`first_name`, metaParameterName), both in
 *   the send payload and in the submission sheet (docs/whatsapp-templates.md,
 *   `npm run whatsapp:sheet`);
 * - no text starts or ends with a variable (a full stop after a variable still
 *   counts as ending with it): a link is followed by a short sentence;
 * - at most one variable for every three words (Meta refuses a template with
 *   "too many variables for its length"), at most 1024 characters;
 * - language English (`en`), category Utility; login and confirmation codes
 *   use an Authentication template, whose body Meta writes itself.
 *
 * English only (rev 193). Changing a text here means submitting it to Meta
 * again (and regenerating the sheet) before the real provider can send it.
 *
 * Other builders add their templates in their own clearly marked section at
 * the END of WHATSAPP_TEMPLATES.
 */
export type WhatsAppTemplateCategory = 'utility' | 'authentication';

export interface WhatsAppTemplateDef {
  name: string;
  /** What it is for, for people (the agent's template picker and the submission sheet show it). */
  label: string;
  /** The approved text. `{{camelCase}}` marks a variable. */
  text: string;
  /** The variables, in the order they appear in the text. */
  variables: readonly string[];
  /** Utility unless set. Authentication: a login or confirmation code with a copy-code button. */
  category?: WhatsAppTemplateCategory;
  /** An agent may pick it in the WhatsApp tab (after the 24-hour window). */
  agentPickable?: boolean;
  /** Example values for the submission sheet, where the shared SAMPLE_VALUES do not fit. */
  samples?: Record<string, string>;
  /** Anything the person submitting it in WhatsApp Manager should know. */
  notes?: string;
}

export const WHATSAPP_TEMPLATES = {
  // ---- Automatic event messages (SMS as backup) ----
  registration_done: {
    name: 'registration_done',
    label: 'Registration done',
    // Retired for job seekers (rev 211): the payment and the ID check send payment_received_id_left /
    // guarantee_started instead. Kept so an SMS fallback of an older message can still be rebuilt.
    text: 'Hi {{firstName}}, thank you! Your payment for Laboura registration {{code}} has arrived. Our team will call you about suitable jobs. Save this number to reach us on WhatsApp.',
    variables: ['firstName', 'code'],
  },
  partner_registration_done: {
    name: 'partner_registration_done',
    label: 'Referral partner registration done',
    // 2 Dec: no "share your link with people" (Meta reads that as promotion and bills it as Marketing).
    text: 'Hi {{firstName}}, your Laboura referral partner registration ({{code}}) is complete. This is your personal referral link: {{link}} Keep this message for your records.',
    variables: ['firstName', 'code', 'link'],
    samples: { code: 'RF-00007', link: 'https://app.laboura.com/p/ref/ravi-k7m4' },
  },
  business_registration_done: {
    name: 'business_registration_done',
    label: 'Business verified',
    // 2 Dec: no "verified" next to a code (Meta reads that as Authentication).
    text: 'Hi {{firstName}}, the registration of {{businessName}} on Laboura is complete (business ID {{code}}). Our team will share matching candidates for your vacancies.',
    variables: ['firstName', 'businessName', 'code'],
    samples: { code: 'BZ-00042' },
  },
  registration_stopped: {
    name: 'registration_stopped',
    label: 'Registration stopped part-way',
    // 2 Dec: "the registration you started" ties it to what the person did (a plain reminder risks Marketing).
    text: 'Hi {{firstName}}, this is an update on your Laboura job seeker registration: the {{step}} step is still pending, so your registration is not complete yet. You can complete it here: {{link}} Reply to this message if you need help.',
    variables: ['firstName', 'step', 'link'],
  },
  payment_stuck: {
    name: 'payment_stuck',
    label: 'Stuck at payment',
    text: 'Hi {{firstName}}, only the payment is left to finish your Laboura registration. Pay safely by UPI here: {{link}} Reply here if the payment did not go through.',
    variables: ['firstName', 'link'],
  },
  // ---- Links an agent sends ("Send on WhatsApp", with "Send by SMS" beside it) ----
  consent_link: {
    name: 'consent_link',
    label: 'Registration link',
    // 2 Dec: Meta's form flagged the short wording as Marketing; this is the submitted text.
    text: 'Hi, as discussed on your call with Laboura, here is the link to complete your job seeker registration: {{link}} Your details are saved, so you can continue from the step where you stopped.',
    variables: ['link'],
  },
  agreement_link: {
    name: 'agreement_link',
    label: 'Business agreement link',
    // 2 Dec: no "code sent to this phone" (Meta reads it as Authentication); tied to the owner's own request.
    text: 'Hi, as discussed with Laboura, here is your business agreement to read and sign: {{link}} The page asks you to confirm your mobile number before you sign.',
    variables: ['link'],
    samples: { link: 'https://app.laboura.com/p/agreement/k7m4q2px' },
  },
  referral_terms_link: {
    name: 'referral_terms_link',
    label: 'Referral partner terms link',
    // 2 Dec: tied to the partner's own request so Meta keeps it as Utility.
    text: 'Hi, as discussed with Laboura, your referral partner ID is {{referralCode}}. Please finish your referral partner registration here: {{link}} Reply here if you need help.',
    variables: ['referralCode', 'link'],
    samples: { link: 'https://app.laboura.com/p/partner/k7m4q2px' },
  },
  // ---- Inbound conversations ----
  whatsapp_off_shift_reply: {
    name: 'whatsapp_off_shift_reply',
    label: 'Automatic reply when nobody is on shift',
    text: 'Thanks for your message! Our team is away right now. An agent will call you when our next shift starts.',
    variables: [],
  },
  whatsapp_follow_up: {
    name: 'whatsapp_follow_up',
    label: 'Continue the conversation (after 24 hours)',
    text: 'Hi {{firstName}}, this is Laboura replying to your WhatsApp message. Reply to this message and we will continue here, or tell us a good time to call you.',
    variables: ['firstName'],
    agentPickable: true,
  },
  whatsapp_missed_you: {
    name: 'whatsapp_missed_you',
    label: 'We tried to call you (WhatsApp conversation)',
    text: 'Hi {{firstName}}, we tried to call you about your message to Laboura. Reply here with a good time to call you back.',
    variables: ['firstName'],
    agentPickable: true,
  },
  referral_lead_received: {
    name: 'referral_lead_received',
    label: 'Partner: lead received',
    text: 'Thanks {{firstName}}! We received the lead you sent ({{leadFirstName}}). Our team will call them soon.',
    variables: ['firstName', 'leadFirstName'],
  },

  // ---- Builder C (25 Nov, rev 211): every other message the software sends ----
  // Login and confirmation codes (Authentication: Meta writes the body; copy-code button).
  verification_code: {
    name: 'verification_code',
    label: 'Login or confirmation code',
    text: '{{code}} is your verification code. For your security, do not share this code.',
    variables: ['code'],
    category: 'authentication',
    notes:
      'Category Authentication, language English. Meta writes this body itself: tick "Add security recommendation", set the code to expire in 5 minutes, and add a "Copy code" button. It goes with the code as its only parameter.',
  },
  // Exceptions (WhatsApp and SMS together, guide rev 211). 3 Dec (item 31): the hit rule needs the call and the message on WhatsApp or SMS.
  call_attempt_notice: {
    name: 'call_attempt_notice',
    label: 'We tried to call you (job seeker)',
    // 2 Dec: tied to the person's own registration ("about jobs" alone reads as promotion to Meta).
    text: 'Hi {{candidateName}}, Laboura tried to call you today about your job seeker registration for {{trade}} work and could not reach you. Please call us back, or reply here with a good time to call.',
    variables: ['candidateName', 'trade'],
    notes: 'Always sent on WhatsApp and by SMS together (the "we tried to call you" notice counted by the hit rule).',
  },
  interview_offer: {
    name: 'interview_offer',
    label: 'Interview offer',
    // 2 Dec: "interview invitation", not "job offer" ("offer" reads as promotion to Meta).
    text: 'Laboura interview invitation: an interview for {{jobType}} in {{area}}, salary {{salaryRange}}, {{shift}} shift, on {{interviewDay}} at {{interviewTime}}. Accept or decline here: {{link}} Please reply within 48 hours.',
    variables: ['jobType', 'area', 'salaryRange', 'shift', 'interviewDay', 'interviewTime', 'link'],
    samples: { interviewTime: '11:00 am', link: 'https://app.laboura.com/p/offer/k7m4q2px' },
    notes: 'Always sent on WhatsApp and by SMS together (an offer is one of the three ways of reaching him that the hit rule counts).',
  },
  // Interviews and joining.
  interview_booked: {
    name: 'interview_booked',
    label: 'Interview confirmed (to the job seeker)',
    text: 'Your Laboura interview is confirmed: {{businessName}}, {{address}}, {{area}}, on {{interviewTime}}. Ask for {{contactPerson}} when you arrive. Please keep this message.',
    variables: ['businessName', 'address', 'area', 'interviewTime', 'contactPerson'],
    samples: { address: '12, 15th Cross' },
  },
  interview_candidate_for_owner: {
    name: 'interview_candidate_for_owner',
    label: 'Candidate coming for an interview (to the owner)',
    text: 'Laboura candidate for your interview: {{firstName}} will come on {{interviewTime}}. Photo: {{photoLink}} Please record the result with Laboura after the interview.',
    variables: ['firstName', 'interviewTime', 'photoLink'],
    samples: { photoLink: 'https://app.laboura.com/photo/k7m4q2px' },
  },
  interview_result_request: {
    name: 'interview_result_request',
    label: 'Record the interview result (to the owner)',
    // 2 Dec: no "code sent to this phone" (Meta reads it as Authentication).
    text: 'Laboura: please record the result of the interview on {{interviewTime}} here: {{link}} The page asks you to confirm your mobile number first.',
    variables: ['interviewTime', 'link'],
    samples: { link: 'https://app.laboura.com/p/interview-result/k7m4q2px' },
  },
  candidate_offer_check: {
    name: 'candidate_offer_check',
    label: 'Were you offered the job? (to the job seeker)',
    // 2 Dec: longer and tied to their record (the short question risked Marketing; "offered" reads as promotion).
    text: 'Laboura: about your interview today, please tell us if you were selected. Answer here: {{link}} Your answer updates your Laboura job seeker record.',
    variables: ['link'],
    samples: { link: 'https://app.laboura.com/p/offer-check/k7m4q2px' },
  },
  interview_result_confirm_details: {
    name: 'interview_result_confirm_details',
    label: 'Interview result being confirmed by code (to the owner)',
    // 2 Dec: no "share the code" wording (Meta reads it as Authentication).
    text: 'Laboura: you are recording the interview result for {{candidateFirstName}}: {{result}}. Confirm it with your Laboura agent only if this is right.',
    variables: ['candidateFirstName', 'result'],
    samples: { result: 'selected, salary ₹15,000, joining 1 Dec 2026' },
  },
  interview_cancelled: {
    name: 'interview_cancelled',
    label: 'Interview cancelled (business suspended)',
    // 2 Dec: tied to the person's own interview and registration so Meta keeps it as Utility.
    text: 'Laboura: your scheduled interview has been cancelled because the business is not taking interviews right now. Your job seeker registration stays active, and our team will call you about other jobs.',
    variables: [],
  },
  joining_confirmed: {
    name: 'joining_confirmed',
    label: 'Joining date confirmed (to the job seeker)',
    text: 'Hi {{candidateName}}, your joining at {{businessName}} is confirmed for {{joiningDate}}. Please reach on time, and call Laboura if anything changes.',
    variables: ['candidateName', 'businessName', 'joiningDate'],
  },
  joining_date_moved: {
    name: 'joining_date_moved',
    label: 'Joining date moved (to the owner)',
    text: 'Laboura: the joining date for {{candidateFirstName}} is now {{joiningDate}}, as you told us on the call. Call Laboura if this is not right.',
    variables: ['candidateFirstName', 'joiningDate'],
  },
  selection_cancelled: {
    name: 'selection_cancelled',
    label: 'Selection cancelled (to the job seeker)',
    // 2 Dec: tied to the person's own selection and registration so Meta keeps it as Utility.
    text: 'Laboura: the job you were selected for has been cancelled by the business. Your job seeker registration stays active, and our team will call you about other jobs.',
    variables: [],
  },
  replacement_upgrade_cancelled: {
    name: 'replacement_upgrade_cancelled',
    label: 'Replacement cancelled: salary difference not paid (to the owner)',
    text: 'Laboura: the replacement for {{businessName}} was cancelled because the salary difference was not paid in time. Call us if you still need staff.',
    variables: ['businessName'],
  },
  // Vacancies and candidates.
  vacancy_confirm_details: {
    name: 'vacancy_confirm_details',
    label: 'Vacancy being confirmed by code (to the owner)',
    text: 'Laboura: please check the vacancy at {{business}}: {{headcount}} x {{trade}}, salary {{salary}}, {{shift}} shift, starting {{startDate}}. Confirm it with your Laboura agent only if all these details are right.',
    variables: ['business', 'headcount', 'trade', 'salary', 'shift', 'startDate'],
  },
  vacancy_confirm_link: {
    name: 'vacancy_confirm_link',
    label: 'Vacancy confirm link (to the owner)',
    text: 'Laboura: please confirm the vacancy at {{business}} ({{headcount}} x {{trade}}, salary {{salary}}) here: {{link}} The link works for 48 hours.',
    variables: ['business', 'headcount', 'trade', 'salary', 'link'],
    samples: { link: 'https://app.laboura.com/p/vacancy/k7m4q2px' },
  },
  candidates_shared: {
    name: 'candidates_shared',
    label: 'Candidates shortlisted (to the owner)',
    // 2 Dec: tied to the owner's own vacancy request so Meta keeps it as Utility.
    text: 'Laboura: as requested for your vacancy, we have shortlisted candidates for you to review. See their profiles here: {{link}} Call us to book the interviews.',
    variables: ['link'],
    samples: { link: 'https://app.laboura.com/candidate-introductions/k7m4q2px' },
  },
  // Money.
  payment_request: {
    name: 'payment_request',
    label: 'Payment link',
    // 2 Dec: tied to the person's own account so Meta keeps it as Utility.
    text: 'Laboura payment request for your account: Rs {{amount}} to {{payeeName}}. Pay safely by UPI here: {{link}} Pay only through this link, and reply here if you have any question.',
    variables: ['amount', 'payeeName', 'link'],
    samples: { link: 'https://app.laboura.com/p/pay/k7m4q2px' },
  },
  payment_only_link: {
    name: 'payment_only_link',
    label: 'Payment-only link (someone else pays)',
    // 2 Dec: "short time only" reads as urgency (promotion) to Meta; this is the submitted text.
    text: 'Laboura: {{firstName}} asked you to pay Rs {{amount}} for their Laboura registration ({{code}}). Pay safely by UPI here: {{link}} For your security, this link expires after a while.',
    variables: ['firstName', 'amount', 'code', 'link'],
    samples: { link: 'https://app.laboura.com/p/pay-only/k7m4q2px' },
  },
  payment_receipt: {
    name: 'payment_receipt',
    label: 'Payment receipt',
    text: 'Thank you! Laboura received your payment. Your receipt: {{link}} Keep it for your records.',
    variables: ['link'],
    samples: { link: 'https://app.laboura.com/payments/receipt/k7m4q2px' },
  },
  placement_invoice: {
    name: 'placement_invoice',
    label: 'Invoice for the placement fee',
    text: 'Thank you! Laboura received your payment. Your invoice {{invoiceCode}}: {{link}} Keep it for your records.',
    variables: ['invoiceCode', 'link'],
    samples: { link: 'https://app.laboura.com/placements/invoice/k7m4q2px' },
  },
  payout_details_link: {
    name: 'payout_details_link',
    label: 'Add payout details (UPI or bank)',
    // 2 Dec: never asks for bank details in the message itself (Meta's Business Policy on financial identifiers).
    text: 'Laboura: to receive your payout, choose where we should pay you on this secure page: {{link}} The link works for 24 hours.',
    variables: ['link'],
    samples: { link: 'https://app.laboura.com/p/payout/k7m4q2px' },
  },
  // Records and consent.
  referral_partner_id: {
    name: 'referral_partner_id',
    label: 'Referral partner ID',
    text: 'Hi {{name}}, your Laboura referral partner ID is {{code}}. Keep it to follow the people you introduce.',
    variables: ['name', 'code'],
    samples: { code: 'RF-00007' },
  },
  consent_withdrawn: {
    name: 'consent_withdrawn',
    label: 'Consent withdrawn on a call',
    text: 'Laboura: as you asked on the call, your consent for {{purposes}} is withdrawn. To give consent again, ask your Laboura agent to send you a consent link and complete it on your phone.',
    variables: ['purposes'],
  },
  phone_number_changed: {
    name: 'phone_number_changed',
    label: 'Mobile number changed (to the old number)',
    text: 'Laboura: the mobile number on your Laboura record {{code}} was changed to one ending {{newLastFour}}. Call Laboura if this was not you.',
    variables: ['code', 'newLastFour'],
  },
  // Staff.
  // ---- end of Builder C's section ----

  // ==== Builder A (25 Nov, Master Guide rev 211): job seeker order Consent → Selfie → Payment → ID check ====
  // Sent by src/modules/job-seeker/job-seeker-flow.service.ts with sendPreferWhatsApp (WhatsApp first, SMS
  // backup). None starts or ends with a variable. registration_done is no longer sent to job seekers
  // (replaced by payment_received_id_left and guarantee_started); its entry above stays for old messages.
  details_saved_pay_next: {
    name: 'details_saved_pay_next',
    label: 'Job seeker: details saved, pay next',
    // 2 Dec: "ID is verified" made Meta's form read it as Authentication; this is the submitted text.
    text: 'Hi {{firstName}}, your details for Laboura registration {{code}} are saved. The next step is the payment of {{amount}} on your registration page: {{link}} Your {{days}} days of job search begin after your ID check is complete.',
    variables: ['firstName', 'code', 'amount', 'link', 'days'],
    samples: { amount: 'Rs 499', days: '30', link: 'https://app.laboura.com/p/register/k7m4q2px' },
  },
  payment_received_id_left: {
    name: 'payment_received_id_left',
    label: 'Job seeker: payment received, only the ID check is left',
    text: 'Hi {{firstName}}, payment received for Laboura registration {{code}}. Only your ID check is left: {{link}} Your {{days}} days start once your ID is verified.',
    variables: ['firstName', 'code', 'link', 'days'],
    samples: { days: '30', link: 'https://app.laboura.com/p/register/k7m4q2px' },
  },
  guarantee_started: {
    name: 'guarantee_started',
    label: 'Job seeker: your 30 days have started',
    text: 'Hi {{firstName}}, your ID check is complete and your {{days}} days have started. They end on {{endDate}}. Our team will call you about suitable jobs.',
    variables: ['firstName', 'days', 'endDate'],
    samples: { days: '30', endDate: '25 Dec 2026' },
  },
  id_check_failed_refund: {
    name: 'id_check_failed_refund',
    label: 'Job seeker: ID check did not pass, refund on request',
    text: 'Hi {{firstName}}, your ID check for Laboura registration {{code}} did not pass: {{reason}}. If the ID check cannot be completed, contact us for a full refund of {{amount}}. Reply to this message or call us.',
    variables: ['firstName', 'code', 'reason', 'amount'],
    samples: { reason: 'the name on the ID does not match your registration', amount: 'Rs 499' },
  },
  id_check_reminder: {
    name: 'id_check_reminder',
    label: 'Job seeker: reminder to finish the ID check',
    // 2 Dec: worded as an account update (a plain reminder is read as Marketing by Meta).
    text: 'Hi {{firstName}}, this is an update on your Laboura job seeker registration: your payment is received, but your ID check is still pending, so your {{days}} days have not started yet. You can complete the ID check here: {{link}} Reply to this message if you need help.',
    variables: ['firstName', 'days', 'link'],
    samples: { days: '30', link: 'https://app.laboura.com/p/register/k7m4q2px' },
  },
  // ==== end of Builder A section ====
  // ---- Submitted to Meta on 3 Dec 2026; the software does not send these yet (pending list items 18, 22, 27) ----
  interview_reminder: {
    name: 'interview_reminder',
    label: 'Interview reminder (to the job seeker) — not sent yet',
    text: 'Hi {{firstName}}, a reminder from Laboura: your interview at {{businessName}} is on {{interviewTime}}. Please reach on time, and call Laboura if you cannot come.',
    variables: ['firstName', 'businessName', 'interviewTime'],
  },
  interview_reminder_owner: {
    name: 'interview_reminder_owner',
    label: 'Interview reminder (to the owner) — not sent yet',
    text: 'Laboura reminder: {{candidateFirstName}} is coming to {{businessName}} for an interview on {{interviewTime}}. Call Laboura if the time needs to change.',
    variables: ['candidateFirstName', 'businessName', 'interviewTime'],
  },
  refund_approved: {
    name: 'refund_approved',
    label: 'Refund approved — not sent yet',
    text: 'Hi {{firstName}}, your refund of Rs {{amount}} for Laboura record {{code}} is approved. We will message you again when it is paid.',
    variables: ['firstName', 'amount', 'code'],
    samples: { amount: '499' },
  },
  refund_paid: {
    name: 'refund_paid',
    label: 'Refund paid — not sent yet',
    text: 'Hi {{firstName}}, Laboura has paid your refund of Rs {{amount}} for record {{code}}. Reply to this message if you do not see it in your account.',
    variables: ['firstName', 'amount', 'code'],
    samples: { amount: '499' },
  },
  referral_payout_paid: {
    name: 'referral_payout_paid',
    label: 'Referral payout paid (to the partner) — not sent yet',
    text: 'Hi {{firstName}}, Laboura has paid your referral payout of Rs {{amount}} for introducing {{leadFirstName}}. Reply to this message if you do not see it in your account.',
    variables: ['firstName', 'amount', 'leadFirstName'],
    samples: { amount: '150' },
  },
  referral_lead_joined: {
    name: 'referral_lead_joined',
    label: 'Referral: the person introduced joined a job — not sent yet',
    text: 'Hi {{firstName}}, an update on your Laboura referral: {{leadFirstName}}, whom you introduced, has joined a job. Your payout of Rs {{amount}} will be paid as per your referral partner terms.',
    variables: ['firstName', 'leadFirstName', 'amount'],
    samples: { amount: '150' },
  },
  replacement_difference_due: {
    name: 'replacement_difference_due',
    label: 'Replacement salary difference due (to the owner) — not sent yet',
    text: 'Laboura: your replacement candidate {{candidateFirstName}} for {{businessName}} is selected at a salary of {{newSalary}}, higher than the earlier {{oldSalary}}. As per your agreement, the fee on the difference is Rs {{amount}}. Please pay by {{dueDate}} here: {{link}} If it is not paid by then, this replacement is cancelled.',
    variables: ['candidateFirstName', 'businessName', 'newSalary', 'oldSalary', 'amount', 'dueDate', 'link'],
    samples: { candidateFirstName: 'Suresh', newSalary: '₹18,000', oldSalary: '₹15,000', amount: '450', dueDate: '10 Dec 2026', link: 'https://app.laboura.com/p/fee/k7m4q2px' },
  },
  replacement_difference_reminder: {
    name: 'replacement_difference_reminder',
    label: 'Replacement salary difference reminder (to the owner) — not sent yet',
    text: 'Laboura: this is an update on your replacement candidate {{candidateFirstName}}. The fee of Rs {{amount}} on the salary difference is still pending. Please pay by {{dueDate}} here: {{link}} After that date, the replacement is cancelled.',
    variables: ['candidateFirstName', 'amount', 'dueDate', 'link'],
    samples: { candidateFirstName: 'Suresh', amount: '450', dueDate: '10 Dec 2026', link: 'https://app.laboura.com/p/fee/k7m4q2px' },
  },
  // ---- Proposed in the 3 Dec deep check (pending list items 18 and 35). Submit to Meta (Utility,
  // English, variable type Name); until approved each send falls back to SMS. ----
  hit_recorded: {
    name: 'hit_recorded',
    label: 'Missed response recorded (to the job seeker) — submit to Meta',
    text: 'Hi {{firstName}}, an update on your Laboura job seeker registration {{code}}: {{reason}} was recorded as missed response {{hitCount}} of 3. After 3, your registration is paused as per your terms. Reply to this message if this is not right.',
    variables: ['firstName', 'code', 'reason', 'hitCount'],
    samples: { code: 'JS-01234', reason: 'not replying to an interview offer', hitCount: '1' },
  },
  registration_paused: {
    name: 'registration_paused',
    label: 'Registration paused after 3 missed responses — submit to Meta',
    text: 'Hi {{firstName}}, your Laboura job seeker registration {{code}} is paused because 3 missed responses were recorded, as per your terms. Reply to this message or call Laboura if you think this is a mistake or want to start again.',
    variables: ['firstName', 'code'],
    samples: { code: 'JS-01234' },
  },
  joining_reward_paid: {
    name: 'joining_reward_paid',
    label: 'Joining reward paid (to the job seeker) — submit to Meta',
    text: 'Hi {{firstName}}, Laboura has paid your joining reward of Rs {{amount}} for completing 30 days at your job. Reply to this message if you do not see it in your account.',
    variables: ['firstName', 'amount'],
    samples: { amount: '200' },
  },
  replacement_request_received: {
    name: 'replacement_request_received',
    label: 'Replacement request recorded (to the owner) — submit to Meta',
    text: 'Laboura: we have recorded that {{candidateFirstName}} left {{businessName}} on {{leftDate}}. Our team will check it as per your agreement and contact you about a replacement.',
    variables: ['candidateFirstName', 'businessName', 'leftDate'],
    samples: { candidateFirstName: 'Suresh', leftDate: '2 Dec 2026' },
  },
  replacement_request_decided: {
    name: 'replacement_request_decided',
    label: 'Replacement request decided (to the owner) — submit to Meta',
    text: 'Laboura: an update on your replacement request for {{candidateFirstName}} at {{businessName}}: {{decision}}. Call Laboura or reply to this message if you have a question.',
    variables: ['candidateFirstName', 'businessName', 'decision'],
    samples: { candidateFirstName: 'Suresh', decision: 'approved, our team will send you new candidates' },
  },
  interview_rescheduled: {
    name: 'interview_rescheduled',
    label: 'Interview moved (to the job seeker) — submit to Meta',
    text: 'Laboura: your interview at {{businessName}} has been moved to {{interviewTime}}. Please reach on time, and call Laboura or reply here if you cannot come.',
    variables: ['businessName', 'interviewTime'],
  },
  interview_rescheduled_owner: {
    name: 'interview_rescheduled_owner',
    label: 'Interview moved (to the owner) — submit to Meta',
    text: 'Laboura: the interview with {{candidateFirstName}} at {{businessName}} has been moved to {{interviewTime}}. Call Laboura or reply here if this time does not work.',
    variables: ['candidateFirstName', 'businessName', 'interviewTime'],
    samples: { candidateFirstName: 'Suresh' },
  },
  interview_cancelled_by_laboura: {
    name: 'interview_cancelled_by_laboura',
    label: 'Interview cancelled by the agent (to the job seeker) — submit to Meta',
    text: 'Laboura: your interview at {{businessName}} on {{interviewTime}} has been cancelled. Your job seeker registration stays active, and our team will call you about other jobs.',
    variables: ['businessName', 'interviewTime'],
  },
  interview_cancelled_owner: {
    name: 'interview_cancelled_owner',
    label: 'Interview cancelled (to the owner) — submit to Meta',
    text: 'Laboura: the interview with {{candidateFirstName}} at {{businessName}} on {{interviewTime}} has been cancelled. Our team will contact you about other candidates for your vacancy.',
    variables: ['candidateFirstName', 'businessName', 'interviewTime'],
    samples: { candidateFirstName: 'Suresh' },
  },
} as const satisfies Record<string, WhatsAppTemplateDef>;

export type WhatsAppTemplateName = keyof typeof WHATSAPP_TEMPLATES;

export const NEW_WHATSAPP_TEMPLATE_NAMES = Object.keys(WHATSAPP_TEMPLATES) as WhatsAppTemplateName[];

export function whatsappTemplate(name: string): WhatsAppTemplateDef | null {
  return (WHATSAPP_TEMPLATES as Record<string, WhatsAppTemplateDef>)[name] ?? null;
}

/** The templates an agent may pick in the WhatsApp tab once the 24-hour window has closed. */
export function agentTemplates(): WhatsAppTemplateDef[] {
  return Object.values(WHATSAPP_TEMPLATES as Record<string, WhatsAppTemplateDef>).filter((t) => t.agentPickable);
}

/** The text a template sends, with its variables filled (missing ones left empty). */
export function renderTemplate(name: string, variables: Record<string, string> = {}): string {
  const def = whatsappTemplate(name);
  if (!def) return '';
  return def.text.replace(/\{\{(\w+)\}\}/g, (_, key: string) => variables[key] ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Words used when a detail is missing (3 Dec deep check, item 32): Meta refuses a
 * template whose parameter is empty, so a missing detail never goes out blank.
 */
export const MISSING_DETAIL_WORDS: Record<string, string> = {
  firstName: 'there',
  candidateName: 'there',
  candidateFirstName: 'the candidate',
  leadFirstName: 'the person you introduced',
  name: 'there',
  shift: 'any',
  area: 'Bengaluru',
  address: 'address shared by your agent',
  contactPerson: 'the owner',
  trade: 'suitable',
  jobType: 'a job',
  startDate: 'as soon as possible',
  joiningDate: 'the agreed date',
  reason: 'a reason recorded by our team',
  businessName: 'the business',
  leftDate: 'the recorded date',
  decision: 'decided, your agent will call you',
};

/**
 * One parameter value as Meta accepts it (item 32): no line breaks or tabs, no
 * more than one space in a row, at most 1024 characters, never empty (Meta
 * refuses all of these). An empty value gets the plain words above, or "-".
 */
export function cleanTemplateValue(key: string, value: unknown): string {
  const text = String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,.;:-]+|[\s,;:-]+$/g, '')
    .trim()
    .slice(0, 1024);
  return text || MISSING_DETAIL_WORDS[key] || '-';
}

/**
 * The parameter name Meta knows a variable by: lowercase with underscores
 * (`firstName` → `first_name`, `newLastFour` → `new_last_four`). Used in the send
 * payload and in the submission sheet, so the two always agree.
 */
export function metaParameterName(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

/** Example values for the submission sheet (Meta asks for one per variable). */
export const SAMPLE_VALUES: Record<string, string> = {
  firstName: 'Ravi',
  candidateName: 'Ravi Kumar',
  candidateFirstName: 'Ravi',
  leadFirstName: 'Suresh',
  name: 'Ravi Kumar',
  code: 'LB-00123',
  referralCode: 'RF-00007',
  link: 'https://app.laboura.com/p/register/k7m4q2px',
  step: 'selfie',
  businessName: 'Sri Ganesh Hotel',
  business: 'Sri Ganesh Hotel',
  trade: 'cook',
  jobType: 'Cook',
  area: 'JP Nagar',
  address: '12, 15th Cross, JP Nagar',
  salaryRange: '₹15,000–₹18,000',
  salary: '₹15,000–₹18,000 a month',
  shift: 'day',
  interviewDay: '26 Nov 2026',
  interviewTime: '26 Nov 2026, 11:00 am',
  contactPerson: 'Mr Prakash',
  joiningDate: '1 Dec 2026',
  headcount: '2',
  startDate: '1 Dec 2026',
  amount: '499.00',
  payeeName: 'Laboura',
  invoiceCode: 'INV-2026-00045',
  purposes: 'calls about jobs',
  newLastFour: '3210',
  dates: '24 Nov 2026 to 26 Nov 2026',
  decision: 'approved',
  photoLink: 'https://app.laboura.com/photo/k7m4q2px',
  result: 'selected, salary ₹15,000, joining 1 Dec 2026',
};

/** The example value for one variable of one template. */
export function sampleValue(def: WhatsAppTemplateDef, key: string): string {
  if (def.category === 'authentication' && key === 'code') return '482913';
  return def.samples?.[key] ?? SAMPLE_VALUES[key] ?? key;
}

/** Plain words for a registration step, used in the "stopped part-way" message. */
export const STEP_WORDS: Record<string, string> = {
  consent: 'consent',
  selfie: 'selfie',
  id_check: 'ID check',
  id_team_lead_check: 'ID check',
  terms: 'terms',
  trade_pending: 'terms',
  payment: 'payment',
  payment_failed: 'payment',
  upi: 'UPI details',
};
