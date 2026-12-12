/**
 * OTP purposes bound to one record, for codes a staff member asks the owner to
 * read out (sent with OtpService.sendBoundOtp, never through POST /otp/send).
 * A code sent for one interview or visit never completes another, and a code
 * from another flow never completes these.
 */

/** FA15f/FA15s: the owner confirms an interview result in the shop. */
export function interviewResultOtpPurpose(interviewId: string): string {
  return `interview_result:${interviewId}`;
}

/** FA06 / the visit form: the owner proves he is present at a verification visit. */
export function ownerVisitOtpPurpose(assignmentId: string): string {
  return `owner_visit:${assignmentId}`;
}

/**
 * Matchmaker console (12 Dec 2026): an office agent records the result. The code the owner reads out is bound to the interview AND to
 * the exact details he was told (decision, salary, joining date, reason), so changing them after the owner saw the message
 * makes his code useless: `details` is a short hash of those fields (interview-staff-result.service.ts).
 */
export function interviewStaffResultOtpPurpose(interviewId: string, details: string): string {
  return `interview_result_staff:${interviewId}:${details}`;
}
