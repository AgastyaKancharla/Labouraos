import { formatINR } from '../../common/money/money';

/** The numbers the playbook quotes, read from Settings so a changed price changes every script. */
export interface PlaybookNumbers {
  activationFeePaise: number;
  placementFeePercent: number;
  gstPercent: number;
  referralPayoutPaise: number;
  jobSeekerGuaranteeDays: number;
  offerReplyHours: number;
  firstHireFeePaise: number;
  firstHireRefundDays: number;
  firstHireRefundTurnDowns: number;
  replacementWindowDays: number;
  claimReportDays: number;
  noBypassMonths: number;
}

export interface PlaybookItem {
  id: string;
  title: string;
  /** What to say or do, in order. */
  steps?: string[];
  /** A question people ask, and the answer to give. */
  answer?: string;
  /** Things that must never be said or done on this call. */
  never?: string[];
}
export interface PlaybookSection {
  id: string;
  title: string;
  intro?: string;
  items: PlaybookItem[];
}
export interface PracticeQuestion {
  id: string;
  question: string;
  options: string[];
  /** Index into options. */
  correct: number;
  why: string;
}
export interface Playbook {
  sections: PlaybookSection[];
  practice: PracticeQuestion[];
}

/**
 * The call playbook (10 Dec 2026, owner: nothing after launch): what to say on each kind of call, answers to the
 * questions people ask, what never to say, and a practice quiz. It follows the call-audit form (the nine critical
 * fails) so what an agent learns here is what is checked. Prices and days come from Settings.
 *
 * `showAmounts` (default true, 14 Dec 2026, QA BUG-MGR-01): false for a role that never sees money
 * (the Manager, and any future money-blind role) — call agents and field agents still need the real
 * figure to read out on a call, but a Manager's answer goes through the money-visibility interceptor,
 * which used to leave a literal "₹ (hidden)" sitting inside these sentences ("Pay ₹ (hidden) by
 * Laboura's link only"). Rather than let that happen, these sentences are built without any rupee
 * figure at all for a money-blind viewer — worded to read naturally either way.
 */
export function buildPlaybook(n: PlaybookNumbers, showAmounts = true): Playbook {
  const fee = showAmounts ? formatINR(n.activationFeePaise) : 'the registration fee';
  const first = showAmounts ? formatINR(n.firstHireFeePaise) : 'the first-hire fee';
  const payout = showAmounts ? formatINR(n.referralPayoutPaise) : 'the referral payout';
  const gst = n.gstPercent > 0 ? `${n.gstPercent}% GST is added` : 'no GST is added until Laboura is registered for GST';
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const sections: PlaybookSection[] = [
    {
      id: 'start',
      title: 'Start every call',
      intro: 'The same opening for every outgoing call. The audit looks for the first two.',
      items: [
        {
          id: 'opening',
          title: 'The first 30 seconds',
          steps: [
            'Say your name and "Laboura".',
            'Say the call is recorded: "This call is recorded for quality."',
            'Ask if it is a good time. If not, agree a time and end politely.',
            'Say why you are calling in one sentence.',
          ],
          never: ['Start with the pitch before the notice.', 'Call anyone who asked not to be called, or is marked do-not-call.'],
        },
        {
          id: 'closing',
          title: 'Closing the call',
          steps: ['Repeat the next step: what, when, who ("I will send the link now; please pay by 6 PM").', 'Ask "Anything else?".', 'Thank them.', 'Pick the outcome that is true, and write a short note with no personal numbers.'],
          never: ['Mark "rejected offer" when he said yes: it can end his refund.', 'Mark "not interested" to skip work.'],
        },
      ],
    },
    {
      id: 'job-seeker',
      title: 'Job seeker calls',
      items: [
        {
          id: 'js-register',
          title: 'Helping him register',
          steps: ['Details, then the notice, then the consent ticks (they are his, never tick for him).', 'Selfie.', `Pay ${fee} by Laboura's link only.`, 'ID check by the link: he scans his Aadhaar QR himself.'],
          never: ['Ask for the Aadhaar number or a card photo on the call or WhatsApp.', 'Say "send a screenshot": the payment is matched by Laboura.'],
        },
        {
          id: 'js-offer',
          title: 'Offer and interview',
          steps: [`Tell him the business, the time and the place.`, `He has ${n.offerReplyHours} hours to answer.`, 'If he wants to say no to a suitable offer, tell him first, once and without pressure: it counts as a hit and it ends his refund.'],
          never: ['Promise that he will get the job or a salary.', 'Say "you got a hit" as a threat.'],
        },
        {
          id: 'js-refund',
          title: 'Refund question',
          steps: [`If no suitable offer comes within ${n.jobSeekerGuaranteeDays} days, ${fee} is refunded in full.`, 'A person releases it after a check. Do not promise a date unless the system shows one.'],
        },
      ],
    },
    {
      id: 'business',
      title: 'Business calls',
      items: [
        {
          id: 'biz-plans',
          title: 'Explaining the two plans fairly',
          steps: [
            `First hire: ${first} after the agreement is signed, for one person; ${gst}. No replacement and no refund once the person is given. Full refund if nobody is selected in ${n.firstHireRefundDays} days, unless the business turned down ${n.firstHireRefundTurnDowns}.`,
            `Or ${n.placementFeePercent}% of the first month's salary, paid when the person is selected, with a guarantee and free replacements.`,
            'Every later hire is the same percentage, paid within 24 hours of selection.',
            'The agreement is signed by OTP. Read the no-bypass clause aloud.',
          ],
          never: ['Quote a fee that is not the one on the agreement.', 'Take any payment except through Laboura\'s link.'],
        },
        {
          id: 'biz-vacancy',
          title: 'Taking a vacancy',
          steps: ['Trade, headcount, salary (at or above the minimum wage), shift (16 hours at most), timings.', 'Repeat it back before you save it. The owner confirms by code.'],
        },
        {
          id: 'biz-replacement',
          title: 'Replacement claim',
          steps: [`Within ${n.claimReportDays} days of the worker leaving, take the reason from the list, then make the exit call.`, 'Never promise the outcome: the decision is made after the check.'],
        },
      ],
    },
    {
      id: 'partner',
      title: 'Referral partner calls',
      items: [
        {
          id: 'partner-payout',
          title: 'When the payout comes',
          answer: `${cap(payout)} is paid when the person the partner referred joins a job, not when they register or pay. A person who is paid cannot be claimed twice.`,
        },
      ],
    },
    {
      id: 'faq',
      title: 'Questions people ask',
      intro: 'Answer with the facts. Never argue; offer to have a senior call back.',
      items: [
        { id: 'faq-scam', title: '"Is this a scam? Why do I pay?"', answer: `${cap(fee)}${showAmounts ? ' is the registration fee,' : ' is'} paid only by Laboura's own link and shown on a receipt. If no suitable offer comes within ${n.jobSeekerGuaranteeDays} days it is refunded in full after a check. Laboura's details are on the terms page he accepted.` },
        { id: 'faq-30days', title: '"When do my days start?"', answer: `The ${n.jobSeekerGuaranteeDays} days start when he has both paid and finished the ID check, whichever comes later.` },
        { id: 'faq-salary', title: '"The salary is too low."', answer: 'Offers match his trade, the salary range he gave, distance and shift. If the pay is below the lowest he agreed to, saying no is never a hit. Saying no to a suitable offer counts as a hit and ends his refund, and three hits switch his profile off. Tell him this clearly, once.' },
        { id: 'faq-fast', title: '"Send someone faster."', answer: 'Say what is being done (matching, the interview time) and when you will call back. Do not promise a date you cannot keep.' },
        { id: 'faq-bypass', title: '"Can I just hire him directly?"', answer: `Not for ${n.noBypassMonths} months after Laboura introduced him: hiring around Laboura carries a higher charge, which is in the agreement the owner signed. Never suggest contacting the person directly.` },
        { id: 'faq-complaint', title: 'Someone wants to complain', answer: 'Listen, do not defend. Use "Log a complaint" in the console: the right person is told and must acknowledge it in 24 hours. Tell the person you will get back to them.' },
        { id: 'faq-dnc', title: '"Do not call me again."', answer: 'Apologise, mark do-not-call, and stop. Calling again is a critical fail.' },
      ],
    },
    {
      id: 'never',
      title: 'Never, on any call',
      intro: 'Any one of these fails the call audit.',
      items: [
        {
          id: 'critical',
          title: 'The nine critical fails',
          never: [
            'No recording notice on an outgoing call.',
            'A promise beyond the terms ("you will surely get a job", "refund any time").',
            'A wrong money statement, or money asked outside Laboura\'s link.',
            'Asking or noting religion, caste, marital status or health.',
            'Pressure, abuse or discrimination.',
            'Ignoring a do-not-call.',
            'Asking for an Aadhaar number or card photo, or telling one person another\'s details.',
            'A false outcome or note.',
            'Helping anyone bypass Laboura.',
          ],
        },
      ],
    },
  ];
  const practice: PracticeQuestion[] = [
    { id: 'p1', question: 'When must you say the call is recorded?', options: ['Only if he asks', 'In the first 30 seconds of an outgoing call', 'At the end of the call'], correct: 1, why: 'No recording notice is a critical fail.' },
    { id: 'p2', question: `A job seeker says "I paid ${fee}, send you a screenshot?" What do you say?`, options: ['Yes, send it on WhatsApp', "No need: payment is matched by Laboura, and only Laboura's link is used", 'Pay me directly instead'], correct: 1, why: 'Never ask for a screenshot or money outside the link.' },
    { id: 'p3', question: 'When do the job seeker\'s days to get an offer start?', options: ['When he registers', 'When he has paid and finished the ID check', 'When the first call is made'], correct: 1, why: `${n.jobSeekerGuaranteeDays} days start when he is both paid and ID-verified.` },
    { id: 'p4', question: 'A job seeker asks "will I surely get a job?"', options: ['Yes, within a week', 'Say offers match his trade and range, nothing is promised', 'Say it depends on his luck'], correct: 1, why: 'A promise beyond the terms is a critical fail.' },
    { id: 'p5', question: 'He wants to say no to a suitable offer. What must you tell him first?', options: ['Nothing, just save it', 'It counts as a hit and it ends his refund', 'His profile is switched off at once'], correct: 1, why: 'A no to a suitable offer is a hit and ends the refund. Say it once, clearly, never as a threat. The profile is switched off only at three hits.' },
    { id: 'p6', question: showAmounts ? `When is the ${formatINR(n.referralPayoutPaise)} referral payout earned?` : 'When is the referral payout earned?', options: ['When the person registers', 'When the person pays', 'When the referred person joins a job'], correct: 2, why: 'The payout follows the joining, not the payment.' },
    { id: 'p7', question: 'An owner says "give me his number, I will hire him myself." You say:', options: ['Here is his number', 'Hiring around Laboura carries a charge in your agreement; please go through us', 'Do what you want'], correct: 1, why: 'Helping bypass Laboura is a critical fail; the no-bypass clause is in the agreement.' },
    { id: 'p8', question: 'He said "do not call me again." You:', options: ['Call once more tomorrow', 'Mark do-not-call and stop', 'Message him on WhatsApp instead'], correct: 1, why: 'Ignoring a do-not-call is a critical fail.' },
  ];
  return { sections, practice };
}
