/**
 * One name per trade, and which other work is related (owner, 22 Dec 2026: a "Caretaker / nanny" job seeker and a
 * "Patient care attendant" vacancy never met). Rule-based lists only: no AI, no score.
 *
 * SAME WORK: another name for a listed trade counts as that trade everywhere, the matching engine included.
 * RELATED: close work that is shown to STAFF in the Matches tab with a question to ask. Never automatic, never used by
 * the engine, never chained (A-B and B-C do not make A-C unless it is written here).
 *
 * Pure: no database, no framework (`loadTradeResolver` only reads through what it is given).
 */

const norm = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-IN');


/** Other name (lower case) -> listed trades it means, first listed one wins. */
const SAME_WORK: ReadonlyMap<string, readonly string[]> = new Map(
  (
    [
      [['Security'], ['Security guard']],
      [['Account', 'Accounts'], ['Accountant']],
      [['Washerman'], ['Laundry / ironing']],
      [['Saloan', 'Saloon', 'Salon'], ['Hair stylist / barber']],
      [['Salesman'], ['Retail staff']],
      [['Non voice', 'Non Vioce', 'International non voice process'], ['Customer support']],
      [['Office assistant like helper', 'Office boy waiter', 'Office helper'], ['Office boy / peon']],
      [['Forum mall ticket counter'], ['Cashier / billing']],
      [['Manufacturing'], ['Machine operator']],
      [['Nurshing home helper', 'Nursing home helper'], ['Ward boy / aaya (GDA)']],
      [['HR', 'Associate manager HR and admin', 'Assoiciate manager HR and admin', 'HR manager'], ['HR executive']],
      [['IT Field', 'IT job', 'Backend', 'Training developer'], ['Software engineer']],
      [['Support engineer', 'Tecnical support engineer', 'Technical support engineer', 'Application support', 'System adim', 'System admin'], ['IT support engineer']],
      [['Automation testing', 'Softtware testing', 'Software testing'], ['Software tester']],
      [['Busiess analyst', 'Business analyst'], ['Data analyst']],
      // Other spellings staff typed before these trades were on the list (26 Dec 2026).
      [['Civil Engineerrig', 'Civil engineering'], ['Civil / site engineer']],
      [['Site Supervisor / In-charge', 'Site supervisor / incharge'], ['Site supervisor']],
      [['Sefty officer'], ['Safety officer']],
      [['Field electrical engineering'], ['Electrical engineer']],
      [['Incoming quality controller', 'ITA quality officer'], ['Quality checker']],
      [['Digital marketing', 'Marketing'], ['Digital marketing executive']],
      [['Lecturer or teacher'], ['School teacher']],
      [['Lady security'], ['Security guard']],
      [['Warden'], ['Hostel warden']],
      [['Valuet', 'Valet'], ['Valet parking driver']],
      [['Promotor'], ['Promoter']],
      [['Salesmanger', 'Manager business development'], ['Sales manager']],
      [['Customer care support', 'Crm roles', 'It field non voice'], ['Customer support']],
      [['Guest reealationship', 'Hospital(patient coordinator)'], ['Receptionist / front office']],
      // 30 Dec 2026: drivers saved under a typed name were missing from every Driver job.
      [['Driving', 'Office car driver', 'Driver, restaurant kitchen supervisor'], ['Driver']],
      // 30 Dec 2026: the same check for every other kind of work. Only names that plainly mean the listed trade.
      [['Account auditor officer', 'Tally accountant, computer operator', 'Accounts Executive, Finance Associate, Process Executive, Ba', 'Accountant, Accounts Assistant, Finance Executive, Back Offi'], ['Accountant']],
      [['Back office executive, operation executive, accountant, data', 'Data enttry', 'Data entry; payroll assistant; factory petty cash; factory m', 'Office work (documents verification, backend team)'], ['Back office / data entry']],
      [['Python full stack developer', 'Frontend React.JS Developer', 'Developer assistant', 'IT - developer, support', 'IT - development', 'IT jobs', 'IT fresher roles', 'IT job (software or support)'], ['Software engineer']],
      [['IT job, software testing', 'Software testing or support'], ['Software tester']],
      [['System engineer'], ['IT support engineer']],
      [['Data analytics'], ['Data analyst']],
      [['Graphics design', 'Graphic design manager'], ['Graphic designer']],
      [['H FR Recuriter', 'Talent acquisition specialist', 'HR finance', 'Human resources, accounts and finance, administration'], ['HR executive']],
      [['Teaching (Lecturer)'], ['College lecturer']],
      [['School teaching (B.Sc, B.Ed)'], ['School teacher']],
      [['Picking packing', 'Packing'], ['Warehouse packer']],
      [['Factory helper'], ['Helper / loader']],
      [['Production supervisor, water company'], ['Factory / shift supervisor']],
      [['site supervisor, labour management, vehicle management, coor'], ['Site supervisor']],
      [['Electrical technician', 'Electrical maintenance (ITI)'], ['Electrician']],
      [['Sales or shop'], ['Retail staff']],
      [['Office and telecalling work'], ['Telecaller']],
    ] as Array<[string[], string[]]>
  ).flatMap(([aliases, targets]) => aliases.map((alias) => [norm(alias), targets] as const)),
);

export interface TradeRow {
  name: string;
  alsoCalled?: string[] | null;
  category?: string | null;
}

export interface TradeResolver {
  /** The listed name for this trade name, or the name as typed when nothing on the list means it. */
  resolve(name: string): string;
  /** `resolve` in comparison form (lower case, single spaces). */
  key(name: string): string;
  /** Every name (lower case) that means the same trade as this one, itself included: for database filters. */
  namesFor(name: string): string[];
}

/** `trades` = the ACTIVE trade list. With an empty list every name stays as typed. */
export function makeTradeResolver(trades: readonly TradeRow[]): TradeResolver {
  const listed = new Map(trades.map((t) => [norm(t.name), t]));
  const others = new Map<string, Set<string>>();
  for (const t of trades) {
    for (const other of t.alsoCalled ?? []) {
      const key = norm(other);
      others.set(key, (others.get(key) ?? new Set<string>()).add(t.name));
    }
  }
  // The same few names are asked for thousands of times in one list (load test, 28 Dec 2026): each is worked out once.
  const resolved = new Map<string, string>();
  const resolve = (name: string): string => {
    let found = resolved.get(name);
    if (found === undefined) resolved.set(name, (found = resolveOnce(name)));
    return found;
  };
  const keys = new Map<string, string>();
  const key = (name: string): string => {
    let found = keys.get(name);
    if (found === undefined) keys.set(name, (found = norm(resolve(name))));
    return found;
  };
  const resolveOnce = (name: string): string => {
    const key = norm(name);
    for (const target of SAME_WORK.get(key) ?? []) {
      const row = listed.get(norm(target));
      if (row) return row.name;
    }
    const own = listed.get(key);
    // A catalogue trade stays itself; a trade added by typing (no category, no other names) may be another name.
    if (own && (own.category || (own.alsoCalled?.length ?? 0) > 0)) return own.name;
    const meant = others.get(key);
    if (meant && meant.size === 1) return [...meant][0];
    return own?.name ?? name;
  };
  const namesFor = (name: string) => {
    const wanted = key(name);
    const candidates = [norm(name), wanted, ...listed.keys(), ...others.keys(), ...SAME_WORK.keys()];
    return [...new Set(candidates.filter((c) => c === norm(name) || key(c) === wanted))];
  };
  return { resolve, key, namesFor };
}

export async function loadTradeResolver(db: {
  trade: { findMany(args: { where: { active: boolean }; select: { name: true; alsoCalled: true; category: true } }): PromiseLike<TradeRow[]> };
}): Promise<TradeResolver> {
  return makeTradeResolver(await db.trade.findMany({ where: { active: true }, select: { name: true, alsoCalled: true, category: true } }));
}

// ----- related work -----

/** Experience the question is about: at least `years`, recorded on the seeker's own trade or on one of `inTrades`. */
export interface ExperienceNeed {
  years: number;
  inTrades?: readonly string[];
}

export interface RelatedRule {
  /** The one plain question staff ask before suggesting this person. */
  ask: string;
  need?: ExperienceNeed;
}

const NANNY = 'Caretaker / nanny';
const PATIENT_CARE = 'Patient care attendant';
const WARD = 'Ward boy / aaya (GDA)';
const ANM = 'Nursing assistant / ANM';
const CARE = [NANNY, PATIENT_CARE, WARD, ANM];

const RULES = new Map<string, RelatedRule>();
const pairKey = (from: string, to: string) => `${norm(from)}>${norm(to)}`;
type Ask = string | ((to: string) => string);

/** One direction: a person who does `from`, a job asking for `to`. The first rule written for a pair stays. */
function oneWay(from: string, to: string, ask: string, need?: ExperienceNeed) {
  if (!RULES.has(pairKey(from, to))) RULES.set(pairKey(from, to), need ? { ask, need } : { ask });
}
/** Every trade in the group is related to every other one in it, both ways. */
function group(trades: string[], ask: Ask, need?: ExperienceNeed) {
  for (const from of trades) {
    for (const to of trades) if (from !== to) oneWay(from, to, typeof ask === 'string' ? ask : ask(to), need);
  }
}
const workQuestion: Ask = (to) => `Will you do ${to} work?`;
const careQuestion = (to: string) =>
  to === NANNY ? 'Do you have experience looking after children or elders?' : 'Do you have experience caring for patients or elders?';
const careNeed: ExperienceNeed = { years: 1, inTrades: CARE };

group(CARE, careQuestion, careNeed);
oneWay('Nurse', PATIENT_CARE, 'Will you do patient care attendant work?');
oneWay('House maid', NANNY, careQuestion(NANNY), careNeed);
oneWay('House maid', PATIENT_CARE, careQuestion(PATIENT_CARE), careNeed);
oneWay('Housekeeping', WARD, 'Have you worked in a hospital before?', { years: 1, inTrades: CARE });

group(['Kitchen helper', 'Waiter', 'Food packing staff', 'Barista'], workQuestion);
group(['Cook', 'Home cook'], workQuestion);
oneWay('Cook', 'Head chef', 'Have you run a kitchen? Do you have 5 years or more as a cook?', { years: 5 });
oneWay('Kitchen helper', 'Cook', 'Have you cooked before?', { years: 1, inTrades: ['Cook', 'Home cook'] });
oneWay('Waiter', 'Restaurant captain', 'Have you led waiters before?', { years: 1 });

group(['Housekeeping', 'House maid', 'Office boy / peon', 'Laundry / ironing', 'Car washer'], workQuestion);
oneWay('Housekeeping', 'Housekeeping supervisor', 'Have you supervised cleaning staff before?', { years: 1 });

group(['Retail staff', 'Cashier / billing', 'Store helper'], workQuestion);
group(['Store helper', 'Helper / loader', 'Warehouse packer', 'Store keeper'], workQuestion);
oneWay('Kitchen helper', 'Helper / loader', 'Will you do loading and lifting work?');
oneWay('Retail staff', 'Store manager', 'Have you managed a shop before?', { years: 1 });

group(['Driver', 'Goods auto / tempo driver', 'Ambulance driver'], 'Do you have a driving licence for this vehicle?');
oneWay('Driver', 'Heavy vehicle driver', 'Do you have a heavy vehicle (HMV) licence?');
oneWay('Heavy vehicle driver', 'Driver', 'Will you drive a car?');
oneWay('Delivery rider', 'Driver', 'Do you have a car driving licence?');

group(['Customer support', 'Telecaller', 'Back office / data entry', 'Receptionist / front office'], workQuestion);
oneWay('Cashier / billing', 'Accountant', 'Have you done accounts or Tally before?', { years: 1, inTrades: ['Accountant'] });
oneWay('Accountant', 'Cashier / billing', 'Will you do cashier work?');
oneWay('Accountant', 'Hospital billing / insurance (TPA)', 'Will you do hospital billing work?');
oneWay('Hospital billing / insurance (TPA)', 'Accountant', 'Have you done accounts or Tally before?', { years: 1, inTrades: ['Accountant'] });
group(['Hospital billing / insurance (TPA)', 'Cashier / billing'], workQuestion);

group(['Electrician', 'AC technician', 'Facility maintenance technician', 'RO / appliance technician', 'CCTV / broadband technician'], workQuestion);
group(['Plumber', 'Facility maintenance technician'], workQuestion);

group(['Mason', 'Tile layer', 'Construction helper', 'Helper / loader'], workQuestion);
group(['Painter', 'False ceiling / POP worker'], workQuestion);
group(['Carpenter', 'Aluminium / glass fitter'], workQuestion);
group(['Machine operator', 'Welder'], workQuestion);

group(['Beautician', 'Hair stylist / barber', 'Spa therapist'], workQuestion);
group(['Security guard', 'Hostel warden', 'Bouncer'], workQuestion);
oneWay('Security guard', 'Security supervisor', 'Have you led guards before?', { years: 2 });

group(['Video editor', 'Graphic designer', 'Social media / content creator'], workQuestion);
group(['Social media / content creator', 'Content writer', 'Digital marketing executive'], workQuestion);
group(['Preschool / daycare teacher', 'School teacher', 'Tutor / home tuition'], workQuestion);
group(['Site supervisor', 'Civil / site engineer'], workQuestion);
oneWay('Mason', 'Site supervisor', 'Have you run a site before?', { years: 3 });
oneWay('Machine operator', 'Factory / shift supervisor', 'Have you run a shift before?', { years: 2 });
group(['Quality checker', 'Machine operator'], workQuestion);
group(['Field collection executive', 'Field sales executive'], workQuestion);
group(['Valet parking driver', 'Driver'], workQuestion);
group(['Promoter', 'Retail staff'], workQuestion);

group(['Lab technician', 'Phlebotomist (blood collection)'], workQuestion);
oneWay('Pharmacist', 'Pharmacy helper', 'Will you work as a pharmacy helper?');
oneWay(ANM, 'Nurse', 'Do you have GNM or BSc nursing?');

// ----- vague names staff typed (30 Dec 2026): shown to staff with a question, never counted as the same work -----

/** Names (lower case) in the rules that staff typed and the trade list does not have: the job names here, plus every
 *  `from` name given to `typed`. The spec holds every other name in the rules to the trade list. */
export const TYPED_NAMES = new Set(['tassel workers', 'helper for electrical work', 'program manager', 'assistant managaer', 'traineer']);

/** Every one of these typed names is worth asking about every one of these jobs. */
function typed(names: string[], jobs: string[], ask: Ask = workQuestion) {
  for (const from of names) {
    TYPED_NAMES.add(norm(from));
    for (const to of jobs) oneWay(from, to, typeof ask === 'string' ? ask : ask(to));
  }
}
const BACK_OFFICE = 'Back office / data entry';
const FRONT_OFFICE = 'Receptionist / front office';
typed(
  ['Office work', 'MNC office job', 'Office work - admin and front office', 'Office and field work', 'Office work, night shift, supervisor', 'Office work, packing, mobile work from home', 'Office job (PG gas and oil training)', 'Computer work', 'Computer work in a company office, plus extra work', 'Non IT', 'Non teachnical', 'School adim', 'Associate executive', 'non-IT email process, account assistant'],
  [BACK_OFFICE, FRONT_OFFICE, 'Customer support', 'Telecaller'],
);
typed(['Work from home', 'Work from home, any field (was team leader in logistics)'], [BACK_OFFICE, 'Customer support', 'Telecaller'], 'This job is at a workplace. Will you come there every day?');
typed(['Office work, packing, mobile work from home', 'Care taker / factory helper; packing, checking, liquid and t'], ['Warehouse packer', 'Helper / loader', 'Food packing staff']);
typed(['Concentrix banking operations'], ['Customer support', BACK_OFFICE, 'Telecaller']);
typed(['Finance', 'Finance, financial markets', 'Financial analyst', 'non-IT email process, account assistant'], ['Accountant'], 'Have you done accounts or Tally before?');
typed(['part time, finance sales', 'Field work with NBFC companies', 'Bajaj credit work (Bajaj and KreditBee)'], ['Field collection executive', 'Field sales executive', 'Bank / insurance sales officer']);
typed(['Sales in marking', 'IT infrastructure sales', 'Inside sales representative', 'Field manager'], ['Field sales executive', 'Retail staff', 'Telecaller']);
typed(['Healthcare claims', 'Specialist claim examiner'], ['Hospital billing / insurance (TPA)', BACK_OFFICE]);
typed(['Pharmacy', 'Apollo pharmacy'], ['Pharmacy helper', 'Pharmacist'], (to) => (to === 'Pharmacist' ? 'Do you have D.Pharm or B.Pharm?' : 'Will you work as a pharmacy helper?'));
typed(['Logistics', 'Warehouse and supply chain manager'], ['Warehouse packer', 'Store keeper', 'Store helper']);
typed(['Store', 'Store supervisor'], ['Store helper', 'Store keeper', 'Retail staff', 'Cashier / billing']);
typed(['CCTV supervisor, Warehouse supervisor, Data entry'], ['CCTV / broadband technician', 'Store keeper', BACK_OFFICE]);
typed(['Garments'], ['Tailor', 'Retail staff']);
typed(['Tailor', 'Garments'], ['Tassel workers']);
typed(['Hotel'], ['Waiter', 'Kitchen helper', 'Housekeeping', 'Cook']);
typed(['Bar'], ['Bartender', 'Waiter']);
typed(['Take care of house'], ['House maid', 'Housekeeping', NANNY]);
typed(['Supervisor', 'Maintenance supervisor'], ['Housekeeping supervisor', 'Factory / shift supervisor', 'Site supervisor']);
typed(['Permanent company job, ITI based', 'Manufacturing, production or technical roles; office work', 'Boiler attendant (1st class)', 'Technical office role in automation / PLC; also industrial a'], ['Machine operator', 'Facility maintenance technician']);
typed(['Embedded / VLSI engineer', 'Embedded system', 'engineering internship (AI and machine learning)'], ['Software engineer']);
typed(['Electronics engineering (core electronics or testing)'], ['Electrical engineer']);
typed(['Journalism related work, content writing, anchoring, voice o'], ['Content writer', 'Social media / content creator']);
typed(['Electrician', 'Helper / loader', 'Electrical engineer'], ['Helper for electrical work']);
typed(['Project co-ordinater', 'Project manager, product manager, coordinator', 'Operations manager / education manager in overseas education'], ['Program manager']);
typed(['Store manager', 'Gold buying company manager or assistant manager; also photo'], ['Assistant managaer']);
typed(['Gym trainer', 'Sports coach', 'Yoga trainer', 'Dance / music teacher', 'Preschool / daycare teacher'], ['Traineer']);

/** Is a person who does `from` worth asking about a `to` job? Both are resolved (listed) names. Never chained. */
export function relatedRule(from: string, to: string): RelatedRule | null {
  return RULES.get(pairKey(from, to)) ?? null;
}

/** The trades (lower case) whose people may be asked about a `to` job. */
export function relatedSources(to: string): string[] {
  const suffix = `>${norm(to)}`;
  return [...RULES.keys()].filter((k) => k.endsWith(suffix)).map((k) => k.slice(0, -suffix.length));
}

/** The jobs (lower case) a person who does `from` may be asked about. */
export function relatedTargets(from: string): string[] {
  const prefix = `${norm(from)}>`;
  return [...RULES.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
}

export interface SeekerTradeRow {
  trade: string;
  yearsExperience?: number | null;
}

export type TradeTier =
  | { tier: 'same' }
  | { tier: 'related'; ask: string; needsExperience: boolean; from: string };

/**
 * How this person's trades fit a job's trade: the same work, related (with the question to ask, and whether the
 * experience the question is about is not recorded), or not at all.
 */
export function tradeTier(trades: readonly SeekerTradeRow[], jobTrade: string, resolver: TradeResolver): TradeTier | null {
  const wanted = resolver.key(jobTrade);
  if (trades.some((t) => resolver.key(t.trade) === wanted)) return { tier: 'same' };
  const to = resolver.resolve(jobTrade);
  let found: Extract<TradeTier, { tier: 'related' }> | null = null;
  for (const own of trades) {
    const from = resolver.resolve(own.trade);
    const rule = relatedRule(from, to);
    if (!rule) continue;
    const counted = rule.need?.inTrades?.map(norm);
    const recorded = trades
      .filter((t) => (counted ? counted.includes(resolver.key(t.trade)) : resolver.key(t.trade) === norm(from)))
      .reduce((most, t) => Math.max(most, t.yearsExperience ?? 0), 0);
    const match = { tier: 'related' as const, ask: rule.ask, needsExperience: !!rule.need && recorded < rule.need.years, from };
    if (!match.needsExperience) return match;
    found ??= match;
  }
  return found;
}
