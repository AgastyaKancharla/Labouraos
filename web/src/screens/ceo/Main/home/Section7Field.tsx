import { fieldWords as w } from '../../../../i18n/homeTeam';
import { formatDayMonthIST } from '../../../../lib/format/date';
import { count, sumLine } from './format';
import { CheckLine, HomeSection, periodDaysLabel, ScrollBox } from './HomeShell';
import { Loaded } from './Loaded';
import type { HomeSectionProps } from './types';
import { useHomeQuery } from './useHomeQuery';
import './team.css';

export interface FieldAnswer {
  agents: { active: number; switchedOff: { code: string; name: string; at: string | null }[] };
  visits: { count: number; allDays: number; byOutcome: Record<keyof typeof w.outcomes, number> };
  shopsWithoutAgent: { count: number; byAgent: { name: string; shops: number }[] };
  visitsToCheck: { count: number; visitShort: number; visitFarFromPin: number };
  nobodyGoingBack: number;
}

const Line = ({ label, value }: { label: string; value: number }) => (
  <div className="h-row">
    <span>{label}</span>
    <b>{count(value)}</b>
  </div>
);

export function Section7Field({ period }: HomeSectionProps) {
  const query = useHomeQuery<FieldAnswer>('field', period);
  return (
    <HomeSection n={7} title={w.title} description={w.description}>
      <Loaded query={query}>
        {(d) => {
          const off = new Map<string, string[]>();
          for (const a of d.agents.switchedOff) {
            const day = a.at ? formatDayMonthIST(a.at) : '–';
            off.set(day, [...(off.get(day) ?? []), a.name]);
          }
          const outcomes = Object.entries(w.outcomes).map(([key, label]) => ({ label, value: d.visits.byOutcome[key as keyof typeof w.outcomes] }));
          const shownOutcomes = outcomes.filter((o) => o.value > 0);
          const flags = [
            { label: w.visitShort, value: d.visitsToCheck.visitShort },
            { label: w.visitFar, value: d.visitsToCheck.visitFarFromPin },
          ];
          return (
            <>
              <div className="h-tiles">
                <div className="h-tile">
                  <div className="h-lab">{w.working}</div>
                  <div className={d.agents.active ? 'h-big' : 'h-big h-red'} data-testid="field-active">
                    {count(d.agents.active)}
                  </div>
                  <div className="h-sub">{w.rightNow}</div>
                  <Line label={w.activeAgents} value={d.agents.active} />
                  <ScrollBox height={120} label={w.working}>
                    {[...off].map(([day, names]) => (
                      <div key={day}>
                        <Line label={w.switchedOff(day)} value={names.length} />
                        <div className="h-sub">{names.join(', ')}</div>
                      </div>
                    ))}
                  </ScrollBox>
                  {d.agents.active === 0 && <div className="h-sub">{w.nobody}</div>}
                </div>
                <div className="h-tile">
                  <div className="h-lab">{w.visits}</div>
                  <div className="h-big" data-testid="field-visits">
                    {count(d.visits.count)}
                  </div>
                  <div className="h-sub">
                    {periodDaysLabel(period)} · {w.allDays(count(d.visits.allDays))}
                  </div>
                  <ScrollBox height={120} label={w.visits}>
                    {outcomes.map((o) => (
                      <Line key={o.label} label={o.label} value={o.value} />
                    ))}
                  </ScrollBox>
                  {shownOutcomes.length > 0 && <CheckLine testId="field-visits-check">{sumLine(shownOutcomes.map((o) => o.value), d.visits.count)}</CheckLine>}
                </div>
                <div className="h-tile">
                  <div className="h-lab">{w.orphaned}</div>
                  <div className="h-big">{count(d.shopsWithoutAgent.count)}</div>
                  <div className="h-sub">{w.orphanedSub}</div>
                  <ScrollBox height={120} label={w.orphaned}>
                    {d.shopsWithoutAgent.byAgent.map((a) => (
                      <Line key={a.name} label={w.theirShops(a.name)} value={a.shops} />
                    ))}
                  </ScrollBox>
                  {d.shopsWithoutAgent.count > 0 && (
                    <>
                      <CheckLine testId="field-shops-check">{sumLine(d.shopsWithoutAgent.byAgent.map((a) => a.shops), d.shopsWithoutAgent.count)}</CheckLine>
                      <b style={{ fontSize: 13 }}>{w.give(d.shopsWithoutAgent.count)}</b>
                    </>
                  )}
                </div>
                <div className="h-tile">
                  <div className="h-lab">{w.checks}</div>
                  <div className="h-big">{count(d.visitsToCheck.count)}</div>
                  <div className="h-sub">{w.flagsOpen}</div>
                  {flags.map((f) => (
                    <Line key={f.label} label={f.label} value={f.value} />
                  ))}
                  <CheckLine testId="field-flags-check">{sumLine(flags.map((f) => f.value), d.visitsToCheck.count)}</CheckLine>
                </div>
              </div>
              {d.nobodyGoingBack > 0 && (
                <div className="h-note" data-testid="field-going-back">
                  <b>{w.goingBackLead}</b>
                  {w.goingBack(count(d.nobodyGoingBack))}
                </div>
              )}
            </>
          );
        }}
      </Loaded>
    </HomeSection>
  );
}
