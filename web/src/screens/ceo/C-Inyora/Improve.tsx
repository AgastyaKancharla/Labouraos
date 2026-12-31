import { useEffect, useState } from 'react';
import { StatusPill, type StatusTone } from '../../../components/Badge';
import { Button, ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DayBars } from '../../../components/charts/DayBars';
import { StackedBars } from '../../../components/charts/StackedBars';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { inyoraEn, inyoraTab } from '../../../i18n/inyora';
import { formatDayMonthIST } from '../../../lib/format/date';
import type { Period } from '../../../lib/period';
import { useScreenPath } from '../../../portals/PortalContext';
import { useDownload } from '../../shared/lists/common';
import { CountsLine } from '../_kit/CountsLine';
import { useSwitches } from '../C-System/Switches';
import { Lessons } from './Lessons';
import { fill, fmt, useReviewReport, useReviews, type ReviewPick, type ReviewReport, type ReviewRow } from './data';

const w = inyoraTab.improve;
const PAGE = 30;
/** With fewer chats than this one more chat can turn the main finding round, and the page says so. */
const FEW = 10;
const MAX_FILE_DAYS = 31;
const EXAMPLES_FIRST = 2;
const OUTCOME_TONE: Record<string, StatusTone> = { registered_paid: 'good', registered_done_free: 'good', registered_link_open: 'info', talking: 'blue', with_team: 'warn' };

const reasonWord = (key: string) => w.reason[key] ?? key;
const doubtWord = (key: string) => w.doubt[key] ?? key;
const mistakeWord = (key: string) => w.mistakeKind[key] ?? key;
const WORD: Record<ReviewPick['by'], (key: string) => string> = { reason: reasonWord, doubt: doubtWord, mistake: mistakeWord };
/** A label inside a sentence: small first letter, no question mark. */
const inside = (label: string) => (label.charAt(0).toLowerCase() + label.slice(1)).replace(/\?$/, '');

type Pick = (only: string | null) => void;

/**
 * "What to improve" (owner, 29 Dec 2026: "we should save them so that we know we have the analysis and we can improve it"): what the
 * AI found in her finished chats, in one sentence first. What she taught herself from it stands on top (Lessons.tsx).
 */
export function Improve({ period, pick, onPick, onSettings }: { period: Period; pick: ReviewPick | null; onPick: Pick; onSettings: () => void }) {
  const q = useReviewReport(period);
  const switches = useSwitches();
  const value = (key: string) => switches.data?.switches.find((s) => s.key === key)?.value;
  // Learning reads the chats too, whatever the other switch says.
  const off = value('sales_bot_reviews') === 'off' && value('sales_bot_learning') !== 'on';
  const d = q.data;
  if (pick) return <PickedPeople pick={pick} period={period} onBack={() => onPick(null)} />;
  return (
    <div className="lb-stack">
      <Lessons onSettings={onSettings} />
      {off && (
        <Card title={w.offTitle}>
          <p className="iny-text">{d && d.reviewed > 0 ? w.offStill : w.offText}</p>
          <Button variant="primary" className="iny-tap" onClick={onSettings}>
            {w.offButton}
          </Button>
        </Card>
      )}
      {q.isPending ? (
        <SkeletonCard height={260} />
      ) : !d ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        (!off || d.reviewed > 0) && (
          <>
            <Main d={d} note={!off && value('sales_bot') === 'off' ? w.sheIsOff : null} />
            {d.reviewed > 0 && <Findings d={d} onPick={onPick} />}
          </>
        )
      )}
      <AllChats period={period} />
    </div>
  );
}

function Main({ d, note }: { d: ReviewReport; note: string | null }) {
  const lost = d.reasons.reduce((sum, r) => sum + r.count, 0);
  const [why, mistake] = [d.reasons[0], d.mistakes[0]];
  return (
    <Card title={w.title}>
      <div data-testid="improve-main">
        {d.talkedTo === 0 ? (
          <p className="iny-lead">{w.nobody}</p>
        ) : d.reviewed === 0 ? (
          <p className="iny-lead">{w.nothingYet}</p>
        ) : (
          <>
            <p className="iny-lead">{!why ? w.noReason : w.reasonThey[why.key] ? fill(w.main, { why: w.reasonThey[why.key], n: fmt(why.count), total: fmt(lost) }) : w.mainOther}</p>
            <p className="iny-lead">{mistake ? fill(mistake.count === 1 ? w.mainMistakeOne : w.mainMistake, { what: w.mistakeShe[mistake.kind] ?? inside(mistakeWord(mistake.kind)), n: fmt(mistake.count) }) : w.noMistake}</p>
          </>
        )}
        {d.talkedTo > 0 && (
          <div className="iny-money">
            <div className="iny-money__row">
              <span>{d.notReviewed > 0 ? w.notYet : ''}</span>
              <strong className="iny-nowrap" data-testid="improve-reviewed">{fill(w.reviewed, { n: fmt(d.reviewed), total: fmt(d.talkedTo) })}</strong>
            </div>
            <div className="track" aria-hidden="true">
              <div className="fill iny-fill" style={{ width: `${(d.reviewed / d.talkedTo) * 100}%` }} />
            </div>
          </div>
        )}
        {d.reviewed > 0 && d.reviewed < FEW && <p className="iny-text iny-gap">{w.few}</p>}
        {note && <p className="iny-text iny-gap">{note}</p>}
        <CountsLine>{w.counts}</CountsLine>
      </div>
    </Card>
  );
}

function Findings({ d, onPick }: { d: ReviewReport; onPick: Pick }) {
  const bars = (by: 'reason' | 'doubt', title: string, none: string, rows: { key: string; count: number }[]) => (
    <>
      {rows.length > 0 && <p className="iny-text">{w.tap}</p>}
      <div className="iny-bars" data-testid={`improve-${by}s`}>
        <StackedBars
          label={title}
          empty={none}
          totalName={w.people}
          parts={[{ name: w.people, tone: 'royal' }]}
          rows={rows.map((r) => ({ name: WORD[by](r.key), parts: [r.count], onClick: () => onPick(`${by}:${r.key}`) }))}
        />
      </div>
    </>
  );
  return (
    <>
      <div className="two-col">
        <Card title={w.reasonsTitle}>
          {bars('reason', w.reasonsTitle, w.reasonsNone, d.reasons)}
          <CountsLine>{w.reasonsCounts}</CountsLine>
        </Card>
        <Card title={w.doubtsTitle}>
          {bars('doubt', w.doubtsTitle, w.doubtsNone, d.doubts)}
          <CountsLine>{w.doubtsCounts}</CountsLine>
        </Card>
      </div>
      <Mistakes d={d} onPick={onPick} />
      <Suggestions d={d} />
      {d.days.length > 1 && <ByDay d={d} />}
    </>
  );
}

function OpenChat({ id, name }: { id: string; name: string | null }) {
  const to = useScreenPath();
  return (
    <ButtonLink to={`${to('CA18-WhatsApp')}?c=${id}`} aria-label={`${inyoraEn.open}: ${name ?? inyoraEn.noName}`}>
      {inyoraEn.open}
    </ButtonLink>
  );
}

function Mistakes({ d, onPick }: { d: ReviewReport; onPick: Pick }) {
  return (
    <Card title={w.mistakesTitle}>
      <div data-testid="improve-mistakes">
        {d.mistakes.length === 0 ? (
          <p className="iny-clear">{w.mistakesNone}</p>
        ) : (
          d.mistakes.map((m) => {
            const line = (e: (typeof m.examples)[number]) => (
              <li key={e.conversationId}>
                <div className="iny-rows__main">
                  {e.what}
                  <div className="ceo-sub">{e.name ?? inyoraEn.noName}</div>
                </div>
                <OpenChat id={e.conversationId} name={e.name} />
              </li>
            );
            return (
              <section key={m.kind} className="iny-mistake" data-testid={`improve-mistake-${m.kind}`}>
                <div className="iny-mistake__head">
                  <h3>{mistakeWord(m.kind)}</h3>
                  <strong>{m.count === 1 ? w.inOneChat : fill(w.inChats, { n: fmt(m.count) })}</strong>
                </div>
                <ul className="iny-rows">{m.examples.slice(0, EXAMPLES_FIRST).map(line)}</ul>
                {m.count > EXAMPLES_FIRST && (
                  <button type="button" className="ceo-linkbtn iny-more" aria-label={`${fill(w.seeAll, { n: fmt(m.count) })}: ${mistakeWord(m.kind)}`} onClick={() => onPick(`mistake:${m.kind}`)}>
                    {fill(w.seeAll, { n: fmt(m.count) })}
                  </button>
                )}
              </section>
            );
          })
        )}
        <CountsLine>{w.mistakesCounts}</CountsLine>
      </div>
    </Card>
  );
}

function Suggestions({ d }: { d: ReviewReport }) {
  return (
    <Card title={w.suggestionsTitle}>
      <div data-testid="improve-suggestions">
        <p className="iny-note">{w.suggestionsNote}</p>
        {d.suggestions.length === 0 ? (
          <p className="iny-text">{w.suggestionsNone}</p>
        ) : (
          <ol className="iny-rows iny-rows--numbered">
            {d.suggestions.map((s, i) => (
              <li key={s.text}>
                <span className="iny-step__no" aria-hidden="true">{i + 1}</span>
                <div className="iny-rows__main">
                  {s.text}
                  {s.count > 1 && <div className="ceo-sub">{fill(w.suggestionsMore, { n: fmt(s.count) })}</div>}
                </div>
                <OpenChat id={s.conversationId} name={s.name} />
              </li>
            ))}
          </ol>
        )}
        <CountsLine>{w.suggestionsCounts}</CountsLine>
      </div>
    </Card>
  );
}

/** A share, not a number of people: on a busy day more people register also when she does worse. */
function ByDay({ d }: { d: ReviewReport }) {
  const every = Math.max(1, Math.ceil(d.days.length / 5));
  const columns = d.days.map((day, i) => {
    const name = formatDayMonthIST(new Date(`${day.day}T12:00:00+05:30`));
    return { full: fill(w.dayOf, { day: name, registered: fmt(day.registered), talkedTo: fmt(day.talkedTo) }), short: (d.days.length - 1 - i) % every === 0 ? name : '' };
  });
  const values = d.days.map((day) => (day.talkedTo > 0 ? Math.round((day.registered / day.talkedTo) * 100) : 0));
  return (
    <Card title={w.daysTitle}>
      <div data-testid="improve-days" className="iny-bars iny-byday">
        <DayBars label={w.daysTitle} empty={w.daysNone} days={d.days.map((day) => day.day)} columns={columns} height={110} format={(v) => `${v}%`} series={[{ name: w.daysName, values, tone: 'royal', meaning: w.daysMeaning }]} />
      </div>
      <CountsLine>{w.daysMeaning}</CountsLine>
    </Card>
  );
}

function AllChats({ period }: { period: Period }) {
  const { busy, run } = useDownload('/sales-bot/reviews/download');
  const days = Math.round((Date.parse(period.to) - Date.parse(period.from)) / 86_400_000) + 1;
  const tooLong = days > MAX_FILE_DAYS;
  return (
    <Card title={w.fileTitle}>
      <p className="iny-text">{w.fileText}</p>
      <Button variant="primary" className="iny-tap" loading={busy} disabled={tooLong} onClick={() => void run({ from: period.from, to: period.to }, `inyora-chats-${period.from}-to-${period.to}.csv`)}>
        {w.fileButton}
      </Button>
      {tooLong && <p className="iny-text iny-gap">{w.fileTooLong}</p>}
    </Card>
  );
}

/** The people behind one line of the page: what was found in each chat, and the chat itself. */
function PickedPeople({ pick, period, onBack }: { pick: ReviewPick; period: Period; onBack: () => void }) {
  const q = useReviews(pick, period);
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [pick.by, pick.key, period.from, period.to]);
  const rows = q.data?.rows ?? [];
  const count = q.data?.count ?? 0;
  const title = { reason: w.reasonsTitle, doubt: w.doubtsTitle, mistake: w.mistakesTitle }[pick.by];
  return (
    <Card title={title}>
      <p className="iny-only">
        <span>{fill(w.listOnly, { what: inside(WORD[pick.by](pick.key)) })}</span>
        <button type="button" className="ceo-linkbtn" onClick={onBack}>
          {w.listBack}
        </button>
      </p>
      {q.isPending ? (
        <SkeletonCard height={200} />
      ) : !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} compact />
      ) : (
        <div data-testid="improve-people">
          <p className="iny-text" aria-live="polite">
            {count === 0 ? w.listNone : count > rows.length ? fill(w.listShown, { shown: fmt(rows.length), count: fmt(count) }) : count === 1 ? w.listOne : fill(w.listCount, { count: fmt(count) })}
          </p>
          <ul className="iny-people">
            {rows.slice(0, shown).map((r) => (
              <Reviewed key={r.conversationId} r={r} />
            ))}
          </ul>
          {rows.length > shown && <Button onClick={() => setShown(shown + PAGE)}>{fill(inyoraTab.people.more, { n: fmt(Math.min(PAGE, rows.length - shown)) })}</Button>}
        </div>
      )}
      <CountsLine>{w.counts}</CountsLine>
    </Card>
  );
}

function Reviewed({ r }: { r: ReviewRow }) {
  return (
    <li className="iny-person">
      <div className="iny-person__head">
        <div>
          <strong>{r.name ?? inyoraEn.noName}</strong> {r.code && <span className="ceo-sub">{r.code}</span>}
        </div>
        <StatusPill tone={OUTCOME_TONE[r.outcome] ?? 'muted'}>{w.outcome[r.outcome] ?? r.outcome}</StatusPill>
      </div>
      {r.summary && <div>{r.summary}</div>}
      {r.wanted && <div className="ceo-sub">{fill(w.wanted, { what: r.wanted })}</div>}
      {r.reason !== 'none' && <div className="ceo-sub">{fill(w.why, { what: inside(reasonWord(r.reason)) })}</div>}
      {r.doubts.length > 0 && <div className="ceo-sub">{fill(w.doubted, { what: r.doubts.map((d) => inside(doubtWord(d))).join(', ') })}</div>}
      {r.mistakes.map((m) => (
        <div key={`${m.kind}${m.what}`} className="iny-found">
          <strong>{`${w.mistake}:`}</strong> {m.what}
        </div>
      ))}
      {r.suggestion && <div className="iny-found iny-found--good">{fill(w.better, { what: r.suggestion })}</div>}
      <div className="iny-person__foot">
        <span className="iny-waits">{r.mood === 'upset' ? w.upset : ''}</span>
        <OpenChat id={r.conversationId} name={r.name} />
      </div>
    </li>
  );
}
