import { qualityWords as w } from '../../../../i18n/homeTeam';
import { formatDateTimeIST } from '../../../../lib/format/date';
import { count, sumLine } from './format';
import { CheckLine, HomeSection, periodDaysLabel, ScrollBox } from './HomeShell';
import { Loaded } from './Loaded';
import type { HomeSectionProps } from './types';
import { useHomeQuery } from './useHomeQuery';
import './team.css';

export interface QualityAnswer {
  calls: { answered: number; withRecording: number; checked: number; target: number; targetPerAgent: number; agents: number; averageScore: number | null; criticalFails: number };
  flags: { count: number; byKind: { kind: string; count: number }[] };
  messages: { days: number; failed: number; byCode: { code: string; count: number }[]; missedCallAmongMetaLimit: number; consentLinksAmongMetaLimit: number; notApprovedTemplates: string[]; stoppedBySwitch: number };
  bankStatementUploadedAt: string | null;
  switches: { key: string; label: string; value: string; default: string; changedAt: string | null }[];
}

const Line = ({ label, value }: { label: string; value: string }) => (
  <div className="h-row">
    <span>{label}</span>
    <b>{value}</b>
  </div>
);

/** The switches he has set, those away from their default, and "Links as chat only" (on by default) always. */
export const shownSwitches = (switches: QualityAnswer['switches']) => switches.filter((s) => s.changedAt !== null || s.value !== s.default || s.key === 'link_chat_only');

export function Section8Quality({ period }: HomeSectionProps) {
  const query = useHomeQuery<QualityAnswer>('quality', period);
  return (
    <HomeSection n={8} title={w.title} description={w.description}>
      <Loaded query={query}>
        {(d) => {
          const switches = shownSwitches(d.switches);
          return (
            <>
              <div className="h-tiles">
                <div className="h-tile">
                  <div className="h-lab">{w.calls}</div>
                  <div className="h-big" data-testid="quality-checked">
                    {count(d.calls.checked)}
                  </div>
                  <div className="h-sub">
                    {w.checked} · {periodDaysLabel(period)}
                  </div>
                  <Line label={w.answered} value={count(d.calls.answered)} />
                  <Line label={w.recorded} value={count(d.calls.withRecording)} />
                  <Line label={w.checkedBy} value={count(d.calls.checked)} />
                  <Line label={w.target} value={count(d.calls.target)} />
                  <div className="h-sub">{w.targetSub(d.calls.targetPerAgent, d.calls.agents)}</div>
                  <Line label={w.average} value={d.calls.averageScore === null ? '–' : String(d.calls.averageScore)} />
                  <Line label={w.critical} value={count(d.calls.criticalFails)} />
                </div>
                <div className="h-tile">
                  <div className="h-lab">{w.flags}</div>
                  <div className="h-big" data-testid="quality-flags">
                    {count(d.flags.count)}
                  </div>
                  <div className="h-sub">{w.flagsSub}</div>
                  <ScrollBox height={120} label={w.flags}>
                    {d.flags.byKind.map((f) => (
                      <Line key={f.kind} label={w.flagKinds[f.kind] ?? f.kind.replace(/_/g, ' ')} value={count(f.count)} />
                    ))}
                  </ScrollBox>
                  {d.flags.count > 0 && <CheckLine testId="quality-flags-check">{sumLine(d.flags.byKind.map((f) => f.count), d.flags.count)}</CheckLine>}
                </div>
                <div className="h-tile">
                  <div className="h-lab">{w.failed}</div>
                  <div className="h-big" data-testid="quality-failed">
                    {count(d.messages.failed)}
                  </div>
                  <div className="h-sub">{w.failedSub(d.messages.days)}</div>
                  <ScrollBox height={120} label={w.failed}>
                    {d.messages.byCode.map((m) => (
                      <div key={m.code}>
                        <Line label={w.errors[m.code] ?? m.code} value={count(m.count)} />
                        {m.code === '131048' && d.messages.missedCallAmongMetaLimit > 0 && <div className="h-sub">{w.missedCallOnes(count(d.messages.missedCallAmongMetaLimit))}</div>}
                        {m.code === '132001' && d.messages.notApprovedTemplates.length > 0 && <div className="h-sub">{d.messages.notApprovedTemplates.join(', ')}</div>}
                      </div>
                    ))}
                  </ScrollBox>
                  {d.messages.failed > 0 && <CheckLine testId="quality-failed-check">{sumLine(d.messages.byCode.map((m) => m.count), d.messages.failed)}</CheckLine>}
                  <div className="h-sub">
                    {w.stopped} <b>{count(d.messages.stoppedBySwitch)}</b>
                  </div>
                </div>
                <div className="h-tile">
                  <div className="h-lab">{w.switches}</div>
                  <div className="h-big">{count(switches.length)}</div>
                  <div className="h-sub">{w.switchesSub}</div>
                  <ScrollBox height={120} label={w.switches}>
                    {switches.map((s) => (
                      <Line key={s.key} label={w.switchNames[s.key] ?? s.label} value={s.value === 'on' || s.value === 'off' ? s.value.toUpperCase() : s.value} />
                    ))}
                  </ScrollBox>
                  <div className="h-sub">{d.bankStatementUploadedAt ? w.bankLast(formatDateTimeIST(d.bankStatementUploadedAt)) : w.bankNone}</div>
                </div>
              </div>
              {d.messages.byCode.some((m) => m.code === '131048') && (
                <div className="h-note" data-testid="quality-meta-note">
                  <b>{w.noteTitle}</b> {w.note(d.messages.consentLinksAmongMetaLimit)}
                </div>
              )}
            </>
          );
        }}
      </Loaded>
    </HomeSection>
  );
}
