import { INTERVIEW_KINDS } from './hiring-rules';

/**
 * Role-specific interview kits (owner decision 11 Dec 2026): four fixed rounds per kit, each with its own scored
 * questions. Every question says what a 5 looks like (`good`) and what a 1 looks like (`poor`), so two interviewers
 * mark the same answer the same way. They are rules, so they live in code (same idea as the call quality form).
 *
 * Texts hold no prices, percentages, shift hours, working days or other numbers: those live in the pricing settings and the training notes and
 * change there. Nothing asks about religion, caste, marital status or health.
 *
 * Who interviews each round (`interviewerRoles`) is a suggestion shown on the screen; the server does not enforce it.
 */
export type InterviewKind = (typeof INTERVIEW_KINDS)[number];

export const CALL_TRACKS = ['job_seeker', 'business'] as const;
export type CallTrack = (typeof CALL_TRACKS)[number];

export const KIT_ROUND_NUMBERS = [1, 2, 3, 4] as const;
export type KitRoundNo = (typeof KIT_ROUND_NUMBERS)[number];

export interface KitQuestion {
  key: string;
  text: string;
  /** What a 5 looks like. */
  good: string;
  /** What a 1 looks like. */
  poor: string;
}

export interface KitRound {
  roundNo: KitRoundNo;
  kind: InterviewKind;
  title: string;
  /** Who usually takes the round (a suggestion). */
  interviewerRoles: readonly string[];
  questions: readonly KitQuestion[];
}

export interface InterviewKit {
  key: string;
  role: 'call_agent' | 'field_agent';
  /** Call agents only; null for the field agent kit. */
  track: CallTrack | null;
  title: string;
  rounds: readonly KitRound[];
}

/** A score is 1 to 5; a kit round's average is shown as a percentage of the best possible total. */
export const KIT_MIN_SCORE = 1;
export const KIT_MAX_SCORE = 5;
/** The note on a kit round's result is required (a short line about the job only). */
export const KIT_NOTE_MIN = 10;
export const KIT_NOTE_MAX = 300;

const q = (key: string, text: string, good: string, poor: string): KitQuestion => ({ key, text, good, poor });

/** Rounds 1, 2 and 4 are the same for both call tracks; only the key prefix differs. */
function callScreen(p: 'cs' | 'cb'): KitRound {
  return {
    roundNo: 1,
    kind: 'screen',
    title: 'Phone screen',
    interviewerRoles: ['hr'],
    questions: [
      q(`${p}1_clarity`, 'How clearly does the candidate speak and explain themselves on the phone?', 'Clear, complete sentences. Easy to follow the first time.', 'Mumbles or rambles. Has to be asked to repeat.'),
      q(`${p}1_languages`, 'Can the candidate work in Kannada, Hindi and English?', 'Comfortable in all three and switches easily to match the caller.', 'Cannot manage two of the three.'),
      q(`${p}1_shift_fit`, 'Can the candidate work the current shift hours and working days set by the company for this role?', 'Says yes without hesitation after hearing the current hours and days, and has no clash with study, a second job or travel.', 'Cannot commit to the shift hours or the working days.'),
      q(`${p}1_motivation`, 'Why does the candidate want this job, and does it fit a salaried calling role?', 'Gives a real reason, wants to learn and stay, understands it is phone work all day.', 'Only wants any job for now, or expects commission or a desk-free role.'),
      q(`${p}1_reliability`, 'How reliable does the candidate sound: past jobs, notice given, turning up on time?', 'Stayed in earlier jobs, gave proper notice, arrived on time for this call.', 'Left jobs suddenly, vague about dates, late or unreachable for this call.'),
    ],
  };
}

function callVoice(p: 'cs' | 'cb'): KitRound {
  return {
    roundNo: 2,
    kind: 'voice',
    title: 'Voice round',
    interviewerRoles: ['hr', 'team_lead'],
    questions: [
      q(`${p}2_listening`, 'Does the candidate listen to the whole question before answering?', 'Waits, answers what was asked, picks up details mentioned earlier.', 'Interrupts, answers a different question, needs everything repeated.'),
      q(`${p}2_tone`, 'Is the tone polite, warm and steady, also when pushed?', 'Friendly and respectful even when challenged. Sounds like someone you would trust.', 'Flat, rude or defensive. Gets irritated when questioned.'),
      q(`${p}2_pace`, 'Is the speaking pace easy to follow?', 'Steady pace, pauses at the right places, adjusts when asked to slow down.', 'Too fast or too slow to follow, no pauses.'),
      q(`${p}2_local_language`, 'How natural is the candidate in the local language on the call?', 'Speaks everyday Kannada or Hindi as people really speak it, with no hunting for words.', 'Stiff or mixed up. A local caller would struggle to understand.'),
    ],
  };
}

function callManager(p: 'cs' | 'cb'): KitRound {
  return {
    roundNo: 4,
    kind: 'manager',
    title: 'Manager round',
    interviewerRoles: ['manager', 'ceo'],
    questions: [
      q(`${p}4_targets_attitude`, 'How does the candidate feel about monthly targets and being measured?', 'Welcomes targets, asks how they are counted, talks about doing the daily work well.', 'Dislikes being measured or expects to be paid without results.'),
      q(`${p}4_honesty`, 'How honest is the candidate when asked about mistakes and gaps?', 'Owns a real mistake without being pushed and says what was learned.', 'Blames others, hides gaps, or contradicts earlier answers.'),
      q(`${p}4_learning`, 'How quickly and willingly does the candidate learn?', 'Asks questions, takes feedback calmly, gives an example of learning something fast.', 'Resists feedback, says they already know everything.'),
      q(`${p}4_overall`, 'Overall: would you want this person on the team?', 'Yes without doubt. Would trust them with calls from day one after training.', 'No. Would not put them on live calls.'),
    ],
  };
}

const SUPPLY_MOCK: KitRound = {
  roundNo: 3,
  kind: 'mock_call',
  title: 'Mock call: job seeker registration',
  interviewerRoles: ['team_lead'],
  questions: [
    q('cs3_opening', 'The Team Lead plays a job seeker. How well does the candidate open the call?', 'Greets, says who and why, checks it is a good time, sounds confident and calm.', 'Jumps straight in or forgets to say who is calling and why.'),
    q('cs3_explain_fee_guarantee', 'Does the candidate explain the registration fee and the money-back promise correctly, in plain words?', 'Accurate, simple and complete. Checks the job seeker understood.', 'Wrong, muddled or leaves out the conditions.'),
    q('cs3_consent', 'Does the candidate ask for the job seeker\'s consent clearly, before going on?', 'Asks plainly, waits for a clear yes, never pushes or hurries.', 'Skips consent, assumes it, or pressures the job seeker.'),
    q('cs3_objection', 'The job seeker asks "why should I pay?". How does the candidate respond?', 'Calm and honest. Gives the real reason and the protection offered, then lets the person decide.', 'Argues, gets defensive, dodges the question or begs.'),
    q('cs3_no_false_promise', 'Does the candidate avoid promising a job, a salary or a date that Laboura cannot guarantee?', 'Only says what the rules allow, and says "I cannot promise that" when needed.', 'Promises a job, a salary or a timeline.'),
  ],
};

const BUSINESS_MOCK: KitRound = {
  roundNo: 3,
  kind: 'mock_call',
  title: 'Mock call: shop owner',
  interviewerRoles: ['team_lead'],
  questions: [
    q('cb3_discovery', 'The Team Lead plays a shop owner. Does the candidate find out the role, the salary and the shift?', 'Asks all three in a natural order and repeats them back correctly.', 'Misses one or more, or guesses instead of asking.'),
    q('cb3_explain_first_hire_and_fee', 'Does the candidate explain the first hire and the fee correctly, in plain words?', 'Accurate and simple. The owner knows what is paid, when and for what.', 'Wrong, muddled or hides part of the cost.'),
    q('cb3_guarantee_replacements', 'Does the candidate explain the guarantee and the free replacements correctly?', 'States what is covered and for how long, and what is not covered.', 'Over-promises or cannot explain it.'),
    q('cb3_match_pitch', 'Does the candidate pitch how Laboura finds and checks the right people for the shop?', 'Ties the pitch to what this owner said they need. Honest about what happens next.', 'Generic speech that ignores the owner\'s needs.'),
    q('cb3_no_bypass_clause', 'Does the candidate explain the no-bypass clause fairly?', 'Explains it calmly as part of the agreement and answers follow-up questions.', 'Skips it, hides it or threatens the owner with it.'),
  ],
};

const FIELD_KIT: InterviewKit = {
  key: 'field_agent',
  role: 'field_agent',
  track: null,
  title: 'Field agent',
  rounds: [
    {
      roundNo: 1,
      kind: 'screen',
      title: 'Phone screen',
      interviewerRoles: ['hr'],
      questions: [
        q('fa1_two_wheeler_licence', 'Does the candidate ride a two-wheeler and hold a valid licence?', 'Rides daily, has a valid licence and can show it at joining.', 'No licence or no way to ride.'),
        q('fa1_area_knowledge', 'How well does the candidate know the areas where the shops are?', 'Names the main roads and markets without help and knows the shortcuts.', 'Does not know the area and has never used a map to find places.'),
        q('fa1_languages', 'Can the candidate talk to shop owners in Kannada, Hindi and English?', 'Comfortable in all three and matches the owner.', 'Cannot manage two of the three.'),
        q('fa1_shift_fit', 'Can the candidate work a full day outside, on the current working days set by the company, in the sun and rain?', 'Says yes without hesitation after hearing the current days and has no clash with study or a second job.', 'Cannot commit to a full outdoor day or the working days.'),
        q('fa1_reliability', 'How reliable does the candidate sound: past jobs, notice given, turning up on time?', 'Stayed in earlier jobs, gave proper notice, arrived on time.', 'Left jobs suddenly, vague about dates, late for this interview.'),
      ],
    },
    {
      roundNo: 2,
      kind: 'field_roleplay',
      title: 'Area and map test',
      interviewerRoles: ['hr', 'team_lead'],
      questions: [
        q('fa2_route_planning', 'Given a list of shops in an area, can the candidate plan a sensible route for the day?', 'Groups nearby shops, avoids backtracking, leaves time for travel and waiting.', 'Random order, long detours, no time for travel.'),
        q('fa2_map_use', 'Can the candidate find a shop on a phone map and reach it?', 'Searches, drops a pin, reads the route and checks the place on arrival.', 'Cannot use the map without help.'),
        q('fa2_safety', 'How does the candidate think about their own safety on the road and in unknown places?', 'Helmet, no phone while riding, tells the Team Lead where they are, avoids unsafe places after dark.', 'Careless about the road or does not see why it matters.'),
        q('fa2_time_keeping', 'How does the candidate keep to time across a day of visits?', 'Sets a start and an end, watches the clock, tells the shop if running late.', 'No sense of time. Treats the schedule as a suggestion.'),
      ],
    },
    {
      roundNo: 3,
      kind: 'field_roleplay',
      title: 'Role-play: shop pitch',
      interviewerRoles: ['team_lead'],
      questions: [
        q('fa3_opening', 'The Team Lead plays a shop owner. How well does the candidate open the visit?', 'Greets, says who and why, asks for a minute, looks presentable and confident.', 'Walks in without saying who they are or why they are there.'),
        q('fa3_explain_agreement', 'Does the candidate explain the agreement and what Laboura does, correctly and in plain words?', 'Accurate, simple, and lets the owner read before signing.', 'Wrong, muddled, or rushes the owner to sign.'),
        q('fa3_objection', 'The owner says "I do not need this". How does the candidate respond?', 'Stays calm, asks what the owner does need now, answers honestly or leaves politely.', 'Argues, pushes or gives up at once.'),
        q('fa3_photo_proof_discipline', 'Does the candidate follow the photo and proof steps of a visit without being reminded?', 'Takes the board photo and proof at the shop, in the app, at the right time.', 'Wants to take photos later, from elsewhere, or skip them.'),
        q('fa3_no_cash', 'Does the candidate refuse to take any cash or personal payment from the owner?', 'Refuses clearly and explains that all payments go through the official payment steps.', 'Takes cash, offers to hold it, or does not see the problem.'),
      ],
    },
    {
      roundNo: 4,
      kind: 'manager',
      title: 'Manager round',
      interviewerRoles: ['manager', 'ceo'],
      questions: [
        q('fa4_honesty', 'How honest is the candidate when asked about mistakes and gaps?', 'Owns a real mistake without being pushed and says what was learned.', 'Blames others, hides gaps, or contradicts earlier answers.'),
        q('fa4_learning', 'How quickly and willingly does the candidate learn?', 'Asks questions, takes feedback calmly, gives an example of learning something fast.', 'Resists feedback, says they already know everything.'),
        q('fa4_overall', 'Overall: would you send this person to visit shops alone?', 'Yes without doubt after the training week.', 'No. Would not let them represent Laboura.'),
      ],
    },
  ],
};

export const KITS: Readonly<Record<string, InterviewKit>> = {
  call_agent_supply: {
    key: 'call_agent_supply',
    role: 'call_agent',
    track: 'job_seeker',
    title: 'Job seeker calls (Supply Hunter)',
    rounds: [callScreen('cs'), callVoice('cs'), SUPPLY_MOCK, callManager('cs')],
  },
  call_agent_matchmaker: {
    key: 'call_agent_matchmaker',
    role: 'call_agent',
    track: 'business',
    title: 'Business calls (Inbound B2B + Matchmaker)',
    rounds: [callScreen('cb'), callVoice('cb'), BUSINESS_MOCK, callManager('cb')],
  },
  field_agent: FIELD_KIT,
};

/** The kit for a role (and, for call agents, the track). A call agent with no track has no kit: the generic rounds apply. */
export function kitFor(role: string, track: string | null | undefined): InterviewKit | null {
  if (role === 'field_agent') return KITS.field_agent;
  if (role === 'call_agent') {
    if (track === 'job_seeker') return KITS.call_agent_supply;
    if (track === 'business') return KITS.call_agent_matchmaker;
  }
  return null;
}

export function kitByKey(key: string | null | undefined): InterviewKit | null {
  return key && Object.prototype.hasOwnProperty.call(KITS, key) ? KITS[key] : null;
}

export function kitRound(kit: InterviewKit, roundNo: number): KitRound | null {
  return kit.rounds.find((r) => r.roundNo === roundNo) ?? null;
}

/** A round's average as a whole percentage of the best possible total (all questions at the top score). */
export function roundPercent(round: KitRound, scores: Record<string, number>): number {
  const total = round.questions.reduce((sum, qn) => sum + (scores[qn.key] ?? 0), 0);
  return Math.round((total / (round.questions.length * KIT_MAX_SCORE)) * 100);
}
