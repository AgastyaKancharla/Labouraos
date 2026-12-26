import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Journey, JourneyEntry } from '@/api/types';
import { asTyped, t2 } from '../i18n';
import { formatDayIst, formatTimeIst } from '../i18n/format';
import { useNav } from '../nav';
import { Between, Btn, C, Card, Col, Hero, Icon, Li, List, MapBox, Pill, Row, Tile, Txt, ic, tileFg, type Tone } from '../ui';
import { OFFER_STEPS, detailsOf, jobLine, leftWords, progressOf, resultDue, statusOf, subLine, type Waiting } from './journeyParts';

/**
 * The pieces of the design's interview pages (J5Requests, J6Interview, J7MyJobs, B5Hiring) that several connected screens
 * draw: the date box, the four-part progress, the card of one interview, the place with its map strip, and the empty page.
 * They only draw what they are given: a value the server did not send leaves its piece out.
 */

/** The shop front of the design (24 x 24). */
export const SHOP = 'M3 9l1.5-5h15L21 9M4 9v11h16V9M3 9h18M10 20v-5h4v5';

/** The design's dark text for a line under a card. */
const INK = '#24345A';
const STEP_NOW = '#8FB2E3';
const STEP_LATER = '#E2E7F3';

/** A tile with an icon, for a row of a list. */
export function RowIcon({ tone, d }: { tone: Tone; d: string }) {
  return (
    <Tile small tone={tone}>
      <Icon d={d} size={18} color={tileFg(tone)} sw={2} />
    </Tile>
  );
}

/** The big tile at the start of a card. */
export function BigTile({ tone = 'blue', d = SHOP }: { tone?: Tone; d?: string }) {
  return (
    <Tile tone={tone} size={52}>
      <Icon d={d} size={26} color={tileFg(tone)} sw={2} />
    </Tile>
  );
}

/** The day of an interview as a box: MON / 21 / Dec. `hero` = see-through on a blue card. */
export function DateBox({ iso, hero = false }: { iso: string; hero?: boolean }) {
  const day = formatDayIst(iso);
  const [week = '', number = '', month = ''] = day.split(' ');
  const soft = hero ? C.onHero : C.blue;
  return (
    <View style={[styles.date, { backgroundColor: hero ? 'rgba(255,255,255,0.16)' : C.blue100 }]} accessible accessibilityLabel={day}>
      <Txt v="cap" w={700} center color={soft}>{asTyped(week)}</Txt>
      <Txt v="big" size={28} center color={hero ? C.white : C.navy}>{asTyped(number)}</Txt>
      <Txt v="cap" w={600} center color={soft}>{asTyped(month)}</Txt>
    </View>
  );
}

/** The blue card with the day and time of an interview, and how long until it starts. */
export function VisitHero({ startsAt, kind, now, testID }: { startsAt: string | null; kind: string | null; now: number; testID?: string }) {
  const left = leftWords(startsAt, now);
  const line = !startsAt ? null : left ? t2('Starts {left}', { left }) : 'The interview time has come.';
  return (
    <View testID={testID}>
      <Hero gap={14} style={styles.heroRow}>
        {startsAt ? <DateBox iso={startsAt} hero /> : null}
        <Col grow gap={4}>
          <Txt v="big" size={24} color={C.white}>{startsAt ? formatTimeIst(startsAt) : 'The time is not fixed yet'}</Txt>
          {line ? <Txt v="hs">{line}</Txt> : null}
          {kind ? (
            <View style={{ marginTop: 4 }}>
              <Pill tone="white">{kind}</Pill>
            </View>
          ) : null}
        </Col>
      </Hero>
    </View>
  );
}

/** The four parts of one interview: done ones are blue, the present one light blue. Each is as wide as its word needs. */
export function StepBars({ names, done, ended = false }: { names: readonly string[]; done: number; ended?: boolean }) {
  return (
    <Row gap={4} align="flex-start">
      {names.map((name, i) => {
        const present = i === done && !ended;
        return (
          <Col key={name} gap={4} style={styles.step}>
            <View style={[styles.stepBar, { backgroundColor: i < done ? C.blue : present ? STEP_NOW : STEP_LATER }]} />
            <Txt v="cap" w={600} color={i < done || present ? C.blue : C.grey}>{name}</Txt>
          </Col>
        );
      })}
    </Row>
  );
}

interface VisitCardProps {
  pill: string;
  tone: Tone;
  /** The small date at the right. */
  when?: string | null;
  title: string;
  sub?: string | null;
  steps?: { names: readonly string[]; done: number; ended?: boolean } | null;
  notes?: readonly string[];
  /** This step counted as a warning. */
  hit?: boolean;
  /** It is over: the quiet card. */
  quiet?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** The card of one interview, as My jobs and Interviews draw it. */
export function VisitCard({ pill, tone, when, title, sub, steps, notes = [], hit = false, quiet = false, onPress, testID }: VisitCardProps) {
  return (
    <Card variant={quiet ? 'flat' : 'plain'} onPress={onPress} style={[styles.visit, { borderLeftColor: quiet ? C.blueLine : C.blue }]} testID={testID}>
      <Between style={{ flexWrap: 'wrap' }}>
        <Pill tone={tone}>{pill}</Pill>
        {when ? <Txt v="tiny" muted>{when}</Txt> : null}
      </Between>
      <Col gap={4}>
        <Txt v="title" size={quiet ? 17 : 20}>{title}</Txt>
        {sub ? <Txt v="small" muted>{sub}</Txt> : null}
      </Col>
      {steps ? <StepBars names={steps.names} done={steps.done} ended={steps.ended} /> : null}
      {notes.map((line) => (
        <Txt key={line} v="tiny" w={600} color={INK}>{line}</Txt>
      ))}
      {hit ? <Txt v="tiny" w={600} color={C.redText}>This counted as a warning.</Txt> : null}
    </Card>
  );
}

/** One step of the server's journey as a card. `accepted`: an offer the person already said yes to. */
export function JourneyCard({ e, now, running = null, accepted = false, quiet, onPress, testID }: { e: JourneyEntry; now: number; running?: Journey['guarantee']; accepted?: boolean; quiet?: boolean; onPress?: () => void; testID: string }) {
  const status: { label: string; tone: Tone } = accepted
    ? { label: 'You said yes', tone: 'green' }
    : e.kind === 'interview_booked' && resultDue(e, now)
      ? { label: 'Waiting for the result', tone: 'amber' }
      : statusOf(e);
  const steps = accepted ? { done: 2, ended: false } : progressOf(e);
  return (
    <VisitCard
      pill={status.label}
      tone={status.tone}
      when={formatDayIst(e.at)}
      title={jobLine(e)}
      sub={subLine(e)}
      steps={steps ? { names: OFFER_STEPS, ...steps } : null}
      notes={[...detailsOf(e, running), ...(accepted ? ['The details of the business are on their way.'] : [])]}
      hit={e.hit}
      quiet={quiet}
      onPress={onPress}
      testID={testID}
    />
  );
}

/** The rows "Job · Cook", "Salary · ₹17,000 a month" inside a card. `pay` is green. */
export function FactRows({ rows }: { rows: readonly { k: string; v: string | null; pay?: boolean }[] }) {
  const shown = rows.filter((row): row is { k: string; v: string; pay?: boolean } => !!row.v);
  if (shown.length === 0) return null;
  return (
    <List>
      {shown.map((row, i) => (
        <Li
          key={row.k}
          last={i === shown.length - 1}
          right={
            <Txt v="small" w={700} color={row.pay ? C.greenText : undefined} style={styles.factValue}>
              {row.v}
            </Txt>
          }
        >
          <Txt v="small" muted>{row.k}</Txt>
        </Li>
      ))}
    </List>
  );
}

interface PlaceProps {
  name: string;
  address: string | null;
  contact?: string | null;
  /** The server sent the place on the map. */
  pin: boolean;
  onDirections?: () => void;
  directionsID?: string;
  /** Next to Directions. */
  beside?: ReactNode;
}

/** Where the interview is. The map strip shows only for a real place on the map; it says nothing about distance. */
export function PlaceBlock({ name, address, contact, pin, onDirections, directionsID, beside }: PlaceProps) {
  return (
    <Col gap={8}>
      {pin && onDirections ? (
        <Pressable onPress={onDirections} accessibilityRole="button" accessibilityLabel={t2('Directions')}>
          <MapBox height={120} />
        </Pressable>
      ) : null}
      <Txt v="h2">{name}</Txt>
      {address ? <Txt v="small" muted>{asTyped(address)}</Txt> : null}
      {contact ? (
        <Row gap={6} wrap>
          <Txt v="small" muted>Ask for</Txt>
          <Txt v="small" w={700}>{asTyped(contact)}</Txt>
        </Row>
      ) : null}
      {onDirections || beside ? (
        <Row gap={8} align="stretch">
          {onDirections ? <Btn label="Directions" variant="sec2" size="sm" d={ic.pin} flex onPress={onDirections} testID={directionsID} /> : null}
          {beside}
        </Row>
      ) : null}
    </Col>
  );
}

/** A page with no interview on it: what will show there, and the photo and ID check that can be done meanwhile. */
export function EmptyVisits({ waiting, title, body, testID, children }: { waiting: Waiting; title?: string; body?: string; testID: string; children?: ReactNode }) {
  const nav = useNav();
  return (
    <>
      <Card gap={14} testID={testID}>
        <Row gap={12} align="flex-start">
          <BigTile tone={waiting.paused ? 'amber' : 'blue'} d={waiting.paused ? ic.pause : ic.cal} />
          <Col grow gap={4}>
            <Txt v="title">{waiting.paused ? waiting.title : (title ?? waiting.title)}</Txt>
            <Txt v="small" muted>{waiting.paused ? waiting.body : (body ?? waiting.body)}</Txt>
          </Col>
        </Row>
        {children}
      </Card>
      {waiting.checks ? (
        <Card variant="soft" row onPress={() => nav.go('J9Verify')} testID={`${testID}-checks`}>
          <Tile tone="green">
            <Icon d={ic.shield} size={22} color={tileFg('green')} sw={2} />
          </Tile>
          <Col grow gap={2}>
            <Txt v="small" w={700}>{waiting.checks}</Txt>
            <Txt v="small" muted>Finish it now and be ready for your first interview</Txt>
          </Col>
          <Icon d={ic.chev} size={18} color="#7385A8" sw={2.4} />
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  heroRow: { flexDirection: 'row', alignItems: 'center' },
  date: { minWidth: 78, minHeight: 82, borderRadius: 18, paddingVertical: 6, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  step: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto' },
  stepBar: { height: 6, borderRadius: 3 },
  visit: { borderLeftWidth: 6 },
  factValue: { flexShrink: 1, textAlign: 'right', maxWidth: '65%' },
});
