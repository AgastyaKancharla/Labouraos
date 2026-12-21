import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import { MyScorecard } from '../../../scorecards/Scorecards';

/**
 * My targets — the call agent's scorecard (owner, 21 Dec 2026: "the new metrics and target — update them in whole
 * software"): the 10 metrics against the targets of his probation week (or the month after probation), points, the
 * weeks of probation, the pass status and the team ranking by points. It replaces the old month cards (candidates
 * activated, vacancies captured, refund rate) and the placements leaderboard, which read the old monthly targets that
 * call agents no longer have. Worked out from records; nothing is typed here. Counts and points only, never rupees.
 */
export default function MyTargets() {
  const t = useT();
  return (
    <div className="lb-page lb-ca">
      <TopBar icon="targets" iconTone="gold" title={t('screen.CA11-Targets')} subtitle="Your scorecard: the targets for your week (set by the CEO), what you have done and your points." />
      <MyScorecard />
    </div>
  );
}
