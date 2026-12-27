import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useCompany } from '@/screens/shared/useCompany';
import { asTyped, t2 } from '../i18n';
import { Label, Name } from '../board';
import { useDark } from '../ink';
import { C, Col, Hero, Pill, Row, Txt, type Tone } from '../ui';

/**
 * Small parts of the money, interview, partner and help pages in the "Wanted Board" look: the round seal of a payment or a
 * promise about money, a numbered head, a part of a page under a navy line, and the navy plate of a result.
 */

/** The toothed edge of the seal, drawn once: 18 teeth around the middle of a 56 x 56 square. */
const EDGE = (() => {
  const teeth = 18;
  let d = '';
  for (let i = 0; i < teeth * 2; i++) {
    const r = i % 2 === 0 ? 27 : 24;
    const a = (Math.PI * i) / teeth - Math.PI / 2;
    d += `${i === 0 ? 'M' : 'L'}${(28 + r * Math.cos(a)).toFixed(2)} ${(28 + r * Math.sin(a)).toFixed(2)}`;
  }
  return `${d}Z`;
})();

const TICK = 'M18.5 28.5l6.5 6.5 12.5-14';
const RUPEE = 'M22.5 20.5h11M22.5 25h11M22.5 20.5h3.5a4.5 4.5 0 0 1 0 9h-3.5l8 8';
/** A ring that turns back on itself, with its arrow head: the money comes back. */
const BACK_RING = 'M28 11.5A16.5 16.5 0 1 0 41.5 18.5';
const BACK_HEAD = 'M25 7.2l5.2 4.3-5.2 4.3';

interface SealProps {
  /** `paid`: only when the server says the money is paid. `back`: the promise that the full amount comes back. */
  kind: 'paid' | 'back';
  /** The painted words beside the seal, in English: "Paid". Left out when the line under it says it all. */
  words?: string;
  /** One plain line under the words. */
  line?: string | null;
  /** The words painted big: the head of a result ("Paid ₹499"). They must already be in the app's language. */
  big?: boolean;
  testID?: string;
  children?: ReactNode;
}

/**
 * A flat round seal with its words beside it, never on the curve, so that all six languages fit. At most one on a page,
 * and only when it is true.
 */
export function Seal({ kind, words, line, big = false, testID, children }: SealProps) {
  const dark = useDark();
  const ground = dark ? C.white : kind === 'paid' ? C.green : C.navy;
  const ink = dark ? (kind === 'paid' ? C.green : C.navy) : C.white;
  return (
    <View style={st.seal} testID={testID}>
      <View style={st.turn} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Svg width={56} height={56} viewBox="0 0 56 56">
          <Path d={EDGE} fill={ground} />
          {kind === 'paid' ? (
            <>
              <Circle cx={28} cy={28} r={19} stroke={ink} strokeWidth={1.5} fill="none" />
              <Path d={TICK} stroke={ink} strokeWidth={4} strokeLinecap="square" strokeLinejoin="miter" fill="none" />
            </>
          ) : (
            <>
              <Path d={BACK_RING} stroke={ink} strokeWidth={1.8} fill="none" />
              <Path d={BACK_HEAD} stroke={ink} strokeWidth={1.8} strokeLinejoin="miter" fill="none" />
              <Path d={RUPEE} stroke={ink} strokeWidth={2.6} strokeLinecap="square" strokeLinejoin="miter" fill="none" />
            </>
          )}
        </Svg>
      </View>
      <Col grow gap={2}>
        {!words ? null : big ? <Name size={46} room={210} header>{words}</Name> : <Label color={dark ? C.white : kind === 'paid' ? C.green : C.navy} style={st.sealWords}>{words}</Label>}
        {line ? <Txt v="tiny">{line}</Txt> : null}
        {children}
      </Col>
    </View>
  );
}

/** A numbered head of a page with steps: "1 Pick the interview time". */
export function NumHead({ n, children, testID }: { n: number; children: string; testID?: string }) {
  return (
    <View style={st.head}>
      <View style={st.disc}>
        <Txt v="lbl" color={C.white} style={{ lineHeight: 20 }}>{String(n)}</Txt>
      </View>
      <Txt v="h2" style={{ flex: 1 }} accessibilityRole="header" testID={testID}>{children}</Txt>
    </View>
  );
}

/** One of several things on a page, under a navy line: no frame around it. */
export function Part({ line = true, gap = 10, testID, children }: { line?: boolean; gap?: number; testID?: string; children?: ReactNode }) {
  return <View style={[{ gap }, line ? st.part : null]} testID={testID}>{children}</View>;
}

interface SayingProps {
  pill?: string | null;
  tone?: Tone;
  /** The sentence painted big, in English (it is translated here). */
  title: string;
  /** The words of the title when they are already in the app's language or typed by a person. */
  asIs?: boolean;
  line?: string | null;
  testID?: string;
  titleID?: string;
  children?: ReactNode;
}

/** The navy plate that says where something stands: a result, a wait, the one thing that needs an answer. */
export function Saying({ pill, tone = 'orange', title, line, testID, titleID, children }: SayingProps) {
  return (
    <Hero gap={8} testID={testID}>
      {pill ? <Pill tone={tone}>{pill}</Pill> : null}
      <SayingTitle testID={titleID}>{title}</SayingTitle>
      {line ? <Txt v="hs">{line}</Txt> : null}
      {children}
    </Hero>
  );
}

/** A sentence painted on a plate: big for a few words, smaller for a long one. */
export function SayingTitle({ children, testID }: { children: string; testID?: string }) {
  return (
    <View testID={testID}>
      <Name size={children.length > 26 ? 46 : 40} header>{children}</Name>
    </View>
  );
}

/**
 * The head of a result page: a navy plate with the sentence painted on it. `paid` adds the seal, so it is given only when
 * the server says that the money is paid.
 */
export function ResultHead({ title, body, paid = false, testID }: { title: string; body?: string | null; paid?: boolean; testID?: string; tone?: string; d?: string }) {
  return (
    <Hero gap={8} testID={testID}>
      {paid ? <Seal kind="paid" words={t2(title)} big /> : <SayingTitle>{t2(title)}</SayingTitle>}
      {body ? <Txt v="hs">{body}</Txt> : null}
    </Hero>
  );
}

/** Numbered lines under a head: how something works, or what a fee pays for. */
export function Numbered({ title, lead, items, testID }: { title: string; lead?: string; items: readonly { title: string; body: string }[]; testID?: string }) {
  return (
    <Part testID={testID}>
      <Txt v="h2" accessibilityRole="header">{title}</Txt>
      {lead ? <Txt v="small" muted>{lead}</Txt> : null}
      {items.map((item, i) => (
        <Row key={item.title} gap={12} align="flex-start">
          <View style={st.disc}>
            <Txt v="lbl" color={C.white} style={{ lineHeight: 20 }}>{String(i + 1)}</Txt>
          </View>
          <Col grow gap={2}>
            <Txt w={700}>{item.title}</Txt>
            <Txt v="tiny" muted>{item.body}</Txt>
          </Col>
        </Row>
      ))}
    </Part>
  );
}

/** The registered company, only when the server names it with its number or office. */
export function CompanyHead() {
  const company = useCompany();
  if (!company.cin && !company.registeredOffice) return null;
  return (
    <Col gap={2}>
      <Txt v="tiny" muted>{[t2('Paying to'), company.cin ? t2('Registered company') : null].filter(Boolean).join(' · ')}</Txt>
      <Txt w={700}>{asTyped(company.legalName)}</Txt>
      <Txt v="tiny" muted>{[company.cin ? `CIN ${company.cin}` : null, company.registeredOffice].filter(Boolean).join(' · ')}</Txt>
    </Col>
  );
}

/** What the money is for, where it stands and the amount painted big; the company it goes to under it. No frame. */
export function PayingTo({ title, sub, amount, pill, tone, testID, children }: { title: string; sub?: string; amount: string | null; pill: string | null; tone: Tone; testID?: string; children?: ReactNode }) {
  return (
    <View style={{ gap: 10 }} testID={testID}>
      <View style={{ gap: 2 }}>
        <Row wrap gap={8} style={{ justifyContent: 'space-between' }}>
          <Txt v="h2" style={{ flexShrink: 1 }}>{title}</Txt>
          {pill ? <Pill tone={tone}>{pill}</Pill> : null}
        </Row>
        {sub ? <Txt v="tiny" muted>{sub}</Txt> : null}
        {amount ? <Name size={64}>{amount}</Name> : null}
      </View>
      {children}
      <CompanyHead />
    </View>
  );
}

const st = StyleSheet.create({
  seal: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  turn: { transform: [{ rotate: '-9deg' }] },
  sealWords: { fontSize: 19, lineHeight: 23 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 32, marginTop: 4 },
  disc: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center' },
  part: { borderTopWidth: 2, borderTopColor: C.navy, paddingTop: 12 },
});
