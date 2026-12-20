import { useState } from 'react';
import { Button } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { useHome, type WorkCategory } from './api';
import { PersonRow } from './PersonRow';

const FILTERS: Array<{ key: 'all' | Exclude<WorkCategory, 'priority'>; label: MessageKey }> = [
  { key: 'all', label: 'ca.filter.all' },
  { key: 'callbacks', label: 'ca.filter.callbacks' },
  { key: 'follow_ups', label: 'ca.filter.followUps' },
  { key: 'offers', label: 'ca.filter.offers' },
  { key: 'new_leads', label: 'ca.filter.newLeads' },
  { key: 'app_signups', label: 'ca.filter.appSignups' },
];

/** "My work today" beside a profile or call (CA04, CA05 designs). Hidden on phones. */
export function WorkListAside({ currentId }: { currentId?: string }) {
  const t = useT();
  const home = useHome();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('all');
  const data = home.data;
  if (!data) return <aside className="lb-ca-aside" aria-hidden="true" />;
  const items = data.work.items.filter((i) => filter === 'all' || i.category === filter).slice(0, 12);
  return (
    <aside className="lb-ca-aside" aria-labelledby="ca-aside-work">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h2 className="h2" id="ca-aside-work">{t('ca.work.title')}</h2>
        <span className="tag lb-ca-todo">{t('ca.work.toDo', { count: data.work.counts.all })}</span>
      </div>
      <div role="group" aria-label={t('ca.work.filters')} style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            className={`tag ${filter === f.key ? 'tb' : 'tn'} lb-ca-chip`}
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
          >
            {t(f.label, { count: data.work.counts[f.key] })}
          </button>
        ))}
      </div>
      {items.map((item) => (
        <div key={item.key} className={item.subjectId === currentId ? 'lb-ca-current' : undefined}>
          <PersonRow item={item} />
        </div>
      ))}
      {items.length === 0 && <p className="sub">{t('ca.work.emptyFilter')}</p>}
    </aside>
  );
}

/**
 * Owner, 20 Dec 2026 (profile layout): the permanent "My work today" column is gone from the profile so
 * the page uses the full width; this top-bar button opens the same list in a side drawer, so nothing is lost.
 */
export function MyWorkTodayButton({ currentId }: { currentId?: string }) {
  const t = useT();
  const home = useHome();
  const [open, setOpen] = useState(false);
  const count = home.data?.work.counts.all;
  return (
    <>
      <Button size="compact" onClick={() => setOpen(true)} aria-haspopup="dialog" data-testid="my-work-today">
        {count === undefined ? t('profile.work.openNoCount') : t('profile.work.open', { count })}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('profile.work.drawerTitle')} side width={420}>
        <WorkListAside currentId={currentId} />
      </Modal>
    </>
  );
}
