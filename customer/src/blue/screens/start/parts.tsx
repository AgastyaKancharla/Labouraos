import type { ComponentProps, ReactNode } from 'react';
import { View } from 'react-native';
import type { LegalTick } from '@/verify/types';
import { t } from '../../i18n';
import { C } from '../../theme';
import { Foot, Panel, Screen, Tick, Txt, WizTop } from '../../ui';

/** A sign-up page: the blue head, the white card of questions and the button at the bottom. It fits one phone screen. */
export function Wiz({ head, foot, few = false, children, over, testID }: { head: ComponentProps<typeof WizTop>; foot?: ReactNode; few?: boolean; children?: ReactNode; over?: ReactNode; testID?: string }) {
  return (
    <Screen fit bg={C.page} over={over} foot={foot ? <Foot wiz>{foot}</Foot> : null} testID={testID}>
      <WizTop {...head} />
      <Panel few={few}>{children}</Panel>
    </Screen>
  );
}

/** The ticks the server asks, in the person's language when we have the words. Nothing is ticked beforehand. */
export function Ticks({ ticks, on, set, tried }: { ticks: readonly LegalTick[]; on: Readonly<Record<string, boolean>>; set: (purpose: string, yes: boolean) => void; tried: boolean }) {
  return (
    <View style={{ gap: 8 }}>
      {ticks.map((tick) => (
        <Tick key={tick.purpose} framed testID={`tick-${tick.purpose}`} title={tick.title} sub={tick.description || undefined} on={on[tick.purpose] === true} onChange={(yes) => set(tick.purpose, yes)} miss={tried && tick.required && !on[tick.purpose]} />
      ))}
    </View>
  );
}

/** "Step 1, step 2": the short list of what is left. */
export function Steps({ title, steps }: { title: string; steps: readonly string[] }) {
  return (
    <View style={{ gap: 9, padding: 14, borderRadius: 18, backgroundColor: C.sky }}>
      <Txt v="b">{title}</Txt>
      {steps.map((step, i) => (
        <View key={step} style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
          <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
            <Txt raw exact style={{ fontSize: 13, fontWeight: '800', color: C.royal }}>
              {String(i + 1)}
            </Txt>
          </View>
          <Txt raw style={{ flex: 1, fontSize: 15, fontWeight: '700' }}>
            {t(step)}
          </Txt>
        </View>
      ))}
    </View>
  );
}
