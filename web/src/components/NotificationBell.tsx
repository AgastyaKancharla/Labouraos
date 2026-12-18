import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../i18n/I18nProvider';
import type { DoneReason, NotificationItem } from '../portals/notifications';
import { UiIcon } from './Icon';

/** Three or more of the same kind in a tab fold into one row ("and 4 more like it"). */
export const GROUP_AT = 3;

const DONE_REASONS: DoneReason[] = ['handled', 'not_needed', 'someone_else'];

type Tab = 'todo' | 'info';

/** Same-kind items together, in the order of their newest item. */
export function groupByKind(items: NotificationItem[]): NotificationItem[][] {
  const groups = new Map<string, NotificationItem[]>();
  for (const item of items) {
    const key = item.kind ?? item.id;
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  return [...groups.values()];
}

/**
 * The bell (owner redesign, 1 Dec): two tabs — "To do" (asks you to act) and
 * "For your info" (just tells). Each To-do has its action button and "Done"
 * with a quick reason (recorded with your name; it does not come back); each
 * info item has "Got it". Three or more of the same kind fold into one row.
 * The red count is To-dos waiting plus info not seen yet. `onOpen` runs when
 * the list opens (marks them seen, clears nothing). Pinned items (the CEO's
 * "Needs you", 18 Dec 2026) come first in To do, each a link with no Done.
 */
export function NotificationBell({
  items,
  count,
  allPath,
  onOpen,
  onDone,
  totals,
}: {
  items: NotificationItem[];
  count: number;
  allPath?: string;
  onOpen?: () => void;
  onDone?: (id: string, reason?: DoneReason) => void;
  /** The real totals per tab from the server (the list holds only the latest of each). */
  totals?: { todo: number; info: number };
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const openItems = items.filter((i) => i.state === 'open');
  const todo = openItems.filter((i) => (i.category ?? 'todo') === 'todo');
  const info = openItems.filter((i) => i.category === 'info');
  const cleared = items.filter((i) => i.state === 'cleared');
  const [tab, setTab] = useState<Tab>('todo');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    const onClick = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  const shown = tab === 'todo' ? todo : info;

  return (
    <div className="lb-bell" ref={wrap}>
      <button
        ref={button}
        type="button"
        className="lb-bell__btn"
        aria-label={count > 0 ? t('common.notificationsCount', { count }) : t('common.notifications')}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          if (!open) {
            onOpen?.();
            setTab((totals?.todo ?? todo.length) === 0 && (totals?.info ?? info.length) > 0 ? 'info' : 'todo');
          }
          setOpen((o) => !o);
        }}
      >
        <UiIcon name="bell" />
        {count > 0 && <span className="lb-bell__count">{count}</span>}
      </button>
      {open && (
        <div id={panelId} role="dialog" aria-label={t('common.notifications')} className="lb-bell__panel">
          <div className="lb-bell__head">
            <strong>{t('common.notifications')}</strong>
            <button type="button" className="lb-icon-btn" onClick={() => setOpen(false)} aria-label={t('common.close')}>
              <UiIcon name="close" size={15} />
            </button>
          </div>
          <div className="lb-bell__tabs" role="tablist" aria-label={t('common.notifications')}>
            <button type="button" role="tab" aria-selected={tab === 'todo'} className={`lb-bell__tab${tab === 'todo' ? ' is-on' : ''}`} onClick={() => setTab('todo')}>
              {t('bell.tab.todo', { count: totals?.todo ?? todo.length })}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'info'} className={`lb-bell__tab${tab === 'info' ? ' is-on' : ''}`} onClick={() => setTab('info')}>
              {t('bell.tab.info', { count: totals?.info ?? info.length })}
            </button>
          </div>
          <div role="tabpanel">
            {shown.length === 0 && <p className="lb-bell__empty">{tab === 'todo' ? t('bell.empty.todo') : t('bell.empty.info')}</p>}
            {groupByKind(shown).map((group) =>
              group.length >= GROUP_AT ? (
                <BellGroup key={group[0].kind ?? group[0].id} items={group} onDone={onDone} close={() => setOpen(false)} />
              ) : (
                group.map((item) => <BellItem key={item.id} item={item} onDone={onDone} close={() => setOpen(false)} />)
              ),
            )}
            {tab === 'todo' && cleared.length > 0 && (
              <details className="lb-bell__donetoday">
                <summary>{t('bell.doneToday', { count: cleared.length })}</summary>
                {cleared.map((item) => (
                  <div key={item.id} className="lb-bell__item is-cleared">
                    <span className="lb-bell__text">
                      <span className="lb-bell__title">{item.title}</span>
                      {item.detail && <span className="lb-bell__detail">{item.detail}</span>}
                    </span>
                  </div>
                ))}
              </details>
            )}
          </div>
          {allPath && (
            <Link to={allPath} className="lb-bell__all" onClick={() => setOpen(false)}>
              {t('common.seeAllNotifications')}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

function BellGroup({ items, onDone, close }: { items: NotificationItem[]; onDone?: (id: string, reason?: DoneReason) => void; close: () => void }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  if (expanded) {
    return (
      <div className="lb-bell__group is-open">
        <button type="button" className="lb-bell__grouptoggle" onClick={() => setExpanded(false)}>{t('bell.group.less')}</button>
        {items.map((item) => <BellItem key={item.id} item={item} onDone={onDone} close={close} />)}
      </div>
    );
  }
  return (
    <div className="lb-bell__group">
      <BellItem item={items[0]} onDone={onDone} close={close} />
      <button type="button" className="lb-bell__grouptoggle" onClick={() => setExpanded(true)} data-testid="bell-group-more">
        {t('bell.group.more', { count: items.length - 1 })}
      </button>
    </div>
  );
}

function BellItem({ item, onDone, close }: { item: NotificationItem; onDone?: (id: string, reason?: DoneReason) => void; close: () => void }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const isInfo = item.category === 'info';
  if (item.pinned) {
    // 18 Dec 2026: a CEO "Needs you" row — a live count with its link; it has no Done (it clears when the count is 0).
    return (
      <div className={`lb-bell__item lb-bell__item--todo lb-bell__item--pinned lb-bell__item--${item.level ?? 'amber'}`} data-testid={`bell-item-${item.id}`}>
        <span className={`lb-bell__dot lb-bell__dot--${item.level ?? 'amber'}`} aria-hidden="true" />
        <span className="lb-bell__text">
          <span className="lb-bell__meta">{t('bell.needsYou')}</span>
          {item.to ? (
            <Link to={item.to} className="lb-bell__title lb-bell__pinlink" onClick={close}>
              {item.title} <span aria-hidden="true">→</span>
            </Link>
          ) : (
            <span className="lb-bell__title">{item.title}</span>
          )}
        </span>
      </div>
    );
  }
  return (
    <div className={`lb-bell__item lb-bell__item--${isInfo ? 'info' : 'todo'}${item.unseen ? ' is-new' : ''}`} data-testid={`bell-item-${item.id}`}>
      <span className={`lb-bell__dot lb-bell__dot--${item.state}`} aria-hidden="true" />
      <span className="lb-bell__text">
        <span className="lb-bell__title">{item.title}</span>
        {item.detail && <span className="lb-bell__detail">{item.detail}</span>}
        {item.meta && <span className="lb-bell__meta">{item.meta}</span>}
        <span className="lb-bell__actions">
          {item.to && (
            <Link to={item.to} className="lb-bell__act lb-bell__act--go" onClick={close}>
              {isInfo ? t('bell.open') : (item.action ?? t('bell.open'))}
            </Link>
          )}
          {onDone && isInfo && (
            <button type="button" className="lb-bell__act" onClick={() => onDone(item.id)}>{t('bell.gotIt')}</button>
          )}
          {onDone && !isInfo && !asking && (
            <button type="button" className="lb-bell__act" onClick={() => setAsking(true)}>{t('bell.done')}</button>
          )}
        </span>
        {onDone && !isInfo && asking && (
          <span className="lb-bell__reasons" role="group" aria-label={t('bell.doneWhy')}>
            <span className="lb-bell__meta">{t('bell.doneWhy')}</span>
            {DONE_REASONS.map((reason) => (
              <button key={reason} type="button" className="lb-bell__act" onClick={() => onDone(item.id, reason)}>
                {t(`bell.reason.${reason}`)}
              </button>
            ))}
            <button type="button" className="lb-bell__act lb-bell__act--quiet" onClick={() => setAsking(false)}>{t('common.cancel')}</button>
          </span>
        )}
      </span>
    </div>
  );
}
