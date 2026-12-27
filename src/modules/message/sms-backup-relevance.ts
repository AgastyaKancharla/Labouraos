/**
 * Is a WhatsApp's SMS backup still worth sending? (CEO browser test 5 Dec, NB-31.)
 *
 * A WhatsApp sent in the evening gets its SMS backup the next morning (1 working hour,
 * 9 AM–9 PM; on the test site the pretend WhatsApp is never "delivered", so every message
 * gets one). By then the step it asks for is often done: JS-00013 got the registration link
 * and the payment link by SMS at 10:00 although he had consented and paid at 00:05. Before
 * the backup goes, the person's state is read again and the backup is dropped (marked
 * skipped) when:
 *   - the same message (template) already reached him by SMS after this WhatsApp went;
 *   - a link to pay or to finish registering, when he paid after the WhatsApp went, or his
 *     30 days have started;
 *   - a payment link whose payment is no longer waiting (paid, failed, cancelled…);
 *   - "only your ID check is left", the ID-check reminder or "ID check failed — refund",
 *     once his 30 days have started.
 * Everything else goes as before.
 */

/** Payment statuses that still wait for the payer. */
const PAYMENT_WAITING = ['pending', 'processing'];

/** Links that lead to the registration steps up to and including the ₹499. */
const BEFORE_PAYMENT_TEMPLATES = ['consent_link', 'js_consent_link', 'js_pay_first', 'js_pay_full', 'details_saved_pay_next', 'js_steps_left_details', 'js_steps_left_pay', 'payment_stuck', 'registration_stopped'];
/** Links to pay a payment request. */
const PAYMENT_LINK_TEMPLATES = ['payment_request', 'biz_pay_link', 'js_pay_balance', 'payment_only_link', 'payment_stuck'];
/** Messages about the ID step, after the ₹499. */
const ID_STEP_TEMPLATES = ['payment_received_id_left', 'id_check_reminder', 'id_check_failed_refund'];

export interface SmsBackupState {
  template: string;
  /** When the WhatsApp went. */
  whatsappSentAt: Date;
  /** The job seeker the message is about (subjectType job_seeker), when there is one. */
  jobSeeker?: { paymentReceivedAt: Date | null; guaranteeStartsAt: Date | null } | null;
  /** The payment the message is about (relatedType payment), when there is one. */
  payment?: { status: string } | null;
  /** The same template already went to the same person by SMS after the WhatsApp. */
  sameSmsSentSince: boolean;
}

/** Why the backup is no longer wanted, or null to send it. */
export function staleSmsBackupReason(state: SmsBackupState): string | null {
  if (state.sameSmsSentSince) return 'already_sent_by_sms';
  const seeker = state.jobSeeker;
  if (PAYMENT_LINK_TEMPLATES.includes(state.template) && state.payment && !PAYMENT_WAITING.includes(state.payment.status)) {
    return 'payment_no_longer_waiting';
  }
  if (seeker && BEFORE_PAYMENT_TEMPLATES.includes(state.template)) {
    if (seeker.guaranteeStartsAt) return 'registration_finished';
    if (seeker.paymentReceivedAt && seeker.paymentReceivedAt.getTime() >= state.whatsappSentAt.getTime()) return 'paid_since';
  }
  if (seeker && PAYMENT_LINK_TEMPLATES.includes(state.template) && !state.payment) {
    if (seeker.paymentReceivedAt && seeker.paymentReceivedAt.getTime() >= state.whatsappSentAt.getTime()) return 'paid_since';
  }
  if (seeker && ID_STEP_TEMPLATES.includes(state.template) && seeker.guaranteeStartsAt) return 'id_step_done';
  return null;
}
