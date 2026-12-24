/**
 * Which number to use for a call or a WhatsApp message (owner, 21 Dec 2026: "the right one is picked automatically").
 * The SAME rules as src/modules/extra-number/extra-number.rules.ts `pickNumber` (keep the two in step; both have the same tests).
 *
 * WhatsApp: an extra marked whatsapp/both, else the record's WhatsApp number, else the main number.
 * Call: an extra marked calls/both, else the main number.
 * `choices` lists every different number that could be used; the picker shows only when it has 2 or more.
 */
export type NumberPurpose = 'call' | 'whatsapp';
export type UseFor = 'calls' | 'whatsapp' | 'both';

export interface PickableNumber {
  /** null for the record's own numbers (main, WhatsApp). */
  id: string | null;
  kind: 'main' | 'whatsapp' | 'extra';
  label: string;
  phone: string;
  useFor?: string | null;
}

export interface PickInput {
  mainPhone: string;
  whatsappPhone?: string | null;
  extras: Array<{ id: string; name: string; phone: string; useFor?: string | null }>;
}

export interface PickResult {
  auto: PickableNumber;
  choices: PickableNumber[];
}

export function pickNumber(record: PickInput, purpose: NumberPurpose): PickResult {
  const main: PickableNumber = { id: null, kind: 'main', label: 'Main number', phone: record.mainPhone };
  const wa: PickableNumber | null = record.whatsappPhone && record.whatsappPhone !== record.mainPhone
    ? { id: null, kind: 'whatsapp', label: 'WhatsApp number', phone: record.whatsappPhone }
    : null;
  const extras: PickableNumber[] = record.extras.map((e) => ({ id: e.id, kind: 'extra', label: e.name, phone: e.phone, useFor: e.useFor ?? null }));
  const matching = extras.filter((e) => (purpose === 'call' ? e.useFor === 'calls' || e.useFor === 'both' : e.useFor === 'whatsapp' || e.useFor === 'both'));
  const ordered: PickableNumber[] = purpose === 'call' ? [main, ...extras] : [main, ...(wa ? [wa] : []), ...extras];
  const seen = new Set<string>();
  const choices = ordered.filter((n) => (seen.has(n.phone) ? false : (seen.add(n.phone), true)));
  const auto = matching[0] ?? (purpose === 'whatsapp' && wa ? wa : main);
  return { auto, choices };
}
