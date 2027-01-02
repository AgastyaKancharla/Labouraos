/**
 * B11 and B12: post a vacancy in two pages (or change one, `?vacancy=`). B12b: the shop goes on the map first. The server keeps
 * it as a draft that nobody sees until it is confirmed with the PIN or the code.
 */
import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import type { VacancyView } from '@/api/v3b';
import { say } from '../../data/core';
import { useBusiness } from '../../data/useBusiness';
import { useVacancy, useVacancyForm, vacancyMissing } from '../../data/useVacancyForm';
import { extraWords } from '../../data/words';
import { addDays, dayKey, startKey } from '../../data/when';
import { t } from '../../i18n';
import { clock, day, money } from '../../i18n/format';
import { images } from '../../images';
import { go, replace, useScreenName } from '../../nav';
import { ConfirmYou } from '../../shared/ConfirmYou';
import { C } from '../../theme';
import { Body, Btn, Chip, Field, Foot, Grid, Icon, Input, Note, Row, Screen, Select, Stack, Stepper, Tap, TextBtn, Tick, Top, Txt, Wrong } from '../../ui';
import { workLook } from '../../work';
import { Loaded, Problems, useBizMe, useParam } from './parts';
import { endForm, startEdit, useVacancyDraft } from './vacancyForm';

const CLOCKS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const SHIFT_TIMES = { day: ['09:00', '18:00'], night: ['21:00', '06:00'] } as const;
const OFF_WORDS = ['No weekly off', '1 day off a week', '2 days off a week'];
const at = (key: string) => `${key}T06:00:00Z`;

function Steps({ n }: { n: 1 | 2 }) {
  return (
    <View accessible accessibilityLabel={`${t('Step')} ${n} / 2`} style={{ flexDirection: 'row', gap: 6 }}>
      {[1, 2].map((i) => (
        <View key={i} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i <= n ? C.royal : '#DCE5F5' }} />
      ))}
    </View>
  );
}

const Chips = ({ children }: { children: React.ReactNode }) => <Row gap={8} wrap>{children}</Row>;

export default function B11PostJob() {
  const name = useScreenName();
  const me = useBizMe();
  const editId = useParam('vacancy');
  const old = useVacancy(me.profileId, editId);
  useEffect(() => {
    if (editId && old.data) startEdit(old.data);
  }, [editId, old.data]);
  const title = editId ? 'Change the vacancy' : 'Post a vacancy';
  if (editId && !old.data) {
    return (
      <Screen top={<Top title={title} back="B14-Jobs" />}>
        <Body>
          <Loaded<VacancyView> load={old}>{() => null}</Loaded>
        </Body>
      </Screen>
    );
  }
  if (name === 'B12-PostJobPay') return <Pay editId={editId} title={title} />;
  return <Job editId={editId} title={title} />;
}

function Job({ editId, title }: { editId: string; title: string }) {
  const me = useBizMe();
  const form = useVacancyForm(me.profile);
  const { draft, patch, ready, more, setMore } = useVacancyDraft(editId);
  const [tried, setTried] = useState(false);
  const [other, setOther] = useState(false);
  const trades = form.options.data?.trades ?? [];
  const FIRST = [/deliver/i, /stock/i, /billing|cashier/i, /sales/i, /load/i, /clean/i];
  const pictured = FIRST.map((re) => trades.find((x) => re.test(x.name))).filter((x) => x !== undefined);
  const tiles = pictured.length >= 3 ? pictured : trades.slice(0, 6);
  const list = other || (draft.work !== null && !tiles.some((x) => x.name === draft.work));
  const missing = vacancyMissing('job', draft, '');
  const next = () => {
    if (missing) return setTried(true);
    go('B12-PostJobPay', editId ? { vacancy: editId } : undefined);
  };
  const times = CLOCKS.map((value) => ({ value, label: clock(value), raw: true }));
  return (
    <Screen
      top={<Top title={title} back="B10-Home" />}
      foot={
        <Foot>
          {tried && missing ? <Wrong raw>{say(missing)}</Wrong> : null}
          <Btn label="Continue" onPress={next} testID="b11-continue" />
        </Foot>
      }
    >
      <Body gap={18}>
        <Steps n={1} />
        <Loaded load={form.options}>
          {() => (
            <>
              <Row between>
                <Txt v="h2" style={{ flexShrink: 1 }}>
                  Who do you need?
                </Txt>
                {!editId && !list ? <TextBtn icon="plus" label="Other work" size={15} onPress={() => setOther(true)} /> : null}
              </Row>
              {editId ? (
                <Txt v="b">{draft.work ?? ''}</Txt>
              ) : list ? (
                <Stack gap={6}>
                  <Select label="The work you need" value={draft.work} options={trades.map((x) => ({ value: x.name, label: x.name }))} onChange={(work) => patch({ work })} search testID="b11-work" />
                  <TextBtn label="Show the pictures again" onPress={() => { setOther(false); patch({ work: null }); }} />
                </Stack>
              ) : (
                <Grid cols={3} gap={8}>
                  {tiles.map((x) => {
                    const look = workLook(x.name);
                    const on = draft.work === x.name;
                    return (
                      <Tap key={x.id} role="radio" on={on} onPress={() => patch({ work: x.name })} testID={`b11-work-${x.name}`} style={{ gap: 6, alignItems: 'center' }}>
                        <View style={{ width: '100%', height: 92, borderRadius: 14, overflow: 'hidden', backgroundColor: C.sky, borderWidth: on ? 3 : 0, borderColor: C.royal }}>
                          {look.photo ? <Image source={images.work[look.photo]} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : null}
                          {on ? (
                            <View style={{ position: 'absolute', top: 4, right: 4, width: 24, height: 24, borderRadius: 12, backgroundColor: C.royal, alignItems: 'center', justifyContent: 'center' }}>
                              <Icon n="check" size={16} color={C.white} />
                            </View>
                          ) : null}
                        </View>
                        <Txt center style={{ fontSize: 13.5, fontWeight: '700' }}>
                          {x.name}
                        </Txt>
                      </Tap>
                    );
                  })}
                </Grid>
              )}
            </>
          )}
        </Loaded>
        <Row between>
          <Txt v="b" style={{ flexShrink: 1 }}>
            How many people?
          </Txt>
          <Stepper label="How many people?" value={draft.people} min={1} max={50} onChange={(people) => patch({ people })} testID="b11-people" />
        </Row>
        {editId ? (
          <Note icon="clock">
            {draft.from && draft.to ? t('Work hours: {from} to {to}. To change them, message us.', { from: clock(draft.from), to: clock(draft.to) }) : t('To change the work hours, message us.')}
          </Note>
        ) : (
          <>
            <Field label="Shift">
              <Chips>
                {(['day', 'night', 'any'] as const).map((s) => (
                  <Chip key={s} on={draft.shift === s} onPress={() => patch({ shift: s, ...(s === 'any' ? {} : { from: SHIFT_TIMES[s][0], to: SHIFT_TIMES[s][1] }) })} testID={`b11-shift-${s}`}>
                    {{ day: 'Day', night: 'Night', any: 'Any' }[s]}
                  </Chip>
                ))}
              </Chips>
            </Field>
            <Grid cols={2} gap={12}>
              <Field label="From">
                <Select label="From" value={draft.from || null} options={times} onChange={(from) => patch({ from })} search={false} testID="b11-from" />
              </Field>
              <Field label="To">
                <Select label="To" value={draft.to || null} options={times} onChange={(to) => patch({ to })} search={false} testID="b11-to" />
              </Field>
            </Grid>
            <Field label="Days a week">
              <Chips>
                {[2, 1, 0].map((off) => (
                  <Chip key={off} on={more.off === off} onPress={() => setMore({ off: more.off === off ? null : off })}>
                    {`${7 - off} days`}
                  </Chip>
                ))}
              </Chips>
            </Field>
          </>
        )}
        <Field label="Experience">
          <Chips>
            {['New is okay', '0–1 year', '2 years or more'].map((label, years) => (
              <Chip key={label} on={ready && Math.min(draft.years, 2) === years} onPress={() => patch({ years })}>
                {label}
              </Chip>
            ))}
          </Chips>
        </Field>
      </Body>
    </Screen>
  );
}

function Pay({ editId, title }: { editId: string; title: string }) {
  const me = useBizMe();
  const pid = me.profileId;
  const biz = useBusiness(pid);
  const form = useVacancyForm(me.profile);
  const old = useVacancy(pid, editId);
  const { draft, patch, more, setMore } = useVacancyDraft(editId);
  const [tried, setTried] = useState(false);
  const [knows, setKnows] = useState(false);
  const [asking, setAsking] = useState('');
  const today = dayKey();
  const monday = addDays(today, ((8 - new Date(at(today)).getUTCDay()) % 7) || 7);
  const start = more.start;
  const below = form.belowPaise;
  const missing = vacancyMissing('pay', draft, start || null) ?? (editId ? null : vacancyMissing('job', draft, start || null));
  const needsTick = (below !== null || (form.saved?.tickForPaise ?? null) !== null) && !knows;
  const acting = editId ? old.edit : form.save;

  const post = async () => {
    setTried(true);
    if (missing || needsTick || acting.pending) return;
    if (editId) {
      const out = await old.edit.run({
        openings: draft.people,
        salaryMinPaise: (draft.payMin ?? 0) * 100,
        salaryMaxPaise: draft.payMax ? draft.payMax * 100 : null,
        salaryPeriod: 'monthly',
        startDate: startKey(start, today),
        experienceYears: draft.years,
        description: draft.note.trim(),
        extras: draft.gives.filter((x) => form.extras.includes(x)),
        ...(below !== null ? { ownerToldMinimumWage: knows } : {}),
      });
      if (!out.ok) return;
      if (out.value.status === 'awaiting_otp') return setAsking(editId);
      endForm();
      return replace('B15-OneJob', { vacancy: editId });
    }
    // The server asked for the tick on the saved one: confirm that one, do not save a second.
    if (form.saved && form.saved.tickForPaise !== null) return setAsking(form.saved.id);
    const out = await form.save.run(start, { weeklyOff: more.off === null ? null : OFF_WORDS[more.off], knowsMinimum: knows });
    if (!out.ok) return;
    // No job goes live without the shop on the map (the app's own rule).
    if (biz.shop.onMap === false) {
      endForm();
      return replace('B12b-PinFirst', { vacancy: out.value.id });
    }
    if (out.value.tickForPaise === null) setAsking(out.value.id);
  };

  const rupees = (text: string) => {
    const n = Number(text.replace(/\D/g, '').slice(0, 7));
    return n > 0 ? n : null;
  };
  const shown = (n: number | null) => (n ? money(n * 100) : '');
  return (
    <Screen
      top={<Top title={title} back="B11-PostJob" />}
      foot={
        <Foot>
          {tried && missing ? <Wrong raw>{say(missing)}</Wrong> : null}
          {tried && needsTick ? <Wrong>Tick the box about the legal minimum first.</Wrong> : null}
          <Btn label={editId ? 'Save the vacancy' : 'Post vacancy'} busy={acting.pending} onPress={() => void post()} testID="b12-post" />
        </Foot>
      }
    >
      <Body gap={18}>
        <Steps n={2} />
        <Stack gap={4}>
          <Txt v="h2">Pay for a month</Txt>
          <Txt raw v="sub">
            {[draft.work ? t(draft.work) : null, t(draft.people === 1 ? '1 person' : '{n} people', { n: draft.people })].filter(Boolean).join(', ')}
          </Txt>
        </Stack>
        <Grid cols={2} gap={12}>
          <Field label="From">
            <Input label="From" value={shown(draft.payMin)} onChange={(x) => patch({ payMin: rupees(x) })} keyboard="number-pad" testID="b12-from" />
          </Field>
          <Field label="To">
            <Input label="To" value={shown(draft.payMax)} onChange={(x) => patch({ payMax: rupees(x) })} keyboard="number-pad" testID="b12-to" />
          </Field>
        </Grid>
        {below !== null ? (
          <Stack gap={8}>
            <Note tone="warn">{t('This pay is below the legal minimum wage, {pay} a month.', { pay: money(below) })}</Note>
            <Tick on={knows} onChange={setKnows} title="I know this is below the legal minimum" miss={tried && !knows} framed testID="b12-tick" />
          </Stack>
        ) : null}
        {form.extras.length ? (
          <Field label="You also give">
            <Chips>
              {form.extras.map((x) => (
                <Chip key={x} raw on={draft.gives.includes(x)} onPress={() => patch({ gives: draft.gives.includes(x) ? draft.gives.filter((g) => g !== x) : [...draft.gives, x] })} testID={`b12-gives-${x}`}>
                  {extraWords(x)}
                </Chip>
              ))}
            </Chips>
          </Field>
        ) : null}
        <Field label="Start date">
          <Chips>
            <Chip on={start === 'now'} onPress={() => setMore({ start: 'now' })} testID="b12-now">
              Now
            </Chip>
            <Chip raw on={start === monday} onPress={() => setMore({ start: monday })}>
              {day(at(monday))}
            </Chip>
          </Chips>
          <Select label="Start date" placeholder="Pick a date" value={start && start !== 'now' && start !== monday ? start : null} options={Array.from({ length: 45 }, (_, i) => addDays(today, i + 1)).map((value) => ({ value, label: day(at(value)), raw: true }))} onChange={(x) => setMore({ start: x })} search={false} testID="b12-date" />
        </Field>
        <Field label="A few words about the work">
          <Input label="A few words about the work" value={draft.note} onChange={(note) => patch({ note })} lines={3} max={300} testID="b12-note" />
        </Field>
        {editId ? <Note icon="info">A change takes the vacancy off until you confirm it again.</Note> : null}
        <Problems problem={acting.error ?? form.confirm.error} />
        {form.saved && form.saved.tickForPaise !== null && below === null ? (
          <Stack gap={8}>
            <Note tone="warn">{t('This pay is below the legal minimum wage.')}</Note>
            <Tick on={knows} onChange={setKnows} title="I know this is below the legal minimum" framed testID="b12-tick-server" />
          </Stack>
        ) : null}
      </Body>
      <ConfirmYou
        open={asking !== ''}
        onClose={() => {
          // Saved but not live: it waits under My vacancies.
          setAsking('');
          endForm();
          replace('B15-OneJob', { vacancy: asking });
        }}
        purpose="confirm_vacancy"
        title={editId ? 'Confirm the change' : 'Post vacancy'}
        yes={editId ? 'Confirm' : 'Post vacancy'}
        run={(proof) => (editId ? old.confirm.run(proof, knows) : form.confirm.run(asking, proof, knows))}
        onDone={() => {
          const id = asking;
          setAsking('');
          endForm();
          replace(editId ? 'B15-OneJob' : 'B13-JobPosted', { vacancy: id });
        }}
      />
    </Screen>
  );
}
