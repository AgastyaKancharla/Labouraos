import { useState } from 'react';
import { View } from 'react-native';
import { useNow } from '@/lib/useNow';
import { ConfirmYou } from '../../shared/ConfirmYou';
import { say } from '../../data/core';
import { usualPay } from '../../data/forms';
import { useFormOptions, useSeekerSignUp, type RegisterProblem } from '../../data/useRegister';
import { dayKey, startKey } from '../../data/when';
import { t } from '../../i18n';
import { day, money } from '../../i18n/format';
import { go, replace, reset } from '../../nav';
import { useSignUpDraft } from '../../state/drafts';
import { C } from '../../theme';
import { Btn, Field, Grid, IconBtn, Note, Seg, Slider, Tap, TextBtn, toast, Txt, useFit, Wrong } from '../../ui';
import { Wiz } from './parts';

const STEP = 500;
const PAGES = { you: 'J01-AboutYou', work: 'J03-Work', area: 'J04-Area', pay: 'J05-PayTime' } as const;

function Pick({ on, title, sub, onPress, testID }: { on: boolean; title: string; sub: string; onPress: () => void; testID: string }) {
  const fit = useFit();
  return (
    <Tap role="radio" on={on} onPress={onPress} testID={testID} style={{ minHeight: fit >= 2 ? 48 : 54, borderRadius: 16, borderWidth: on ? 2 : 1.5, borderColor: on ? C.royal : C.edge, backgroundColor: on ? C.sky : C.white, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, paddingVertical: 4 }}>
      <Txt center style={{ fontSize: 15, fontWeight: '800', lineHeight: 1.25 }}>
        {title}
      </Txt>
      <Txt raw center style={{ fontSize: 12.5, color: C.soft, lineHeight: 1.25 }}>
        {sub}
      </Txt>
    </Tap>
  );
}

/** J05: the least pay, shift, hours and first day. Continue sends the sign-up. */
export default function PayTime() {
  const fit = useFit();
  const { draft, patch, ready } = useSignUpDraft('job_seeker');
  const options = useFormOptions();
  const signUp = useSeekerSignUp();
  const now = useNow();
  const [tried, setTried] = useState(false);
  const [code, setCode] = useState(false);
  const usual = usualPay(options.data?.trades ?? [], draft.works[0]?.name);
  // The bar's ends follow the usual pay of the work; they are limits of the bar, not prices.
  const low = usual ? Math.round(usual.minPaise / 200 / STEP) * STEP : 5000;
  const high = usual ? Math.round((usual.maxPaise * 2) / 100 / STEP) * STEP : 60000;
  const least = usual ? usual.minPaise / 100 : 10000;
  const change = (by: number) => patch({ pay: draft.pay ? Math.max(low, Math.min(high, draft.pay + by)) : least });
  const missing = signUp.missing('pay');
  const week = day(new Date(now + 7 * 86_400_000).toISOString());

  const sent = () => reset('J07-ProfileReady');
  const refused = (why: RegisterProblem | null) => {
    if (!why) return;
    if (why.at === 'under_18') replace('J02-Under18');
    else if (why.at === 'exists') reset('J10-Home');
    else if (why.at && why.at !== 'with_team' && why.at !== 'pay') {
      toast(say(why), true);
      go(PAGES[why.at]);
    }
  };
  const send = async () => {
    setTried(true);
    if (missing) return;
    if (signUp.needsCode) return setCode(true);
    const out = await signUp.send.run();
    if (out.ok) sent();
    else refused(out.problem as RegisterProblem | null);
  };
  const error = signUp.send.error;

  return (
    <Wiz
      head={{ step: 4, name: 'Pay and time', title: 'What job suits you?', shape: 'rupee', back: 'J04-Area', low: true }}
      foot={<Btn label="Continue" busy={!ready || signUp.send.pending} onPress={() => void send()} testID="j05-continue" />}
      over={<ConfirmYou open={code} onClose={() => setCode(false)} purpose="register" run={(proof) => signUp.send.run(proof)} onDone={sent} />}
    >
      <View style={{ borderRadius: 18, backgroundColor: C.box, padding: fit >= 2 ? 6 : 10, gap: 2 }}>
        <Txt v="small" center>
          Least pay you want, each month
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <IconBtn n="minus" size={24} label="Less pay" onPress={() => change(-STEP)} testID="pay-less" />
          <Txt raw exact style={{ fontSize: fit >= 2 ? 28 : 34, lineHeight: 1.25, fontWeight: '800' }}>
            {draft.pay ? money(draft.pay * 100) : '₹ –'}
          </Txt>
          <IconBtn n="plus" size={24} label="More pay" onPress={() => change(STEP)} testID="pay-more" />
        </View>
        <Slider label="Least pay you want, each month" value={draft.pay ?? low} min={low} max={high} step={STEP} onChange={(pay) => patch({ pay })} say={draft.pay ? money(draft.pay * 100) : ''} />
        {usual ? (
          <Txt raw v="small" center>
            {t('Usual pay: {from} to {to}', { from: money(usual.minPaise), to: money(usual.maxPaise) })}
          </Txt>
        ) : null}
      </View>
      <Field label="Your shift">
        <Seg pale options={[{ value: 'day', label: 'Day', icon: 'sun' }, { value: 'night', label: 'Night', icon: 'moon' }, { value: 'any', label: 'Any' }]} value={draft.shift} onChange={(shift) => patch({ shift })} />
      </Field>
      <Field label="Hours in a day">
        <Grid cols={2} gap={8}>
          <Pick on={draft.jobType === 'full_time'} title="Full time" sub={t('8 to 10 hours')} onPress={() => patch({ jobType: 'full_time' })} testID="full" />
          <Pick on={draft.jobType === 'part_time'} title="Part time" sub={t('4 to 5 hours')} onPress={() => patch({ jobType: 'part_time' })} testID="part" />
        </Grid>
      </Field>
      <Field label="When can you start?">
        <Grid cols={3} gap={8}>
          <Pick on={draft.start === 'now'} title="Today" sub={day(`${startKey('now', dayKey())}T06:00:00Z`)} onPress={() => patch({ start: 'now' })} testID="start-now" />
          <Pick on={draft.start === 'week'} title="This week" sub={t('By {day}', { day: week })} onPress={() => patch({ start: 'week' })} testID="start-week" />
          <Pick on={draft.start === 'month'} title="Later" sub={t('After {day}', { day: week })} onPress={() => patch({ start: 'month' })} testID="start-month" />
        </Grid>
      </Field>
      {tried && missing ? <Wrong raw>{say(missing)}</Wrong> : null}
      {error ? <Note tone="bad" raw>{say(error)}</Note> : null}
      {error?.at === 'with_team' ? <TextBtn icon="chat" label="Message us" to="H03-Contact" /> : null}
    </Wiz>
  );
}
