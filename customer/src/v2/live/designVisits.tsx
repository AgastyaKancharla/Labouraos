import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Journey, JourneyEntry } from '@/api/types';
import { asTyped, t2 } from '../i18n';
import { formatDayIst, formatTimeIst } from '../i18n/format';
import { useNav } from '../nav';
import { Board, BoardTop, Label, Name, Word } from '../board';
import { useDark } from '../ink';
import { Between, Btn, C, Col, Icon, Pill, Row, Tile, Txt, ic, tileFg, type Tone } from '../ui';
import { RealMap, type MapPoint } from './RealMap';
import { OFFER_STEPS, WAITING_STEPS, detailsOf, jobLine, leftWords, progressOf, resultDue, statusOf, subLine, type Waiting } from './journeyParts';

/**
 * The pieces of the interview pages (J5Requests, J6Interview, J7MyJobs, B5Hiring) that several connected screens draw:
 * the board of a fixed interview, the day, the four-part progress, one interview as a row, the place with its map, and
 * the empty page. They only draw what they are given: a value the server did not send leaves its piece out.
 */

/** The shop front (24 x 24). */
export const SHOP = 'M3 9l1.5-5h15L21 9M4 9v11h16V9M3 9h18M10 20v-5h4v5';

/** An icon in front of a row of a list. */
export function RowIcon({ tone, d }: { tone: Tone; d: string }) {
  return (
    <Tile small tone={tone}>
      <Icon d={d} size={20} color={tileFg(tone)} sw={2} />
    </Tile>
  );
}

/** The icon at the start of a block of words. */
export function BigTile({ tone = 'blue', d = SHOP }: { tone?: Tone; d?: string }) {
  return (
    <Tile tone={tone} size={40}>
      <Icon d={d} size={28} color={tileFg(tone)} sw={2} />
    </Tile>
  );
}

/** The day of an interview: the number painted big, the weekday over it and the month under it. `hero` = on a board or a plate. */
export function DateBox({ iso, hero = false }: { iso: string; hero?: boolean }) {
  const day = formatDayIst(iso);
  const [week = '', number = '', month = ''] = day.split(' ');
  const ink = hero ? C.white : C.navy;
  return (
    <View style={styles.date} accessible accessibilityLabel={day}>
      <Txt v="cap" w={700} center color={ink}>{asTyped(week)}</Txt>
      <Word plain size={40} room={64} color={ink} style={{ textAlign: 'center' }}>{asTyped(number)}</Word>
      <Txt v="cap" w={700} center color={ink}>{asTyped(month)}</Txt>
    </View>
  );
}

/** The board of a fixed interview: its day on the top line, its time painted big, and how long until it starts. */
export function VisitHero({ startsAt, kind, what, now, testID, children }: { startsAt: string | null; kind: string | null; /** The work it is for, under the time. */ what?: string | null; now: number; testID?: string; children?: ReactNode }) {
  const left = leftWords(startsAt, now);
  const line = !startsAt ? null : left ? t2('Starts {left}', { left }) : t2('The interview time has come.');
  return (
    <Board testID={testID}>
      <BoardTop label={startsAt ? 'Interview fixed' : 'Interview'} right={startsAt ? <Label>{formatDayIst(startsAt)}</Label> : undefined} />
      <Word size={startsAt ? 76 : 40} style={{ marginTop: 6 }}>{startsAt ? formatTimeIst(startsAt) : t2('The time is not fixed yet')}</Word>
      {what ? <Txt v="h2" style={{ marginTop: 4 }}>{what}</Txt> : null}
      {line || kind ? <Txt w={600} style={{ marginTop: 4 }}>{[line, kind].filter(Boolean).join(' · ')}</Txt> : null}
      {children}
    </Board>
  );
}

/** The four parts of one interview: done ones blue, the present one gold with a navy line, the rest pale. Each is as wide as its word needs. */
export function StepBars({ names, done, ended = false }: { names: readonly string[]; done: number; ended?: boolean }) {
  return (
    <Row gap={6} align="flex-start">
      {names.map((name, i) => {
        const present = i === done && !ended;
        return (
          <Col key={name} gap={4} style={styles.step}>
            <View style={[styles.stepBar, i < done ? { backgroundColor: C.blue } : present ? styles.stepNow : null]} />
            <Txt v="cap" w={i < done || present ? 700 : 500} muted={!(i < done || present)}>{name}</Txt>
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
  /** It is over: a smaller name. */
  quiet?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** One interview as My jobs and Interviews list it: a row under a navy line, the job painted, where it stands as a tag. */
export function VisitCard({ pill, tone, when, title, sub, steps, notes = [], hit = false, quiet = false, onPress, testID }: VisitCardProps) {
  const inside = (
    <>
      <Between style={{ flexWrap: 'wrap' }}>
        <Pill tone={tone}>{pill}</Pill>
        {when ? <Txt v="tiny" muted>{when}</Txt> : null}
      </Between>
      <Row gap={8} style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Name size={quiet ? 26 : 34}>{title}</Name>
        </View>
        {onPress ? <Icon d={ic.chev} size={20} sw={2.6} /> : null}
      </Row>
      {sub ? <Txt v="small" muted>{sub}</Txt> : null}
      {steps ? <StepBars names={steps.names} done={steps.done} ended={steps.ended} /> : null}
      {notes.map((line) => (
        <Txt key={line} v="small" w={600}>{line}</Txt>
      ))}
      {hit ? <Txt v="small" w={700} color={C.redText}>This counted as a warning.</Txt> : null}
    </>
  );
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" style={styles.visit} testID={testID}>{inside}</Pressable>
  ) : (
    <View style={styles.visit} testID={testID}>{inside}</View>
  );
}

/** One step of the server's journey as a row. `accepted`: an offer the person already said yes to. */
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
      steps={steps ? { names: steps.done < 2 ? WAITING_STEPS : OFFER_STEPS, ...steps } : null}
      notes={[...detailsOf(e, running), ...(accepted ? ['The details of the business are on their way.'] : [])]}
      hit={e.hit}
      quiet={quiet}
      onPress={onPress}
      testID={testID}
    />
  );
}

/** "Job ...... Cook", "Salary ...... ₹17,000 a month": the facts of an offer or an interview as lines of a rate list. */
export function FactRows({ rows }: { rows: readonly { k: string; v: string | null; pay?: boolean }[] }) {
  const dark = useDark();
  const shown = rows.filter((row): row is { k: string; v: string; pay?: boolean } => !!row.v);
  if (shown.length === 0) return null;
  return (
    <View>
      {shown.map((row) => {
        // A long answer (a day and a time, a pay range) goes under its name when the line has no room for both.
        const long = t2(row.v).length > 14;
        return (
          <View key={row.k} style={[styles.fact, long ? { flexWrap: 'wrap' } : null]}>
            <Txt v="small" muted>{row.k}</Txt>
            <View style={[styles.dots, dark ? { borderColor: C.onHero } : null]} />
            <Txt v={long ? 'body' : 'money'} w={long ? 700 : undefined} style={{ textAlign: 'right', flexShrink: 1 }}>{row.v}</Txt>
          </View>
        );
      })}
    </View>
  );
}

interface PlaceProps {
  name: string;
  address: string | null;
  contact?: string | null;
  /** The place on the map, when the server sent it. */
  pin: MapPoint | null;
  onDirections?: () => void;
  directionsID?: string;
  /** Directions is the page's one gold button. */
  main?: boolean;
  /** Next to Directions. */
  beside?: ReactNode;
}

/** Where the interview is. The map shows only for a real place on the map; it says nothing about distance. */
export function PlaceBlock({ name, address, contact, pin, onDirections, directionsID, main = false, beside }: PlaceProps) {
  const dark = useDark();
  return (
    <Col gap={8}>
      <Name size={34}>{name}</Name>
      {address ? <Txt>{asTyped(address)}</Txt> : null}
      {contact ? (
        <Row gap={6} wrap>
          <Txt muted>Ask for</Txt>
          <Txt w={700}>{asTyped(contact)}</Txt>
        </Row>
      ) : null}
      {pin ? (
        <View style={[styles.map, dark ? { borderColor: C.white } : null]}>
          <RealMap at={pin} height={170} label={t2('Map of {area}', { area: name })} />
        </View>
      ) : null}
      {onDirections ? <Btn label="Directions" variant={main ? 'primary' : 'line'} d={ic.pin} onPress={onDirections} testID={directionsID} /> : null}
      {beside}
    </Col>
  );
}

/** A page with no interview on it: what will show there, and the photo and ID check that can be done meanwhile. */
export function EmptyVisits({ waiting, title, body, testID, children }: { waiting: Waiting; title?: string; body?: string; testID: string; children?: ReactNode }) {
  const nav = useNav();
  return (
    <>
      <Col gap={6} style={{ paddingVertical: 8 }} testID={testID}>
        {waiting.paused ? <Pill tone="red">Paused</Pill> : null}
        <Txt v="title" size={24}>{waiting.paused ? waiting.title : (title ?? waiting.title)}</Txt>
        <Txt muted>{waiting.paused ? waiting.body : (body ?? waiting.body)}</Txt>
        {children}
      </Col>
      {waiting.checks ? (
        <Pressable onPress={() => nav.go('J9Verify')} accessibilityRole="button" style={styles.checks} testID={`${testID}-checks`}>
          <Col grow gap={2}>
            <Txt w={700}>{waiting.checks}</Txt>
            <Txt v="tiny" muted>Finish it now and be ready for your first interview</Txt>
          </Col>
          <Icon d={ic.chev} size={20} sw={2.6} />
        </Pressable>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  date: { minWidth: 60, alignItems: 'center' },
  step: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto' },
  stepBar: { height: 6, backgroundColor: C.unlit },
  stepNow: { backgroundColor: C.gold, borderWidth: 1.5, borderColor: C.navy },
  checks: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10, borderTopWidth: 2, borderTopColor: C.navy },
  fact: { flexDirection: 'row', alignItems: 'center', columnGap: 10, minHeight: 44, paddingVertical: 4 },
  dots: { flex: 1, minWidth: 24, height: 0, borderBottomWidth: 2, borderStyle: 'dotted', borderColor: C.dots },
  visit: { borderTopWidth: 2, borderTopColor: C.navy, paddingTop: 12, gap: 6 },
  map: { borderWidth: 2, borderColor: C.navy, borderRadius: 3, overflow: 'hidden' },
});
