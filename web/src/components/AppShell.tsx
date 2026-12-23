import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSweepBeforeLogout } from "../screens/shared/ContactOutcome/EndOfDaySweep";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api/client";
import { LegalFooter } from "../screens/public/shared/legal";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { MANAGEMENT_ROLES, ROLE_LABEL } from "../auth/roles";
import { useT } from "../i18n/I18nProvider";
import { LanguageSwitch, LinkLanguageProvider } from "../i18n/LinkLanguage";
import { formatDayMonthIST } from "../lib/format/date";
import { useNow } from "../lib/useNow";
import { useNavBadgeCounts } from "../portals/badges";
import { screenPath, type PortalDef } from "../portals";
import { PortalContext } from "../portals/PortalContext";
import { usePortalNotifications } from "../portals/notifications";
import { TestSiteStrip } from "./TestSiteStrip";
import { NotificationBell } from "./NotificationBell";
import { usePhoneLayout } from "../lib/usePhoneLayout";
import { NavBadge } from "./Badge";
import { FamilyContext } from "./family";
import { NavIcon, UiIcon } from "./Icon";
import { UnfinishedRegistrationBanner } from "../screens/call-agent/_registration/UnfinishedRegistrationBanner";
import { IncomingCallWatcher } from "../screens/call-agent/_lib/IncomingCallWatcher";
import { OutcomeGate } from "../screens/call-agent/_lib/OutcomeGate";
import { AttendanceProvider } from "../attendance/AttendanceProvider";
import { CallTabRedirect } from "../phone/CallTabRedirect";
import { BrowserPhone } from "../phone/BrowserPhone";
import { TeleCmiPresence } from "../phone/TeleCmiPresence";
import { StatusBanner } from "../attendance/StatusBanner";
import { StatusMenu } from "../attendance/StatusMenu";
import type { PortalKey } from "../portals";
import { WhatsAppAlerts } from "../whatsapp-alerts/WhatsAppAlerts";
import { WhatsAppAlertsBar } from "../whatsapp-alerts/WhatsAppAlertsBar";
import { ceoSidebarNew } from "../portals/ceoMenu";
import { CeoHubTabs } from "./CeoHubTabs";
import { useCeoNewMenu } from "../screens/shared/useRuntimeSwitches";

/**
 * Portals whose people mark attendance in the web app: call agents, and Team
 * Leads, Managers and Finance (owner decision 12 Nov). The CEO does not.
 */
const OFFICE_ATTENDANCE_PORTALS: readonly PortalKey[] = [
  "team-lead",
  "manager",
  "finance",
];
// The CEO never calls (owner decision, 15 Dec 2026): no phone bar, no "Phone: not set up" message and no Call tab for the CEO.
const BROWSER_PHONE_PORTALS: readonly PortalKey[] = [
  "call-agent",
  "team-lead",
  "manager",
];

/**
 * The frame around every screen. Three variants, one per design family:
 *
 * - PortalShell: the blue gradient sidebar (logo, swoosh, sections, items
 *   with badges, the signed-in person and Log out) from Main.dc.html,
 *   MG-Home, T-Home and FN-Home. Below 900 px the sidebar becomes a drawer
 *   opened from a menu button.
 * - ConsoleShell: the call agent console. Since 22 Nov (Master Guide rev 206)
 *   its navigation is the same left sidebar as the portals (Home, My
 *   follow-ups, WhatsApp, My targets, Attendance; the name and Log out at its
 *   foot); a slim header keeps the console's name, the date and the
 *   attendance status menu top right. Below 900 px the sidebar folds into a
 *   menu button in that header, with no sideways scroll.
 * - PublicShell: the phone header with the "English | Kannada" switch (every /p/ page).
 *
 * <AppShell portal={…}> picks the right one and provides the portal and the
 * design family to everything inside.
 */
const LOGO_SRC = `${import.meta.env.BASE_URL}logo-mark.png`;

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

function SkipLink() {
  const t = useT();
  return (
    <a className="skip-link" href="#main">
      {t("common.skipToContent")}
    </a>
  );
}

/**
 * 4 Dec 2026: items marked `testOnly` (CEO › Test messages) show only while the server is in
 * test mode. Only asked when the sidebar has such an item and the CEO is signed in.
 */
function useTestModeNav(portal: PortalDef, role: string | undefined): boolean {
  const wanted =
    role === "ceo" &&
    Boolean(
      portal.sidebar?.sections.some((s) => s.items.some((i) => i.testOnly)),
    );
  const status = useQuery({
    queryKey: ["ceo", "test-messages", "status"],
    queryFn: () => api.get<{ enabled: boolean }>("/ceo/test-messages/status"),
    enabled: wanted,
    staleTime: 10 * 60_000,
    retry: false,
  });
  return wanted && status.data?.enabled === true;
}

/** The signed-in call agent's call lane, from the Home answer (the same query Home uses), only when the sidebar has a lane-only item. */
function useCallLaneNav(portal: PortalDef, role: string | undefined): string | null {
  const wanted = role === "call_agent" && Boolean(portal.sidebar?.sections.some((s) => s.items.some((i) => i.onlyForLane)));
  const home = useQuery({
    queryKey: ["call-work", "home"],
    queryFn: () => api.get<{ matchmaker?: { lane: string | null } | null }>("/call-work/home"),
    enabled: wanted,
    staleTime: 60_000,
    retry: false,
  });
  return wanted ? (home.data?.matchmaker?.lane ?? null) : null;
}

function Sidebar({
  portal,
  onNavigate,
}: {
  portal: PortalDef;
  onNavigate?: () => void;
}) {
  const t = useT();
  const { pathname } = useLocation();
  const { session, signOut } = useAuth();
  const counts = useNavBadgeCounts(portal.sidebar);
  const testMode = useTestModeNav(portal, session?.staff.role);
  const callLane = useCallLaneNav(portal, session?.staff.role);
  const sweep = useSweepBeforeLogout(session?.staff.role === "call_agent", () => void signOut());
  if (!portal.sidebar) return null;
  const staff = session?.staff;
  const management = staff ? MANAGEMENT_ROLES.includes(staff.role) : false;

  return (
    <div className="lb-sidebar">
      <Link
        to={portal.root}
        className="lb-sidebar__brand"
        title={t("error.goHome")}
        data-testid="logo-home"
        onClick={onNavigate}
      >
        <img src={LOGO_SRC} alt="" width={40} height={40} />
        <div>
          <span className="lb-sidebar__name">LABOURA</span>
          <span className="lb-sidebar__sub">{t(portal.sidebar.subtitle)}</span>
        </div>
      </Link>
      <div className="swoosh lb-sidebar__swoosh" />
      <nav aria-label={t("common.mainNav")} className="lb-sidebar__nav">
        {portal.sidebar.sections.map((section) => (
          <div
            key={section.label}
            role="group"
            aria-labelledby={`nav-${section.label}`}
          >
            <div className="nav-label" id={`nav-${section.label}`}>
              {t(section.label)}
            </div>
            {section.items
              .filter((item) => !item.testOnly || testMode)
              .filter((item) => !item.onlyForLane || item.onlyForLane === callLane)
              .map((item) => {
                const to = screenPath(portal, item.screen);
                const alsoActive = (item.alsoActiveFor ?? []).some((id) => {
                  // A screen with a parameter (agents/:id) lights the item for every address under its fixed part.
                  const def = portal.screens.find((s) => s.id === id);
                  if (!def) return false;
                  const fixed = def.path.split('/:')[0];
                  const other = fixed ? `${portal.root}/${fixed}` : portal.root;
                  return pathname === other || pathname.startsWith(`${other}/`);
                });
                // The CEO's regrouped menu names the lit item itself, so one page never lights two items.
                const resolved = portal.sidebar?.resolveActive ? portal.sidebar.resolveActive(pathname) : undefined;
                const count = item.badge
                  ? counts[item.badge.source]
                  : undefined;
                return (
                  <NavLink
                    key={item.screen}
                    to={to}
                    end={to === portal.root}
                    className={({ isActive }) =>
                      (resolved !== undefined ? resolved === item.screen : isActive || alsoActive) ? "nav-item active" : "nav-item"
                    }
                    onClick={onNavigate}
                  >
                    <span className="lb-nav-item__main">
                      <NavIcon name={item.icon} />
                      {t(item.label)}
                    </span>
                    {item.badge && count !== undefined && count > 0 && (
                      <NavBadge
                        tone={item.badge.tone}
                        count={count}
                        label={
                          item.badge.hint
                            ? `${count} ${item.badge.hint}`
                            : undefined
                        }
                      />
                    )}
                  </NavLink>
                );
              })}
          </div>
        ))}
      </nav>
      {portal.sidebar.personal && (
        <nav aria-label={t("common.myPages")} className="lb-sidebar__personal">
          {portal.sidebar.personal.map((item) => (
            <NavLink key={item.screen} to={screenPath(portal, item.screen)} onClick={onNavigate} className={({ isActive }) => (isActive ? "lb-sidebar__plink active" : "lb-sidebar__plink")}>
              {t(item.label)}
            </NavLink>
          ))}
        </nav>
      )}
      {staff && (
        <div className="lb-sidebar__me">
          <div className="lb-avatar" aria-hidden="true">
            {initials(staff.name)}
          </div>
          <div className="lb-sidebar__who">
            <span className="lb-sidebar__person">{staff.name}</span>
            <span className="lb-sidebar__role">
              {ROLE_LABEL[staff.role]}
              {management ? ` · ${t("common.twoFactorOn")}` : ""}
            </span>
          </div>
          <button
            type="button"
            className="lb-logout"
            onClick={() => void sweep.start()}
          >
            {t("common.logout")}
          </button>
          {sweep.modal}
        </div>
      )}
    </div>
  );
}

/**
 * The bell in the blue phone bar (decided 16 Nov): on a phone the page heading
 * scrolls away, so the bell with its red count also sits here and stays
 * visible. Same list and "See all notifications" as the top-bar bell; only
 * one of the two is on the page at a time (usePhoneLayout).
 */
function MobileBell({ portal }: { portal: PortalDef }) {
  const phone = usePhoneLayout();
  if (!phone) return null;
  return <MobileBellInner portal={portal} />;
}

function MobileBellInner({ portal }: { portal: PortalDef }) {
  const bell = usePortalNotifications(portal.key);
  const notificationsScreen = portal.screens.find(
    (s) => s.path === "notifications",
  );
  return (
    <div className="lb-mobilebar__bell">
      <NotificationBell
        items={bell.items}
        count={bell.count}
        onOpen={bell.onOpen}
        onDone={bell.onDone}
        totals={bell.totals}
        allPath={
          notificationsScreen
            ? `${portal.root}/${notificationsScreen.path}`
            : undefined
        }
      />
    </div>
  );
}

/**
 * Team Lead redesign (owner, 21 Dec 2026; the owner works from a phone): the bottom bar of a portal that has one.
 * Shown only at phone width (CSS); the last button opens the full menu.
 */
function BottomBar({ portal, onMore, moreOpen }: { portal: PortalDef; onMore: () => void; moreOpen: boolean }) {
  const t = useT();
  const items = portal.sidebar?.bottomBar;
  const counts = useNavBadgeCounts(portal.sidebar);
  if (!items) return null;
  return (
    <nav className="lb-bottombar" aria-label={t("common.quickNav")} data-testid="bottom-bar">
      {items.map((item) => {
        const to = screenPath(portal, item.screen);
        const count = item.badge ? counts[item.badge] : undefined;
        return (
          <NavLink key={item.screen} to={to} end={to === portal.root} className={({ isActive }) => (isActive ? "lb-bottombar__item active" : "lb-bottombar__item")}>
            <span className="lb-bottombar__icon">
              <NavIcon name={item.icon} />
              {count !== undefined && count > 0 && <span className="lb-bottombar__count">{count > 99 ? "99+" : count}</span>}
            </span>
            <span>{t(item.label)}</span>
          </NavLink>
        );
      })}
      <button type="button" className="lb-bottombar__item" aria-expanded={moreOpen} aria-controls="lb-sidebar" onClick={onMore}>
        <span className="lb-bottombar__icon">
          <UiIcon name="menu" size={18} />
        </span>
        <span>{t("nav.more")}</span>
      </button>
    </nav>
  );
}

function PortalShell({
  portal,
  children,
}: {
  portal: PortalDef;
  children: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className={portal.sidebar?.bottomBar ? "portal lb-shell lb-shell--bottombar" : "portal lb-shell"}>
      <SkipLink />
      <div className="lb-mobilebar">
        <button
          ref={menuButton}
          type="button"
          className="lb-mobilebar__menu"
          aria-label={open ? t("common.closeMenu") : t("common.openMenu")}
          aria-expanded={open}
          aria-controls="lb-sidebar"
          onClick={() => setOpen((o) => !o)}
        >
          <UiIcon name={open ? "close" : "menu"} size={20} />
        </button>
        <Link
          to={portal.root}
          className="lb-mobilebar__home"
          title={t("error.goHome")}
          data-testid="logo-home-phone"
        >
          <img src={LOGO_SRC} alt="" width={28} height={28} />
          <span className="lb-mobilebar__name">LABOURA</span>
        </Link>
        <MobileBell portal={portal} />
      </div>
      <aside
        id="lb-sidebar"
        className={open ? "lb-shell__side is-open" : "lb-shell__side"}
      >
        <Sidebar portal={portal} onNavigate={() => setOpen(false)} />
      </aside>
      {open && (
        <div
          className="lb-shell__scrim"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      )}
      <main id="main" className="lb-shell__main" tabIndex={-1}>
        <div className="swoosh lb-shell__swoosh" />
        <div className="lb-shell__content">
          <TestSiteStrip portal={portal.key} />
          {OFFICE_ATTENDANCE_PORTALS.includes(portal.key) && <StatusBanner />}
          <WhatsAppAlertsBar />
          {/* 23 Dec 2026: the tabs of the CEO's regrouped menu item (only with that menu on). */}
          {portal.sidebar === ceoSidebarNew && <CeoHubTabs portal={portal} />}
          {children}
        </div>
      </main>
      <BottomBar portal={portal} onMore={() => setOpen((o) => !o)} moreOpen={open} />
    </div>
  );
}

function ConsoleShell({
  portal,
  children,
}: {
  portal: PortalDef;
  children: ReactNode;
}) {
  const t = useT();
  const now = useNow(60_000);
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="console lb-console lb-console--side">
      <SkipLink />
      <aside
        id="lb-sidebar"
        className={open ? "lb-shell__side is-open" : "lb-shell__side"}
      >
        <Sidebar portal={portal} onNavigate={() => setOpen(false)} />
      </aside>
      {open && (
        <div
          className="lb-shell__scrim"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      )}
      <div className="lb-console__body">
        <header className="hdr lb-console__hdr">
          <div className="lb-console__brand">
            <button
              ref={menuButton}
              type="button"
              className="lb-console__menu"
              aria-label={open ? t("common.closeMenu") : t("common.openMenu")}
              aria-expanded={open}
              aria-controls="lb-sidebar"
              onClick={() => setOpen((o) => !o)}
            >
              <UiIcon name={open ? "close" : "menu"} size={20} />
            </button>
            <Link
              to={portal.root}
              className="lb-console__home lb-console__phonelogo"
              title={t("error.goHome")}
              data-testid="logo-home-phone"
            >
              <img
                src={LOGO_SRC}
                alt={t("error.goHome")}
                width={28}
                height={28}
              />
            </Link>
            <div>
              <span className="t">{t("subtitle.callAgent")}</span>
              <span className="s">{formatDayMonthIST(now)}</span>
            </div>
          </div>
          <div className="lb-console__right">
            <StatusMenu tone="onDark" />
          </div>
        </header>
        <div className="swoosh lb-console__swoosh" />
        <main id="main" className="wrap lb-console__main" tabIndex={-1}>
          <TestSiteStrip portal={portal.key} />
          <StatusBanner />
          {portal.key === "call-agent" && <UnfinishedRegistrationBanner />}
          <WhatsAppAlertsBar />
          {children}
        </main>
      </div>
      {portal.key === "call-agent" && <IncomingCallWatcher />}
      {portal.key === "call-agent" && <OutcomeGate />}
    </div>
  );
}

/** Owner, 18 Dec 2026: every public link page reads in English or Kannada ("English | Kannada" in its header). */
function PublicShell({ children }: { children: ReactNode }) {
  return (
    <LinkLanguageProvider>
      <PublicShellBody>{children}</PublicShellBody>
    </LinkLanguageProvider>
  );
}

function PublicShellBody({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <div className="console lb-public">
      <SkipLink />
      <div className="lb-public__phone">
        <header className="hdr lb-public__hdr">
          <div className="lb-console__brand">
            <img src={LOGO_SRC} alt="" width={30} height={30} />
            <div>
              <span className="t">{t("app.name")}</span>
              <span className="s">{t("subtitle.public")}</span>
            </div>
          </div>
          <LanguageSwitch />
        </header>
        <div className="swoosh lb-console__swoosh" />
        <main id="main" className="pb lb-public__main" tabIndex={-1}>
          {children}
        </main>
        {/* The Grievance Officer on every public page (legal documents v1.1). */}
        <LegalFooter />
      </div>
    </div>
  );
}

export function AppShell({
  portal,
  children,
}: {
  portal: PortalDef;
  children: ReactNode;
}) {
  let body: ReactNode;
  // 23 Dec 2026: the CEO's regrouped menu, only while the switch ceo_new_menu is on; off, the menu is exactly as before.
  const newCeoMenu = useCeoNewMenu(portal.key);
  const shellPortal = useMemo(() => (newCeoMenu ? { ...portal, sidebar: ceoSidebarNew } : portal), [newCeoMenu, portal]);
  if (portal.key === "public") body = <PublicShell>{children}</PublicShell>;
  else if (portal.family === "console")
    body = (
      <AttendanceProvider audience="agent">
        {/* Inside attendance and the phone: keeps the agent's TeleCMI status (online / break / offline) in step (17 Dec 2026). */}
        <TeleCmiPresence />
        <ConsoleShell portal={portal}>{children}</ConsoleShell>
      </AttendanceProvider>
    );
  else if (OFFICE_ATTENDANCE_PORTALS.includes(portal.key))
    body = (
      <AttendanceProvider audience="office">
        <TeleCmiPresence />
        <PortalShell portal={portal}>{children}</PortalShell>
      </AttendanceProvider>
    );
  else body = <PortalShell portal={shellPortal}>{children}</PortalShell>;
  return (
    <PortalContext.Provider value={portal}>
      <FamilyContext.Provider value={portal.family}>
        {/* 7 Dec: office staff take calls in the browser (Finance and the public pages place none). The phone wraps the page so the Call tab can use it. */}
        {BROWSER_PHONE_PORTALS.includes(portal.key) ? (
          <BrowserPhone>
            <CallTabRedirect />
            <WhatsAppAlerts>{body}</WhatsAppAlerts>
          </BrowserPhone>
        ) : (
          <WhatsAppAlerts>{body}</WhatsAppAlerts>
        )}
      </FamilyContext.Provider>
    </PortalContext.Provider>
  );
}
