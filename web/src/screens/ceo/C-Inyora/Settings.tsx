import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { inyoraTab } from '../../../i18n/inyora';
import { isInyoraSwitch, SwitchLine, useSwitches } from '../C-System/Switches';
import { PracticeChatCard } from './PracticeChat';

const w = inyoraTab.settings;
type Group = keyof typeof w.groups;
const GROUP_OF: Record<string, Group> = {
  sales_bot: 'main',
  sales_bot_people: 'main',
  sales_bot_waiting: 'who',
  sales_bot_follow_ups: 'who',
  sales_bot_cv: 'who',
  sales_bot_photos: 'money',
  sales_bot_reviews: 'learn',
  sales_bot_learning: 'learn',
};
const GROUPS: readonly Group[] = ['main', 'who', 'money', 'learn', 'other'];

/** Every switch whose key starts with `sales_bot`. A new one the server adds later lands under "More settings" by itself. */
export function Settings() {
  const list = useSwitches();
  const rows = (list.data?.switches ?? []).filter(isInyoraSwitch);
  return (
    <div className="lb-stack iny-settings">
      <p className="iny-text">{w.intro}</p>
      {list.isPending ? (
        <SkeletonCard height={300} />
      ) : !list.data ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <>
          {rows.length === 0 && <p className="iny-text">{w.none}</p>}
          {GROUPS.map((group) => {
            const inGroup = rows.filter((row) => (GROUP_OF[row.key] ?? 'other') === group);
            if (inGroup.length === 0) return null;
            return (
              <Card key={group} title={w.groups[group]}>
                {inGroup.map((row) => (
                  <SwitchLine key={row.key} row={row} />
                ))}
              </Card>
            );
          })}
        </>
      )}
      <PracticeChatCard />
    </div>
  );
}
