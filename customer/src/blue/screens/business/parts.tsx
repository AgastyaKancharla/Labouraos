/** What the business screens (B10–B41) share. */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { say, type Line, type Load, type Problem } from '../../data/core';
import { useFlags } from '../../data/useFlags';
import { useMe } from '../../data/useMe';
import { t } from '../../i18n';
import { go, useParams } from '../../nav';
import { C } from '../../theme';
import { Avatar, Body, Btn, Card, Empty, ErrorBox, Icon, Loading, Note, Radio, Row, Screen, Tap, Top, Txt, type IconName } from '../../ui';

/** The business that is signed in. `profileId` is '' until it is there. */
export function useBizMe() {
  return useMe('business');
}

/** "Message us" at the top right: the chat, or the ways to reach us when there is no chat. */
export function useHelp() {
  const { flags } = useFlags();
  const to = flags.chat ? ('H04-Chat' as const) : ('H03-Contact' as const);
  return { to, right: { n: 'help' as const, label: 'Message us', to }, open: () => go(to) };
}

export function useParam(name: string): string {
  return useParams()[name] ?? '';
}

/** A problem of an action, and "Message us" when trying again does not help. */
export function Problems({ problem }: { problem: Problem | null | undefined }) {
  const help = useHelp();
  if (!problem) return null;
  return (
    <View style={{ gap: 8 }}>
      <ErrorBox words={say(problem)} />
      {problem.help ? <Btn kind="ghost" sm icon="chat" label="Message us" to={help.to} /> : null}
    </View>
  );
}

/** Loading, error with retry, or switched off, for one thing from the server; else what is inside. */
export function Loaded<T>({ load, rows = 4, children }: { load: Load<T>; rows?: number; children: (data: T) => ReactNode }) {
  if (load.data !== null && load.data !== undefined) return <>{children(load.data)}</>;
  if (load.loading) return <Loading rows={rows} />;
  if (load.error) return <ErrorBox words={say(load.error)} onRetry={load.retry} />;
  if (!load.available) return <Off reason={load.reason} />;
  return <Loading rows={rows} />;
}

/** The server cannot do this yet: said plainly, with a way on. */
export function Off({ reason }: { reason: Line | null }) {
  const help = useHelp();
  return <Empty shape="paper" title={reason ? say(reason) : t('This is not open in the app yet.')} action={<Btn label="Message us" icon="chat" to={help.to} />} />;
}

/** A whole page that has nothing to show but one sentence and one way on. */
export function Plain({ title, head, sub, button, onPress, to, back }: { title: string; head: string; sub?: string; button?: string; onPress?: () => void; to?: Parameters<typeof go>[0]; back?: Parameters<typeof go>[0] }) {
  return (
    <Screen top={<Top title={title} back={back} />}>
      <Body center gap={14} style={{ justifyContent: 'center' }}>
        <Empty shape="paper" title={head} sub={sub} action={button ? <Btn label={button} onPress={onPress} to={to} /> : undefined} />
      </Body>
    </Screen>
  );
}

/** Only the photo the server made unclear, with a lock; without one, the first letter. A clear photo only after payment (`clear`). */
export function Face({ name, blurred, clear, size = 52, square = false }: { name: string; blurred?: string | null; clear?: string | null; size?: number; square?: boolean }) {
  return <Avatar name={name || '?'} uri={clear ?? blurred ?? null} hidden={!clear && Boolean(blurred)} size={size} square={square} />;
}

/** One line of "label ... value". */
export function Pair({ label, value, raw = true, big = false }: { label: string; value: string; raw?: boolean; big?: boolean }) {
  return (
    <Row between style={{ minHeight: 34, alignItems: 'center' }}>
      <Txt v={big ? 'h2' : 'sub'} style={{ flexShrink: 1 }}>
        {label}
      </Txt>
      <Txt raw={raw} v="b" style={[{ textAlign: 'right', flexShrink: 1 }, big ? { fontSize: 24, fontWeight: '800', color: C.deep } : null]}>
        {value}
      </Txt>
    </Row>
  );
}

/** An icon, a title and a sentence under it. */
export function Point({ n, tone = 'sky', title, sub, raw }: { n: IconName; tone?: 'sky' | 'good' | 'warn' | 'navy'; title: string; sub?: string; raw?: boolean }) {
  const look = { sky: [C.sky, C.royal], good: [C.goodBg, C.good], warn: [C.warnBg, C.warn], navy: [C.deep, C.white] }[tone] as [string, string];
  return (
    <Row gap={14} style={{ alignItems: 'flex-start' }}>
      <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: look[0], alignItems: 'center', justifyContent: 'center' }}>
        <Icon n={n} size={22} color={look[1]} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="h3" raw={raw}>
          {title}
        </Txt>
        {sub ? (
          <Txt v="small" raw={raw}>
            {sub}
          </Txt>
        ) : null}
      </View>
    </Row>
  );
}

/** A choice of one in a box: close reasons, why not selected, why they left. */
export function Choice({ on, title, onPress, raw, testID }: { on: boolean; title: string; onPress: () => void; raw?: boolean; testID?: string }) {
  return (
    <Tap role="radio" on={on} onPress={onPress} testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 14, borderWidth: on ? 2 : 1.5, borderColor: on ? C.royal : C.edge, backgroundColor: on ? C.sky : C.white }}>
      <Radio on={on} />
      <Txt raw={raw} v="b" style={{ flex: 1 }}>
        {title}
      </Txt>
    </Tap>
  );
}

/** The person in a card at the top of a step. */
export function Who({ name, sub, blurred, clear, right, tint = true }: { name: string; sub: string; blurred?: string | null; clear?: string | null; right?: ReactNode; tint?: boolean }) {
  return (
    <Card kind={tint ? 'tint' : 'plain'} row gap={12}>
      <Face name={name} blurred={blurred} clear={clear} size={46} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt raw v="b" style={{ fontSize: 17 }}>
          {name}
        </Txt>
        <Txt raw v="small">
          {sub}
        </Txt>
      </View>
      {right}
    </Card>
  );
}

/** "Never pay anyone outside this app." */
export const Safety = () => (
  <Note tone="good" icon="shield">
    Never pay anyone outside this app.
  </Note>
);

/** A white button of the vacancy card: Share, Edit. */
export function Mini({ n, label, onPress }: { n: IconName; label: string; onPress: () => void }) {
  return (
    <Tap onPress={onPress} label={label} style={{ minWidth: 54, minHeight: 48, borderRadius: 14, borderWidth: 1.5, borderColor: C.edge, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
      <Icon n={n} size={20} color={C.royal} />
      <Txt style={{ fontSize: 11.5, fontWeight: '700', color: C.ink }}>{label}</Txt>
    </Tap>
  );
}
