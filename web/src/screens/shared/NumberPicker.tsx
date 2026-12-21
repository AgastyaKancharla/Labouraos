import { useState, type ReactNode } from 'react';
import { SelectField } from '../../components/fields';
import { useExtraNumbers, relationLabel, type ExtraNumber, type ExtraNumberSubject } from './ExtraNumbers';
import { pickNumber, type NumberPurpose, type PickableNumber } from './pickNumber';

/**
 * "Which number?" (owner, 21 Dec 2026: "ask which number when a business has several"). Shown only when the record has
 * more than one number to use for this purpose; the number marked for it is already selected. The browser may not hold
 * the main phone (it is cut for some roles), so the main number is a stand-in here: choosing it sends nothing, and the
 * server then uses today's usual number (the WhatsApp number, else the main phone) or the extra number marked for it.
 */
const MAIN_STAND_IN = 'main';

export interface NumberChoice {
  /** The saved extra number to use, or null for the record's usual number. */
  extraNumberId: string | null;
  /** More than one number to use: the picker is on screen. */
  asking: boolean;
  /** The "Send to" select, or null when there is nothing to ask. */
  picker: ReactNode;
}

export function useNumberChoice(subjectType: ExtraNumberSubject, subjectId: string, purpose: NumberPurpose, enabled = true): NumberChoice {
  const q = useExtraNumbers(subjectType, subjectId, enabled);
  const [chosen, setChosen] = useState<string | null>(null);
  const extras = q.data?.numbers ?? [];
  const { auto, choices } = pickNumber({ mainPhone: MAIN_STAND_IN, whatsappPhone: null, extras: extras.map(toExtra) }, purpose);
  const asking = choices.length > 1;
  const value = chosen !== null && choices.some((c) => (c.id ?? MAIN_STAND_IN) === chosen) ? chosen : auto.id ?? MAIN_STAND_IN;
  const extraNumberId = value === MAIN_STAND_IN ? null : value;
  const picker = asking ? (
    <NumberPicker choices={choices} extras={extras} value={value} onChange={setChosen} purpose={purpose} />
  ) : null;
  return { extraNumberId, asking, picker };
}

function toExtra(n: ExtraNumber) {
  return { id: n.id, name: n.name, phone: n.phone, useFor: n.useFor ?? null };
}

export function NumberPicker({
  choices,
  extras,
  value,
  onChange,
  purpose,
}: {
  choices: PickableNumber[];
  extras: ExtraNumber[];
  value: string;
  onChange: (id: string) => void;
  purpose: NumberPurpose;
}) {
  return (
    <div data-testid="number-picker">
      <SelectField
        label={purpose === 'call' ? 'Call which number' : 'Send to which number'}
        value={value}
        onChange={onChange}
        options={choices.map((c) => {
          const extra = extras.find((e) => e.id === c.id);
          return {
            value: c.id ?? MAIN_STAND_IN,
            label: extra ? `${extra.name} · ${relationLabel(extra.relation)} · ${extra.phone}` : 'Usual number',
          };
        })}
      />
    </div>
  );
}
