import { useState } from 'react';
import { t2, t2Join } from '../i18n';
import type { PicName } from '../pictures';
import { Btn, C, Chip, Col, Grid, Row, Tag, Txt } from '../ui';

/**
 * Food, a place to stay, PF and ESI… (owner, 28 Dec 2026): a business says what it gives with a job, a job seeker what he
 * wants, from one list of the server's. It is told to the other side and never hides a job or a person.
 */
const EXTRAS: readonly { value: string; label: string; pic: PicName }[] = [
  { value: 'food', label: 'Food', pic: 'restaurant' },
  { value: 'accommodation', label: 'Place to stay', pic: 'home' },
  { value: 'pf_esi', label: 'PF and ESI', pic: 'shield' },
  { value: 'health_insurance', label: 'Health insurance', pic: 'medical' },
  { value: 'yearly_bonus', label: 'Yearly bonus', pic: 'gift' },
  { value: 'overtime', label: 'Overtime', pic: 'clock' },
  { value: 'paid_leave', label: 'Paid leave', pic: 'calendar' },
  { value: 'salary_advance', label: 'Salary advance', pic: 'rupee' },
  { value: 'transport', label: 'Transport', pic: 'scooter' },
  { value: 'uniform', label: 'Uniform', pic: 'shirt' },
  { value: 'incentives', label: 'Incentives', pic: 'star' },
];
const FIRST = 6;

const known = (value: string) => EXTRAS.find((x) => x.value === value);

/** The name of one, in the person's language; a newer server's own word is shown plainly. */
export function extraWords(value: string): string {
  const words = value.replace(/_/g, ' ').trim();
  return t2(known(value)?.label ?? words.charAt(0).toUpperCase() + words.slice(1));
}

interface ExtrasPickerProps {
  label: string;
  /** What this server takes. Empty: nothing is asked. */
  offered: readonly string[];
  values: readonly string[];
  onChange: (values: string[]) => void;
  testID: string;
}

/** Six pictures, and the rest behind "More". Optional: nothing here ever stops anyone. */
export function ExtrasPicker({ label, offered, values, onChange, testID }: ExtrasPickerProps) {
  const [all, setAll] = useState(false);
  const list = EXTRAS.filter((x) => offered.includes(x.value));
  if (list.length === 0) return null;
  const shown = all ? list : list.filter((x, i) => i < FIRST || values.includes(x.value));
  const flip = (value: string) => onChange(values.includes(value) ? values.filter((v) => v !== value) : [...values, value]);
  return (
    <Col gap={8}>
      <Txt v="lbl">{label}</Txt>
      <Grid cols={2} gap={8}>
        {shown.map((x) => (
          <Chip key={x.value} label={x.label} pic={x.pic} block half on={values.includes(x.value)} onPress={() => flip(x.value)} />
        ))}
      </Grid>
      {shown.length < list.length ? <Btn label="More" variant="line" size="sm" onPress={() => setAll(true)} testID={`${testID}-more`} /> : null}
    </Col>
  );
}

/** What a job gives. The ones this person wants are green, and come first. */
export function GivesTags({ gives, wants, testID }: { gives: readonly string[]; wants: readonly string[]; testID?: string }) {
  if (gives.length === 0) return null;
  const sorted = [...gives].sort((a, b) => Number(wants.includes(b)) - Number(wants.includes(a)));
  return (
    <Row wrap gap={6}>
      {sorted.map((extra) => (
        <Tag key={extra} bg={wants.includes(extra) ? C.green100 : undefined} fg={wants.includes(extra) ? C.greenText : undefined}>{wants.includes(extra) ? `✓ ${extraWords(extra)}` : extraWords(extra)}</Tag>
      ))}
    </Row>
  );
}

/** "Wants: Food, Place to stay", for the business. */
export function wantsLine(wants: readonly string[] | undefined): string | null {
  return wants && wants.length > 0 ? t2('Wants: {things}', { things: t2Join(wants.map(extraWords)) }) : null;
}
