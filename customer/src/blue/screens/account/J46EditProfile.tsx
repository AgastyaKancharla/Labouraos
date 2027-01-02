import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { DetailsValue, FormOptions, TradeYears } from '@/api/types';
import { say } from '../../data/core';
import { useMe } from '../../data/useMe';
import { useFormOptions } from '../../data/useRegister';
import { useDetails, seekerFacts } from '../../data/useSeeker';
import { birthKey } from '../../data/when';
import { shiftWords, yearsWords } from '../../data/words';
import { t } from '../../i18n';
import { day, money } from '../../i18n/format';
import { C } from '../../theme';
import { Avatar, Btn, Card, Chip, Chips, DateField, dateOf, dateText, Field, Foot, Hero, Icon, Input, Lift, Note, Screen, Seg, Select, Sheet, Stack, Stepper, Tap, TextBtn, Tile, Txt, toast, Wrong, type IconName } from '../../ui';
import { Cap, cardSet, Loaded, useMessageUs } from './parts';

type Open = 'name' | 'work' | 'area' | 'pay' | 'shift' | 'languages' | null;
const FIELD_OF: Record<Exclude<Open, null>, string> = { name: 'name', work: 'trades', area: 'locality', pay: 'minSalary', shift: 'shiftPreference', languages: 'spokenLanguages' };
const LANGUAGES = ['Kannada', 'Hindi', 'English', 'Telugu', 'Tamil', 'Malayalam', 'Urdu'];

interface Editor {
  values: Record<string, DetailsValue>;
  options: FormOptions;
  save: (changes: Record<string, DetailsValue>) => void;
  busy: boolean;
  problem: string | null;
}

/** A row of details: the small name above what is saved. */
function Detail({ icon, tone, label, value, right, onPress, last, testID }: { icon: IconName; tone?: 'good'; label: string; value: string; right: ReactNode; onPress?: () => void; last?: boolean; testID?: string }) {
  const look = { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 66, paddingVertical: 10, borderBottomWidth: last ? 0 : 1, borderBottomColor: C.line } as const;
  const inside = (
    <>
      <Tile n={icon} tone={tone} />
      <View style={{ flex: 1 }}>
        <Txt v="small">{label}</Txt>
        <Txt v="b" raw>
          {value}
        </Txt>
      </View>
      {right}
    </>
  );
  return onPress ? (
    <Tap onPress={onPress} label={t(label)} style={look} testID={testID}>
      {inside}
    </Tap>
  ) : (
    <View style={look} testID={testID}>
      {inside}
    </View>
  );
}

/** One question in a sheet, with Save. */
function Edit({ what, values, options, save, busy, problem }: Editor & { what: Exclude<Open, null> }) {
  const f = seekerFacts({ values } as never);
  const rows = (Array.isArray(values.trades) ? values.trades : []) as unknown as TradeYears[];
  const most = options.jobSeeker?.maxTrades ?? 3;
  const [name, setName] = useState(f.name ?? '');
  const [birth, setBirth] = useState(dateText(typeof values.dateOfBirth === 'string' ? values.dateOfBirth.slice(0, 10) : null));
  const [works, setWorks] = useState(rows);
  const [area, setArea] = useState(f.area);
  const [km, setKm] = useState(f.travelKm ?? 5);
  const [pay, setPay] = useState(Math.round((f.payMinPaise ?? 1_000_000) / 100));
  const [shift, setShift] = useState(f.shift);
  const [jobType, setJobType] = useState(f.jobType);
  const [languages, setLanguages] = useState(f.languages);
  const toggle = (trade: string) => setWorks((now) => (now.some((w) => w.trade === trade) ? now.filter((w) => w.trade !== trade) : now.length >= most ? now : [...now, { trade, years: 0 }]));
  const pincode = options.areas.find((a) => a.name === area)?.pincode;
  const daily = values.salaryPeriod === 'daily';
  const changes = (): Record<string, DetailsValue> | null => {
    switch (what) {
      case 'name': {
        const born = dateOf(birth) ? birthKey(birth) : null;
        return name.trim().length >= 2 && born ? { name: name.trim(), dateOfBirth: born } : null;
      }
      case 'work':
        return works.length ? { trades: works as unknown as DetailsValue } : null;
      case 'area':
        // A new area takes the old pin away: it belonged to the old place.
        return area ? { locality: area, travelDistanceKm: km, ...(area !== f.area ? { ...(pincode ? { pincode } : {}), latitude: null, longitude: null } : {}) } : null;
      case 'pay': {
        const min = pay * 100;
        return { minSalary: min, ...((f.payMaxPaise ?? 0) < min ? { maxSalary: min } : {}) };
      }
      case 'shift':
        return shift && jobType ? { shiftPreference: shift, jobType } : null;
      case 'languages':
        return languages.length ? { spokenLanguages: languages } : null;
    }
  };
  const next = changes();
  return (
    <Stack gap={14}>
      {what === 'name' ? (
        <>
          <Field label="Full name" hint="(as on your ID)">
            <Input icon="id" label="Full name" value={name} onChange={setName} max={80} testID="edit-name" />
          </Field>
          <Field label="Date of birth">
            <DateField label="Date of birth" value={birth} onChange={setBirth} testID="edit-birth" />
          </Field>
        </>
      ) : null}
      {what === 'work' ? (
        <>
          <Txt v="sub">{t('Pick up to {n} kinds of work.', { n: most })}</Txt>
          <Chips>
            {options.trades.map((trade) => (
              <Chip key={trade.name} on={works.some((w) => w.trade === trade.name)} onPress={() => toggle(trade.name)}>
                {trade.name}
              </Chip>
            ))}
          </Chips>
          {works.map((w) => (
            <Field key={w.trade} label={w.trade === 'other' ? (w.otherName ?? 'Other') : w.trade}>
              <Stepper label="Years" value={w.years} min={0} max={30} show={yearsWords(w.years) ?? ''} onChange={(years) => setWorks((now) => now.map((x) => (x.trade === w.trade ? { ...x, years } : x)))} />
            </Field>
          ))}
        </>
      ) : null}
      {what === 'area' ? (
        <>
          <Field label="Your area">
            <Select label="Your area" value={area} options={options.areas.map((a) => ({ value: a.name, label: a.name }))} onChange={setArea} testID="edit-area" />
          </Field>
          <Field label="How far can you go?">
            <Stepper label="How far can you go?" value={km} min={1} max={50} show={`${km} km`} onChange={setKm} />
          </Field>
        </>
      ) : null}
      {what === 'pay' ? (
        <Field label={daily ? 'Least pay for a day' : 'Least pay for a month'}>
          <Stepper label="Least pay" value={pay} min={daily ? 100 : 5000} max={200000} step={daily ? 50 : 500} show={money(pay * 100)} onChange={setPay} testID="edit-pay" />
        </Field>
      ) : null}
      {what === 'shift' ? (
        <>
          <Seg pale value={shift} onChange={setShift} options={[{ value: 'day', label: 'Day' }, { value: 'night', label: 'Night' }, { value: 'any', label: 'Any' }]} />
          <Seg pale value={jobType} onChange={setJobType} options={[{ value: 'full_time', label: 'Full time' }, { value: 'part_time', label: 'Part time' }]} />
        </>
      ) : null}
      {what === 'languages' ? (
        <Chips>
          {(options.languages?.spokenSuggestions ?? LANGUAGES).map((language) => (
            <Chip key={language} on={languages.includes(language)} onPress={() => setLanguages((now) => (now.includes(language) ? now.filter((x) => x !== language) : [...now, language]))}>
              {language}
            </Chip>
          ))}
        </Chips>
      ) : null}
      {problem ? <Wrong raw>{problem}</Wrong> : null}
      <Btn label="Save" busy={busy} disabled={!next} onPress={() => next && save(next)} testID="edit-save" />
    </Stack>
  );
}

/** J46: every detail of the job seeker; what is locked says why and goes to our team. */
export default function J46EditProfile() {
  const me = useMe('job_seeker');
  const details = useDetails(me.profileId);
  const options = useFormOptions();
  const message = useMessageUs();
  const [open, setOpen] = useState<Open>(null);
  const values = details.data?.values ?? {};
  const f = seekerFacts(details.data);
  const born = typeof values.dateOfBirth === 'string' ? values.dateOfBirth.slice(0, 10) : null;
  const nameLock = details.lockOf('name');
  const pick = (what: Exclude<Open, null>) => {
    details.save.clear();
    setOpen(what);
  };
  const rows: { what: Exclude<Open, null>; icon: 'bag' | 'pin' | 'rupee' | 'sun' | 'chat'; label: string; value: string }[] = [
    { what: 'work', icon: 'bag', label: 'Work', value: f.works.map((w) => [t(w.name), yearsWords(w.years)].filter(Boolean).join(', ')).join(' · ') },
    { what: 'area', icon: 'pin', label: 'Area', value: f.area ? [t(f.area), f.travelKm ? t('up to {n} km', { n: f.travelKm }) : null].filter(Boolean).join(', ') : '' },
    { what: 'pay', icon: 'rupee', label: 'Least pay', value: f.payMinPaise ? t(f.daily ? '{amount} a day' : '{amount} a month', { amount: money(f.payMinPaise) }) : '' },
    { what: 'shift', icon: 'sun', label: 'Shift', value: [shiftWords(f.shift), f.jobType ? t(f.jobType === 'part_time' ? 'Part time' : 'Full time') : null].filter(Boolean).join(', ') },
    { what: 'languages', icon: 'chat', label: 'Languages', value: f.languages.map((l) => t(l)).join(', ') },
  ];
  const locked = [...new Set(rows.map((r) => details.lockOf(FIELD_OF[r.what])).filter((x): x is string => x !== null))];
  return (
    <Screen
      foot={
        <Foot>
          <Btn label="Done" to="J45-Profile" testID="j46-done" />
        </Foot>
      }
    >
      <Hero title="Edit profile" back="J45-Profile" />
      <Lift>
        <Loaded of={[me, details, options]}>
          <Card kind="up" center>
            <Avatar name={f.name ?? me.profile?.displayName ?? '?'} size={88} />
          </Card>
          <Cap>{nameLock ? 'Checked with your ID' : 'About you'}</Cap>
          <Card kind="set" style={[cardSet, { backgroundColor: nameLock ? '#F5F8FE' : C.white }]}>
            <Detail icon="user" tone="good" label="Full name" value={f.name ?? ''} right={nameLock ? <Icon n="lock" size={20} color={C.soft} /> : <Icon n="edit" size={20} color={C.royal} />} onPress={nameLock ? undefined : () => pick('name')} testID="j46-name" />
            <Detail icon="cal" tone="good" label="Date of birth" value={born ? day(`${born}T06:00:00Z`).replace(/^\S+ /, '') + ` ${born.slice(0, 4)}` : ''} right={nameLock ? <Icon n="lock" size={20} color={C.soft} /> : null} last />
            {nameLock ? <TextBtn label="Ask us to change these" onPress={() => message('details')} testID="j46-ask" /> : null}
          </Card>
          {details.waiting('name') ? <Note tone="warn" icon="clock">Our team is checking your new name. The old one shows until then.</Note> : null}
          <Cap>Tap to change</Cap>
          <Card kind="set" style={cardSet}>
            {rows.map((row, i) => {
              const lock = details.lockOf(FIELD_OF[row.what]);
              return (
                <Detail key={row.what} icon={row.icon} label={row.label} value={row.value || t('Not given')} right={<Icon n={lock ? 'lock' : 'edit'} size={20} color={lock ? C.soft : C.royal} />} onPress={lock ? undefined : () => pick(row.what)} last={i === rows.length - 1} testID={`j46-${row.what}`} />
              );
            })}
          </Card>
          {locked.map((words) => (
            <Note key={words} icon="lock">
              {words}
            </Note>
          ))}
          {locked.length ? <Btn label="Message us" kind="ghost" onPress={() => message('details')} testID="j46-message" /> : null}
          <View />
        </Loaded>
      </Lift>
      <Sheet open={open !== null} onClose={() => setOpen(null)} title={open === 'name' ? 'About you' : rows.find((r) => r.what === open)?.label}>
        {open && options.data ? (
          <Edit
            key={open}
            what={open}
            values={values}
            options={options.data}
            busy={details.save.pending}
            problem={details.save.error ? say(details.save.error) : null}
            save={(changes) =>
              void details.save.run(changes).then((done) => {
                if (!done.ok) return;
                setOpen(null);
                toast('Saved');
              })
            }
          />
        ) : null}
      </Sheet>
    </Screen>
  );
}
