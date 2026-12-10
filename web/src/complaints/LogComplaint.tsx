import { api } from '../lib/api/client';
import { FormAction } from '../screens/finance/_kit/kit';

export const COMPLAINT_CATEGORIES = [
  { value: 'refund', label: 'Refund' },
  { value: 'offer', label: 'Job offer' },
  { value: 'agent_behaviour', label: 'Agent behaviour' },
  { value: 'payment_not_showing', label: 'Payment not showing' },
  { value: 'candidate_quality', label: 'Candidate quality' },
  { value: 'replacement', label: 'Replacement' },
  { value: 'invoice', label: 'Invoice or fee' },
  { value: 'payout', label: 'Payout late or wrong' },
  { value: 'money_taken', label: "Money taken in Laboura's name" },
  { value: 'fraud', label: 'Fraud' },
  { value: 'harassment', label: 'Harassment or safety' },
  { value: 'privacy', label: 'Data or privacy' },
  { value: 'staff_grievance', label: 'Staff grievance' },
  { value: 'other', label: 'Something else' },
];

/**
 * "Log a complaint" (10 Dec 2026): who complained, about what, how it reached us and what they said. The server
 * picks who handles it (Team Lead, Finance, HR or the CEO) and starts the 24-hour and 7-day clocks. Pass `code`
 * to start from a job seeker, business or partner profile.
 */
export function LogComplaint({ kind, code }: { kind?: 'job_seeker' | 'business' | 'partner'; code?: string }) {
  return (
    <FormAction
      label="Log a complaint"
      variant="secondary"
      title="Log a complaint"
      description="Write what the person said, in a few words. The right person is told, and they must acknowledge it in 24 hours and resolve it in 7 days (money questions in 48 hours; fraud the same day)."
      confirmLabel="Log it"
      fields={[
        { name: 'complainantKind', kind: 'select', label: 'Who is complaining', initial: kind ?? 'job_seeker', options: [{ value: 'job_seeker', label: 'Job seeker' }, { value: 'business', label: 'Business' }, { value: 'partner', label: 'Referral partner' }, { value: 'staff', label: 'Staff member' }, { value: 'other', label: 'Someone else' }] },
        { name: 'complainantCode', kind: 'text', label: 'Their code (optional)', initial: code ?? '', placeholder: 'JS-00001' },
        { name: 'category', kind: 'select', label: 'What about', options: COMPLAINT_CATEGORIES },
        { name: 'channel', kind: 'select', label: 'How it reached us', options: [{ value: 'call', label: 'Call' }, { value: 'whatsapp', label: 'WhatsApp' }, { value: 'app', label: 'App' }, { value: 'field', label: 'Field visit' }, { value: 'letter', label: 'Letter or email' }, { value: 'other', label: 'Other' }] },
        { name: 'summary', kind: 'text', label: 'What they said (10 to 600 characters)', required: true, check: (v) => (typeof v === 'string' && v.trim().length > 0 && v.trim().length < 10 ? 'Say a little more (at least 10 characters)' : typeof v === 'string' && v.trim().length > 600 ? 'Keep it to 600 characters' : undefined) },
      ]}
      run={(v) => api.post('/complaints', { complainantKind: v.complainantKind, complainantCode: v.complainantCode || undefined, category: v.category, channel: v.channel, summary: v.summary })}
      success={(r) => `Logged as ${(r as { code?: string }).code ?? 'a complaint'}`}
    />
  );
}
