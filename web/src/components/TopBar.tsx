import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '../i18n/I18nProvider';
import type { Period } from '../lib/period';
import { usePortalNotifications, type DoneReason, type NotificationItem } from '../portals/notifications';
import { usePortal } from '../portals/PortalContext';
import { useFamily } from './family';
import { NotificationBell } from './NotificationBell';
import { usePhoneLayout } from '../lib/usePhoneLayout';
import { PeriodPicker } from './PeriodPicker';
import { SearchBox } from './SearchBox';
import { StatusMenu } from '../attendance/StatusMenu';
import type { NavIconName } from '../portals/navIcons';
import { ToneTile, type TileTone } from './ToneTile';

/**
 * The header block at the top of every staff screen, as in the designs:
 * back link · eyebrow · page title (h1) · subtitle on the left; search, the
 * notification bell and page actions on the right; the date presets
 * (Today / This week / This month / Custom + from–to) underneath when the
 * page is about a period. Also sets the browser tab title.
 */
/**
 * A screen shown inside another page's tab (Team Lead redesign, 21 Dec 2026: Approvals and Team host the older
 * screens as tabs). Inside `<EmbeddedScreen>` a screen's TopBar keeps only its subtitle, its buttons and its period
 * picker: the host page owns the one page title, the search, the bell and the browser tab title. The screen itself
 * is not changed, so it behaves exactly as it did on its own page.
 */
const EmbeddedContext = createContext(false);
/** True inside `<EmbeddedScreen>`: a screen's own sub-navigation (its link tabs) hides, the host page has the tabs. */
export function useEmbedded(): boolean {
  return useContext(EmbeddedContext);
}
export function EmbeddedScreen({ children }: { children: ReactNode }) {
  return <EmbeddedContext.Provider value={true}>{children}</EmbeddedContext.Provider>;
}

export interface TopBarProps {
  title: string;
  eyebrow?: ReactNode;
  subtitle?: ReactNode;
  /** Shown next to the title ("8 items need your review"). */
  titleBadge?: ReactNode;
  back?: { to: string; label: string };
  /** Buttons on the right (Export, Add…). */
  actions?: ReactNode;
  period?: Period;
  onPeriodChange?: (period: Period) => void;
  /** Search is on every staff screen; turn off only where the design has none. */
  showSearch?: boolean;
  /** Keep the h1 for screen readers and the tab title, but don't show it (designs with no visible heading, e.g. CA03 Home). */
  titleHidden?: boolean;
  notifications?: { items: NotificationItem[]; count: number; onOpen?: () => void; onDone?: (id: string, reason?: DoneReason) => void; totals?: { todo: number; info: number } };
  /** Coloured icon tile before the page title (Command Center colours). */
  icon?: NavIconName;
  iconTone?: TileTone;
}

export function TopBar({
  title,
  eyebrow,
  subtitle,
  titleBadge,
  back,
  actions,
  period,
  onPeriodChange,
  showSearch = true,
  titleHidden = false,
  notifications,
  icon,
  iconTone,
}: TopBarProps) {
  const t = useT();
  const family = useFamily();
  const portal = usePortal();
  const portalNotifications = usePortalNotifications(portal.key);
  const bell = notifications ?? portalNotifications;
  const notificationsScreen = portal.screens.find((s) => s.path === 'notifications');
  // On a phone the bell sits in the blue LABOURA bar instead (decided 16 Nov).
  const phone = usePhoneLayout();
  const embedded = useContext(EmbeddedContext);

  useEffect(() => {
    if (embedded) return;
    document.title = `${title} · ${t('app.name')}`;
  }, [title, t, embedded]);

  if (embedded) {
    if (!subtitle && !actions && !(period && onPeriodChange)) return null;
    return (
      <div className="lb-topbar lb-topbar--embedded">
        <div className="lb-topbar__row">
          <div className="lb-topbar__titles">{subtitle && <p className="lb-topbar__subtitle">{subtitle}</p>}</div>
          {actions && <div className="lb-topbar__tools">{actions}</div>}
        </div>
        {period && onPeriodChange && <PeriodPicker value={period} onChange={onPeriodChange} />}
      </div>
    );
  }

  return (
    <header className={`lb-topbar lb-topbar--${family}`}>
      <div className="lb-topbar__row">
        <div className="lb-topbar__titles">
          {back && (
            <Link to={back.to} className="lb-topbar__back">
              ← {back.label}
            </Link>
          )}
          {eyebrow && <div className="eyebrow lb-topbar__eyebrow">{eyebrow}</div>}
          <div className={titleHidden ? 'sr-only' : 'lb-topbar__h1row'}>
            {icon && <ToneTile icon={icon} tone={iconTone} className="lb-topbar__tile" />}
            <h1 className="lb-topbar__h1">{title}</h1>
            {titleBadge}
          </div>
          {subtitle && <p className="lb-topbar__subtitle">{subtitle}</p>}
        </div>
        <div className="lb-topbar__tools">
          {showSearch && <SearchBox />}
          {/* Team Lead, Manager and Finance: the attendance status menu (renders nothing elsewhere). */}
          {family === 'portal' && <StatusMenu tone="onLight" />}
          {family === 'portal' && !phone && (
            <NotificationBell
              items={bell.items}
              count={bell.count}
              onOpen={bell.onOpen}
              onDone={bell.onDone}
              totals={bell.totals}
              allPath={notificationsScreen ? `${portal.root}/${notificationsScreen.path}` : undefined}
            />
          )}
          {actions}
        </div>
      </div>
      {period && onPeriodChange && <PeriodPicker value={period} onChange={onPeriodChange} />}
    </header>
  );
}
