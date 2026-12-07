/**
 * How an interview happens, as the Laboura app shows it (owner, 7 Dec 2026): in person or by phone.
 * From `Interview.interviewType` (field-selling BOOKED_INTERVIEW_TYPES and the in-shop call):
 *   - `phone` (Laboura calls both at the set time) and `in_shop_call` (the call from the shop is the
 *     interview) → `phone`;
 *   - `at_shop`, `walk_in`, `laboura_office` → `in_person`;
 *   - not set (older bookings): a walk-in vacancy's booking is in person (walk-ins are always at the
 *     workplace); otherwise not known → `null`.
 */
export type CustomerInterviewType = 'in_person' | 'phone';

const PHONE_TYPES = ['phone', 'in_shop_call'];
const IN_PERSON_TYPES = ['at_shop', 'walk_in', 'laboura_office'];

export function customerInterviewType(
  interviewType: string | null | undefined,
  vacancyInterviewType?: string | null,
): CustomerInterviewType | null {
  if (interviewType && PHONE_TYPES.includes(interviewType)) return 'phone';
  if (interviewType && IN_PERSON_TYPES.includes(interviewType)) return 'in_person';
  if (!interviewType && vacancyInterviewType === 'walk_in') return 'in_person';
  return null;
}
