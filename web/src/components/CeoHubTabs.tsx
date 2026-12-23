import { useQuery } from '@tanstack/react-query';
import { NavLink, useLocation } from 'react-router-dom';
import { api } from '../lib/api/client';
import { hubForPath } from '../portals/ceoMenu';
import { screenPath, type PortalDef } from '../portals';

/**
 * The CEO's regrouped menu (owner, 23 Dec 2026): the tabs of the menu item you are on. One strip above the page, so
 * the old pages stay one tap away. Shown only with the switch ceo_new_menu on; no page was changed to make room for it.
 */
export function CeoHubTabs({ portal }: { portal: PortalDef }) {
  const { pathname, search } = useLocation();
  const found = hubForPath(pathname, portal.screens, search);
  const testMode = useQuery({
    queryKey: ['ceo', 'test-messages', 'status'],
    queryFn: () => api.get<{ enabled: boolean }>('/ceo/test-messages/status'),
    enabled: Boolean(found?.hub.tabs.some((t) => t.testOnly)),
    staleTime: 10 * 60_000,
    retry: false,
  });
  if (!found || found.hub.noStrip) return null;
  const tabs = found.hub.tabs.filter((t) => !t.testOnly || testMode.data?.enabled === true);
  if (tabs.length < 2) return null;
  return (
    <nav className="tabs" aria-label="Pages in this menu item" data-testid="ceo-hub-tabs" style={{ marginBottom: 12 }}>
      {tabs.map((tab) => {
        const base = screenPath(portal, tab.screen);
        const to = tab.tab ? `${base}?tab=${tab.tab}` : base;
        const active = tab === found.tab;
        return (
          <NavLink key={`${tab.screen}:${tab.tab ?? ''}`} to={to} className={active ? 'tab on' : 'tab'} aria-current={active ? 'page' : undefined}>
            {tab.label}
          </NavLink>
        );
      })}
    </nav>
  );
}
