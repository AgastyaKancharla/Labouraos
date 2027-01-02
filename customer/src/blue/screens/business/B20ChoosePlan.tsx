/** B20: how the business pays for this person: a percent of a month's pay with replacement, or a fee for one person. Every number is the server's. */
import { useState } from 'react';
import { View } from 'react-native';
import type { PlanOffer, PositionPlan } from '@/api/meetings';
import { say } from '../../data/core';
import { basisLine, planPoints, stateOf, useMeetingPlans, useMeetings, type PlansNow } from '../../data/useMeetings';
import { useShopCheck } from '../../data/useShopCheck';
import { amount } from '../../data/words';
import { t } from '../../i18n';
import { replace } from '../../nav';
import { C } from '../../theme';
import { Body, Btn, Card, Foot, Icon, Note, Radio, Row, Screen, Stack, Tag, Top, Txt } from '../../ui';
import { Loaded, Pair, Plain, useBizMe, useHelp, useParam } from './parts';

export default function B20ChoosePlan() {
  const me = useBizMe();
  const pid = me.profileId;
  const vacancyId = useParam('vacancy');
  const ref = useParam('ref');
  const help = useHelp();
  const plans = useMeetingPlans(pid, vacancyId, ref);
  const meetings = useMeetings(pid);
  const [picked, setPicked] = useState<PositionPlan | null>(null);
  const match = meetings.find({ vacancyId, ref });
  const state = match ? stateOf(match) : 'none';
  const data = plans.data;
  const plan = data?.plans.find((p) => p.plan === picked) ?? data?.plans.find((p) => p.plan === 'full') ?? data?.plans[0] ?? null;
  const args = { vacancy: vacancyId, ref };
  const pick = data && !data.covered && (plans.before === null || plans.before === 'agreement') && plan && state !== 'waiting_payment';

  if (!vacancyId || !ref) return <Plain title="How you want to pay" head="Pick a person first." button="See people" to="B17-Applicants" back="B17-Applicants" />;
  return (
    <Screen
      top={<Top title="How you want to pay" back="B19-Person" right={help.right} />}
      foot={
        pick ? (
          <Foot>
            <Btn
              raw
              label={plan.feePercent ? t('Continue with {percent}%', { percent: plan.feePercent }) : t('Continue with {fee}', { fee: amount(plan.feePaise) })}
              onPress={() => replace(data.agreementSigned ? 'B23-InterviewTime' : 'B20b-BeforeYouPay', { ...args, plan: plan.plan })}
              testID="b20-continue"
            />
          </Foot>
        ) : undefined
      }
    >
      <Body gap={14}>
        <Loaded load={plans}>{() => <Inside plans={plans} args={args} waiting={state === 'waiting_payment'} plan={plan} onPick={setPicked} />}</Loaded>
      </Body>
    </Screen>
  );
}

interface InsideProps {
  plans: PlansNow;
  args: { vacancy: string; ref: string };
  waiting: boolean;
  plan: PlanOffer | null;
  onPick: (plan: PositionPlan) => void;
}

function Inside({ plans, args, waiting, plan, onPick }: InsideProps) {
  const me = useBizMe();
  const help = useHelp();
  const shop = useShopCheck(me.profileId);
  const data = plans.data!;
  const stop = (words: string, button?: { label: string; to: Parameters<typeof replace>[0] }) => (
    <Stack gap={12}>
      <Note icon="info">{words}</Note>
      {button ? <Btn label={button.label} to={button.to} params={args} /> : null}
    </Stack>
  );
  if (waiting) return stop('You picked this person already. The payment is open.', { label: 'Go to payment', to: 'B21-Pay' });
  if (plans.before === 'shop_photo' || plans.before === 'shop_proof') return stop('One short check of your business comes first. Nothing is paid before it.', { label: 'Do it now', to: 'B04-ShopPhoto' });
  if (plans.before === 'shop_call') return stop(shop.callHours ? say(shop.callHours) : 'Our team calls you before the first payment. Nothing is paid before it.', { label: 'Message us', to: help.to });
  if (plans.before === 'vacancy_check') return stop('Our team looks at this vacancy first. Nothing is paid before that.', { label: 'Message us', to: help.to });
  if (plans.before === 'stopped') return stop('This cannot go on now. Message us and we will help.', { label: 'Message us', to: help.to });
  if (plans.before === 'payments_off') return stop('Paying in the app is not open yet. Nothing is charged.', { label: 'Message us', to: help.to });
  if (data.covered) {
    return stop(t(data.covered.peopleLeft === 1 ? 'Nothing more to pay. You can call 1 more person for this position.' : 'Nothing more to pay. You can call {n} more people for this position.', { n: data.covered.peopleLeft }), { label: 'Pick interview times', to: plans.data?.agreementSigned ? 'B23-InterviewTime' : 'B20b-BeforeYouPay' });
  }
  if (!plan) return stop('There is no plan to show now. Message us.', { label: 'Message us', to: help.to });
  const single = data.plans.find((p) => p.plan === 'single');
  const full = data.plans.find((p) => p.plan === 'full');
  return (
    <>
      {single && full?.feePercent ? <Txt v="sub">{t('You can take both. Use {fee} for one person and {percent}% for another, any time. Pick for this person:', { fee: amount(single.feePaise), percent: full.feePercent })}</Txt> : null}
      {data.plans.map((p) => (
        <PlanCard key={p.plan} p={p} on={p.plan === plan.plan} onPress={() => onPick(p.plan)} />
      ))}
    </>
  );
}

function PlanCard({ p, on, onPress }: { p: PlanOffer; on: boolean; onPress: () => void }) {
  const basis = basisLine(p);
  const title = p.feePercent ? t('{percent}% of pay', { percent: p.feePercent }) : amount(p.feePaise);
  return (
    <Card on={on} onPress={onPress} gap={12} style={{ padding: 18, borderWidth: on ? 2.5 : 1.5, borderColor: on ? C.royal : C.edge }} testID={`b20-${p.plan}`}>
      <Row between>
        <Row gap={12} style={{ flexShrink: 1 }}>
          <Radio on={on} />
          <Txt raw style={{ fontSize: 20, fontWeight: '800', flexShrink: 1 }}>
            {title}
          </Txt>
        </Row>
        {p.replacement ? <Tag>Replacement</Tag> : null}
      </Row>
      <Stack gap={8}>
        {planPoints(p).map((point, i) => {
          const no = p.plan === 'single' && i === 2;
          return (
            <Row key={point.text} gap={9} style={{ alignItems: 'flex-start' }}>
              <Icon n={no ? 'close' : 'check'} size={20} color={no ? C.soft : C.good} />
              <Txt raw style={{ flex: 1, fontSize: 15, color: no ? C.soft : C.ink }}>
                {say(point)}
              </Txt>
            </Row>
          );
        })}
      </Stack>
      <View style={{ backgroundColor: C.sky, borderRadius: 14, padding: 14, gap: 4 }}>
        {basis ? (
          <Txt raw v="small">
            {say(basis)}
          </Txt>
        ) : null}
        {p.gstPaise > 0 ? (
          <>
            <Pair label={t('Fee')} value={amount(p.feePaise)} />
            <Pair label={t('GST, {percent}%', { percent: p.gstPercent })} value={amount(p.gstPaise)} />
          </>
        ) : null}
        <Row between>
          <Txt v="b" style={{ flexShrink: 1 }}>
            You pay one time
          </Txt>
          <Txt raw v="b" style={{ fontSize: 19, color: C.deep }}>
            {amount(p.totalPaise)}
          </Txt>
        </Row>
      </View>
    </Card>
  );
}
