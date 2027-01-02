import { useSyncExternalStore } from 'react';
import { t } from '../../i18n';
import { day, money } from '../../i18n/format';
import { Body, Btn, Foot, Screen, Timeline, Txt } from '../../ui';
import { DoneHead, useRewardPaise } from './parts';
import { lastLead } from './partner';

/** R13: sent. */
export default function R13NumberSent() {
  const lead = useSyncExternalStore(lastLead.subscribe, lastLead.get, lastLead.get);
  const reward = useRewardPaise();
  const name = lead.name || t('them');
  return (
    <Screen
      foot={
        <Foot>
          <Btn label="Send another" to="R12-SendNumber" testID="r13-again" />
          <Btn label="My People" kind="ghost" to="R14-People" testID="r13-people" />
        </Foot>
      }
    >
      <DoneHead icon="send" title="Sent!" sub={t('Our team will call {name}', { name })} subRaw />
      <Body>
        <Txt v="h2">What happens next</Txt>
        <Timeline
          steps={[
            { title: 'You sent the number', sub: lead.at ? day(lead.at) : undefined, rawSub: true, state: 'done' },
            { title: t('We call {name}', { name }), sub: t('We help {name} sign up.', { name }), rawSub: true, state: 'now' },
            { title: t('{name} joins a job', { name }), sub: reward ? t('You get {amount}. Not for sign up only.', { amount: money(reward) }) : t('You get your reward. Not for sign up only.'), rawSub: true, state: 'todo' },
          ]}
        />
      </Body>
    </Screen>
  );
}
