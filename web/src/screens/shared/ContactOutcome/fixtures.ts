import type { OutcomeOptions } from './api';

/** GET /contact-outcomes/options as the server sends it (tests only). */
export const outcomeOptionsFixture: OutcomeOptions = {
  groups: ['won', 'later', 'closed', 'dead'],
  outcomes: [
    { code: 'registered', label: 'Registered / link sent', group: 'won', needs: 'none' },
    { code: 'business_lead', label: 'Business lead – vacancy taken', group: 'won', needs: 'none' },
    { code: 'partner_signed', label: 'Partner signed up', group: 'won', needs: 'none' },
    { code: 'call_back', label: 'Interested – call back', group: 'later', needs: 'date_time' },
    { code: 'future', label: 'Future', group: 'later', needs: 'month' },
    { code: 'not_interested', label: 'Not interested', group: 'closed', needs: 'reasons' },
    { code: 'already_registered', label: 'Already registered', group: 'closed', needs: 'none' },
    { code: 'question_answered', label: 'Question answered', group: 'closed', needs: 'none' },
    { code: 'no_reply', label: 'No reply', group: 'dead', needs: 'none' },
    { code: 'wrong_number_spam', label: 'Wrong number / spam', group: 'dead', needs: 'none' },
  ],
  reasons: [
    { code: 'fee_too_high', label: 'Fee too high' },
    { code: 'found_job', label: 'Found a job' },
    { code: 'no_job_area_trade', label: 'No job in my area / trade' },
    { code: 'does_not_trust', label: 'Does not trust' },
    { code: 'just_enquiring', label: 'Just enquiring' },
    { code: 'other', label: 'Other' },
  ],
  noteMin: 3,
  noteMax: 200,
};
