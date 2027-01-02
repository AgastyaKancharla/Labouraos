/** B38: my agreement in short. B39: who can log in. */
import { useState } from 'react';
import { View } from 'react-native';
import { openReceiptPage } from '@/sheet/links';
import type { TeamMember } from '@/api/v3b';
import { useAgreement, useTeam } from '../../data/useBusiness';
import { amount } from '../../data/words';
import { t } from '../../i18n';
import { day } from '../../i18n/format';
import { useScreenName } from '../../nav';
import { Ask, Body, Btn, Foot, Li, Note, Screen, Stack, TextBtn, Top, Txt } from '../../ui';
import { Loaded, Point, Problems, useBizMe, useHelp } from './parts';

export default function B38Agreement() {
  return useScreenName() === 'B39-Team' ? <Team /> : <Agreement />;
}

function Agreement() {
  const me = useBizMe();
  const a = useAgreement(me.profileId);
  const data = a.data;
  const sum = data?.summary;
  const signed = a.signed;
  const copy = a.copyUrl ?? data?.signedCopyUrl ?? null;
  return (
    <Screen
      top={<Top title="My agreement" back="B34-Profile" />}
      foot={
        <Foot>
          <Btn label="Read in full" to="L03-BusinessAgreement" testID="b38-read" />
          {copy ? <Btn kind="ghost" label="Download signed copy" onPress={() => void openReceiptPage(copy)} /> : null}
        </Foot>
      }
    >
      <Body gap={14}>
        <Loaded load={a}>
          {() => (
            <>
              {signed ? (
                <Note tone="good" icon="check">
                  {[data?.signedAt ? t('Signed on {day}', { day: day(data.signedAt) }) : t('Signed'), data?.version ? t('Version {v}', { v: data.version }) : null].filter(Boolean).join(', ')}
                </Note>
              ) : (
                <Note icon="info">You sign before your first payment.</Note>
              )}
              {sum ? (
                <Stack gap={12}>
                  {sum.firstHireFeePaise ? <Point n="rupee" raw title={t('{fee} for one person', { fee: amount(sum.firstHireFeePaise) })} /> : null}
                  {sum.placementFeePercent ? <Point n="rupee" raw title={t('{percent}% of a month of pay with replacement', { percent: sum.placementFeePercent })} /> : null}
                  {sum.guaranteeDays && sum.freeReplacements ? <Point n="shield" raw title={t('Up to {n} free replacements if they leave within {days} days', { n: sum.freeReplacements, days: sum.guaranteeDays })} /> : null}
                  {sum.bypassMonths ? <Point n="info" raw title={t('For {n} months, hire the people we show you only through Laboura.', { n: sum.bypassMonths })} /> : null}
                </Stack>
              ) : null}
            </>
          )}
        </Loaded>
      </Body>
    </Screen>
  );
}

const ROLES: Readonly<Record<string, string>> = { owner: 'Owner', manager: 'Manager', contact: 'Contact person', contact_person: 'Contact person', branch_manager: 'Manager' };

function Team() {
  const me = useBizMe();
  const team = useTeam(me.profileId);
  const help = useHelp();
  const [who, setWho] = useState<TeamMember | null>(null);
  const remove = async () => {
    if (!who) return;
    await team.remove.run(who.profileId);
    setWho(null);
  };
  return (
    <Screen
      top={<Top title="People who can log in" back="B34-Profile" />}
      foot={
        <Foot>
          <Btn kind="ghost" icon="chat" label="Message us" to={help.to} />
        </Foot>
      }
    >
      <Body gap={12}>
        <Loaded load={team}>
          {(list) => (
            <View>
              {list.map((m, i) => (
                <Li
                  key={m.profileId}
                  raw
                  icon="user"
                  title={m.isMe ? t('{name} (you)', { name: m.firstName }) : m.firstName}
                  sub={[t(ROLES[m.role] ?? 'Manager'), m.branchName, m.since ? t('Since {day}', { day: day(m.since) }) : null].filter(Boolean).join(', ')}
                  right={m.canRemove ? <TextBtn tone="red" label="Remove" onPress={() => setWho(m)} /> : undefined}
                  last={i === list.length - 1}
                />
              ))}
            </View>
          )}
        </Loaded>
        <Txt v="small">To add a manager, message us.</Txt>
        <Problems problem={team.remove.error} />
      </Body>
      <Ask open={who !== null} title="Remove this person?" sub={who ? t('{name} can no longer log in for your business.', { name: who.firstName }) : undefined} yes="Remove" no="Keep" red busy={team.remove.pending} onYes={() => void remove()} onNo={() => setWho(null)} />
    </Screen>
  );
}
