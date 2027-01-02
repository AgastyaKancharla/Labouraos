/** B20b: the business agreement, signed once before the first payment. The ticks are the server's and none is ticked. */
import { useState } from 'react';
import { View } from 'react-native';
import type { PositionPlan } from '@/api/meetings';
import { say } from '../../data/core';
import { useAgreement, useBusiness } from '../../data/useBusiness';
import { planPoints, useMeetingPlans } from '../../data/useMeetings';
import { amount } from '../../data/words';
import { t } from '../../i18n';
import { replace } from '../../nav';
import { Body, Btn, Field, Foot, Input, Note, Screen, Stack, Tick, Top, Txt } from '../../ui';
import { Loaded, Point, Problems, useBizMe, useHelp, useParam } from './parts';

export default function B20bBeforeYouPay() {
  const me = useBizMe();
  const pid = me.profileId;
  const vacancyId = useParam('vacancy');
  const ref = useParam('ref');
  const chosen = useParam('plan') as PositionPlan | '';
  const help = useHelp();
  const plans = useMeetingPlans(pid, vacancyId, ref);
  const agreement = useAgreement(pid, { toSign: true });
  const biz = useBusiness(pid);
  const [ticked, setTicked] = useState<string[]>([]);
  const [typed, setTyped] = useState<string | null>(null);
  const plan = plans.data?.plans.find((p) => p.plan === chosen) ?? null;
  const known = biz.details.data?.values.ownerName;
  const name = typed ?? (typeof known === 'string' ? known : '');
  const args = { vacancy: vacancyId, ref, plan: chosen || undefined };
  const terms = agreement.text.data;
  const missing = !terms || terms.ticks.some((x) => x.required && !ticked.includes(x.purpose)) || (agreement.asksName && name.trim().length < 2);
  const signed = agreement.signed || plans.data?.agreementSigned === true;
  const next = () => replace(vacancyId && ref ? 'B23-InterviewTime' : 'B10-Home', args);
  const sign = async () => {
    const out = await agreement.sign.run(name.trim(), ticked);
    if (out.ok) next();
  };
  return (
    <Screen
      top={<Top title="Before you pay" back="B20-ChoosePlan" right={help.right} />}
      foot={
        <Foot>
          {signed ? (
            <Btn label="Continue" onPress={next} testID="b20b-next" />
          ) : me.owner ? (
            <Btn label={plans.data?.covered ? 'Agree and continue' : 'Agree and go on'} disabled={missing} busy={agreement.sign.pending} onPress={() => void sign()} testID="b20b-next" />
          ) : (
            <Btn label="Message us" icon="chat" to={help.to} />
          )}
        </Foot>
      }
    >
      <Body gap={14}>
        {signed ? (
          <Note tone="good" icon="check">
            The business agreement is signed already.
          </Note>
        ) : (
          <>
            <Txt v="h2">The main points of your agreement</Txt>
            {plan ? (
              <Stack gap={12}>
                <Point n="rupee" title={t('You pay {total} one time, before the interview.', { total: amount(plan.totalPaise) })} raw />
                {planPoints(plan).map((p) => (
                  <Point key={p.text} n="check" tone="good" title={say(p)} raw />
                ))}
              </Stack>
            ) : null}
            <Point n="shield" title="Never pay a worker or our team outside this app." />
            <Loaded load={agreement.text} rows={2}>
              {(text) => (
                <Stack gap={10}>
                  {text.summary.map((line) => (
                    <Txt key={line} raw v="sub">
                      {line}
                    </Txt>
                  ))}
                  <Btn kind="ghost" label="Read the full agreement" to="L03-BusinessAgreement" />
                  {me.owner ? (
                    <>
                      {text.ticks.map((x) => (
                        <Tick
                          key={x.purpose}
                          framed
                          on={ticked.includes(x.purpose)}
                          onChange={(on: boolean) => setTicked((old) => (on ? [...old, x.purpose] : old.filter((p) => p !== x.purpose)))}
                          title={x.title}
                          sub={x.description}
                          testID={`b20b-tick-${x.purpose}`}
                        />
                      ))}
                      {agreement.asksName ? (
                        <Field label="Your full name">
                          <Input value={name} onChange={setTyped} label="Your full name" max={80} testID="b20b-name" />
                        </Field>
                      ) : null}
                    </>
                  ) : (
                    <View>
                      <Note icon="info">Only the owner of the business can sign the agreement.</Note>
                    </View>
                  )}
                </Stack>
              )}
            </Loaded>
            <Problems problem={agreement.sign.error} />
          </>
        )}
      </Body>
    </Screen>
  );
}
