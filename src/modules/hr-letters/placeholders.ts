/**
 * The placeholder language of an HR letter template (HR wave 3). A template body is plain text with:
 *   {{name}}                 a value the server fills in (from the staff records, or typed by the person issuing the letter);
 *   {{#flag}}...{{/flag}}    text kept only when the flag is on (a yes/no the issuer ticks);
 *   {{^flag}}...{{/flag}}    text kept only when the flag is off.
 * Every name must be in CATALOGUE below. A template that uses a name that is not there cannot be saved, and a
 * letter is never issued while any value it needs is missing: no guessing, no blank left in a legal letter.
 *
 * Money has its own names (pay_*). They exist only in templates marked `needsMoney`, whose letters only the CEO
 * can issue, so HR can neither render nor see an amount (plan: HR never sees money).
 */
export type PlaceholderKind = 'text' | 'date' | 'int' | 'enum' | 'flag' | 'money';

export interface PlaceholderSpec {
  key: string;
  kind: PlaceholderKind;
  /** What it is called to the person issuing the letter. */
  label: string;
  /** "record": filled from the records; "input": typed when issuing; "both": from the records unless typed. */
  source: 'record' | 'input' | 'both';
  /** For `enum`: the value typed and the words it becomes. */
  options?: Record<string, string>;
  /** Where to fix it when the records do not have it. */
  fixHint?: string;
  /** Longest text, for `text`. */
  max?: number;
}

const date = (key: string, label: string, source: PlaceholderSpec['source'] = 'input', fixHint?: string): PlaceholderSpec => ({ key, kind: 'date', label, source, fixHint });
const text = (key: string, label: string, source: PlaceholderSpec['source'], max = 200, fixHint?: string): PlaceholderSpec => ({ key, kind: 'text', label, source, max, fixHint });
const flag = (key: string, label: string): PlaceholderSpec => ({ key, kind: 'flag', label, source: 'input' });
const money = (key: string, label: string): PlaceholderSpec => ({ key, kind: 'money', label, source: 'input' });

const PAY_PARTS = ['basic', 'hra', 'other', 'gross'] as const;
export const PAY_PHASES = ['probation', 'confirmed'] as const;

export const CATALOGUE: readonly PlaceholderSpec[] = [
  // From the records.
  text('ref_no', 'Letter number', 'record'),
  date('issue_date', 'Date of the letter', 'record'),
  text('employee_name', 'Full name', 'record', 120),
  text('employee_first_name', 'First name', 'record', 60),
  text('employee_code', 'Employee code', 'record', 40),
  text('employee_address', 'Address', 'record', 400, 'Fill in the Address in the HR profile'),
  // Yes when the person is a field agent: keeps the field-only lines (travel, petrol, location, licence). From the role, never typed.
  { key: 'field_role', kind: 'flag', label: 'Field agent', source: 'record' },
  text('designation', 'Designation', 'record', 80, 'Fill in Designation in the HR profile'),
  text('issuer_name', 'Signed by', 'record', 80),
  text('issuer_designation', 'Signed by (designation)', 'record', 80),
  text('team_lead_name', 'Team lead', 'record', 80, 'Set the team lead or the reporting line for this person'),
  date('joining_date', 'Joining date', 'record', 'Set the joining date for this person'),
  text('place_of_work', 'Place of work', 'both', 200),
  text('nature_of_work', 'Nature of work', 'both', 200, 'Type the nature of work for this role'),
  date('offer_date', 'Date of the offer letter', 'both', 'Issue the offer letter first, or type its date'),
  { key: 'notice_days', kind: 'int', label: 'Notice period (days)', source: 'both', fixHint: 'Fill in Notice days in the HR profile' },
  // Typed when the letter is issued.
  date('last_working_day', 'Last working day'),
  date('resignation_date', 'Date of the resignation letter'),
  date('offer_valid_until', 'Offer valid until'),
  date('settlement_date', 'Date of the settlement statement'),
  date('payment_due_date', 'Final pay will be paid by'),
  date('probation_start_date', 'Probation began on', 'both', 'Set the joining date for this person'),
  date('review_date', 'Review date'),
  date('findings_shared_date', 'Date the findings were shared'),
  date('plan_start_date', 'Improvement plan from'),
  date('plan_end_date', 'Improvement plan to'),
  date('show_cause_date', 'Show-cause notice dated'),
  date('reply_date', 'Reply dated (or the date it was due)'),
  date('hearing_date', 'Hearing held on'),
  date('effective_date', 'Date employment ends (relieving date)'),
  { key: 'notice_days_not_served', kind: 'int', label: 'Days of notice not served', source: 'input' },
  { key: 'appeal_days', kind: 'int', label: 'Days to appeal', source: 'input' },
  text('review_areas', 'What the review looked at', 'input', 200),
  text('charge', 'The charge, in one sentence', 'input', 300),
  text('appeal_to', 'Appeal to', 'input', 80),
  text('policy_list', 'Policies acknowledged', 'record', 3000),
  {
    key: 'notice_outcome',
    kind: 'enum',
    label: 'How the notice period ended',
    source: 'input',
    options: {
      served: 'serving the notice period',
      shortened: 'the notice period being shortened by agreement',
      pay_in_lieu: 'pay in lieu of notice',
    },
  },
  flag('statement_issued', 'The settlement statement is already issued'),
  flag('shortened_notice', 'Notice shortened by agreement'),
  flag('notice_not_served', 'Notice not served in full'),
  flag('conduct_satisfactory', 'Add the line that conduct was satisfactory'),
  flag('replied', 'The employee replied to the show-cause notice'),
  flag('attended_hearing', 'The employee attended the hearing'),
  flag('pay_in_lieu', 'Relieved today with pay in place of notice'),
  // Pay (needsMoney templates only).
  ...PAY_PHASES.flatMap((phase) => PAY_PARTS.map((part) => money(`pay_${phase}_${part}`, `${phase === 'probation' ? 'Probation' : 'Confirmed'} ${part} pay`))),
  // Field agents' flat monthly petrol allowance: typed with the pay, else the amount the CEO set for the person.
  money('pay_petrol', 'Petrol allowance a month'),
];

const BY_KEY = new Map(CATALOGUE.map((p) => [p.key, p]));
export const specOf = (key: string): PlaceholderSpec | undefined => BY_KEY.get(key);
export const isMoneyPlaceholder = (key: string): boolean => BY_KEY.get(key)?.kind === 'money';

const NAME = /^[a-z][a-z0-9_]*$/;
const TOKEN = /\{\{\s*([#^/]?)\s*([^{}]*?)\s*\}\}/g;

export interface ScannedBody {
  /** Value placeholders used anywhere in the text (including inside blocks). */
  names: string[];
  /** Flags used by blocks. */
  flags: string[];
  /** Names or block shapes that cannot be used (not in the catalogue, unclosed block, a leftover "{{"). */
  problems: string[];
}

/** Reads a body without filling it in: which values and flags it uses, and what in it is not allowed. */
export function scanBody(body: string): ScannedBody {
  const names = new Set<string>();
  const flags = new Set<string>();
  const problems: string[] = [];
  const open: string[] = [];
  for (const m of body.matchAll(TOKEN)) {
    const [, mark, raw] = m;
    if (!NAME.test(raw)) {
      problems.push(`"${m[0]}" is not a placeholder name`);
      continue;
    }
    const spec = BY_KEY.get(raw);
    if (!spec) {
      problems.push(`Unknown placeholder "${raw}"`);
      continue;
    }
    if (mark === '#' || mark === '^') {
      if (spec.kind !== 'flag') problems.push(`"${raw}" is not a yes/no flag, so it cannot start a block`);
      flags.add(raw);
      open.push(raw);
    } else if (mark === '/') {
      if (open.pop() !== raw) problems.push(`Block "${raw}" is closed in the wrong place`);
    } else if (spec.kind === 'flag') problems.push(`"${raw}" is a yes/no flag: use {{#${raw}}}...{{/${raw}}}`);
    else names.add(raw);
  }
  for (const name of open) problems.push(`Block "${name}" is never closed`);
  const stripped = body.replace(TOKEN, '');
  if (/\{\{|\}\}/.test(stripped)) problems.push('A "{{" or "}}" is left over');
  return { names: [...names], flags: [...flags], problems };
}

/** Keeps or drops each block by its flag (blocks do not nest). */
function applyBlocks(body: string, flagValues: Record<string, boolean>): string {
  return body.replace(/\{\{([#^])\s*([a-z0-9_]+)\s*\}\}([\s\S]*?)\{\{\/\s*\2\s*\}\}/g, (_all, mark: string, name: string, inner: string) => {
    const on = Boolean(flagValues[name]);
    return (mark === '#' ? on : !on) ? inner : '';
  });
}

/** The names a body still needs once its blocks are decided. */
export function namesNeeded(body: string, flagValues: Record<string, boolean>): string[] {
  return scanBody(applyBlocks(body, flagValues)).names;
}

export interface RenderResult {
  text: string;
  missing: string[];
}

/** Fills the body. `values` holds each needed name already turned into words; a name without one is reported, never blanked. */
export function renderBody(body: string, flagValues: Record<string, boolean>, values: Record<string, string | undefined>): RenderResult {
  const kept = applyBlocks(body, flagValues);
  const missing = new Set<string>();
  const filled = kept.replace(TOKEN, (_all, _mark, name: string) => {
    const value = values[name];
    if (value === undefined || value === '') {
      missing.add(name);
      return '';
    }
    return value;
  });
  return { text: filled, missing: [...missing] };
}

/** Any rupee amount written into text: used to keep money out of templates that are not allowed to hold it. */
export const AMOUNT_IN_TEXT = /(?:₹|\bRs\.?|\bINR)\s*\d/i;

const AADHAAR_SHAPE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/;

/** One typed value, checked and turned into the words that go in the letter. Throws a message for the issuer. */
export function parseTypedValue(spec: PlaceholderSpec, raw: unknown): string | boolean {
  if (spec.kind === 'flag') {
    if (typeof raw !== 'boolean') throw new Error(`${spec.label} must be yes or no`);
    return raw;
  }
  if (spec.kind === 'date') {
    if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new Error(`${spec.label} must be a date like 2026-12-31`);
    const d = new Date(`${raw}T00:00:00.000Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw) throw new Error(`${spec.label} is not a real date`);
    return longDate(d);
  }
  if (spec.kind === 'int') {
    if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > 365) throw new Error(`${spec.label} must be a whole number from 0 to 365`);
    return String(raw);
  }
  if (spec.kind === 'enum') {
    if (typeof raw !== 'string' || !spec.options || !Object.prototype.hasOwnProperty.call(spec.options, raw)) {
      throw new Error(`${spec.label} must be one of ${Object.keys(spec.options ?? {}).join(', ')}`);
    }
    return spec.options[raw];
  }
  if (spec.kind === 'text') {
    if (typeof raw !== 'string') throw new Error(`${spec.label} must be text`);
    const value = raw.replace(/\s+/g, ' ').trim();
    if (!value) throw new Error(`${spec.label} is empty`);
    if (value.length > (spec.max ?? 200)) throw new Error(`${spec.label} must be ${spec.max ?? 200} characters or fewer`);
    if (/[{}]/.test(value) || [...value].some((ch) => ch.charCodeAt(0) < 32)) throw new Error(`${spec.label} has characters that are not allowed`);
    if (AADHAAR_SHAPE.test(value)) throw new Error(`${spec.label} looks like an Aadhaar number. Never type an Aadhaar number here`);
    return value;
  }
  throw new Error(`${spec.label} cannot be typed here`);
}

const IST = 'Asia/Kolkata';

/** 10 December 2026 (the day in India for an instant). */
export function longDate(at: Date, zone: string = 'UTC'): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'long', year: 'numeric' }).format(at);
}

/** The letter's own date: today in India. */
export function istLongDate(at: Date): string {
  return longDate(at, IST);
}

/** Whole rupees of an integer paise amount, Indian grouping: 1200000 -> "Rs 12,000". Paise only if there are some. */
export function rupeesText(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  const digits = String(rupees);
  const last3 = digits.slice(-3);
  const head = digits.slice(0, -3);
  const grouped = head ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `Rs ${grouped}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
}
