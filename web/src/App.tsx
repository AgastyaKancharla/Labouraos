import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import { RequireRole } from './auth/RequireRole';
import { ROLE_HOME } from './auth/roles';
import { ToastProvider } from './components/Toast';
import { TestModeBanner } from './components/TestModeBanner';
import { ResetNoticeBanner } from './components/ResetNoticeBanner';
import { I18nProvider } from './i18n/I18nProvider';
import { isApiError } from './lib/api/errors';
import { PORTALS, screenPath, type PortalDef } from './portals';
import type { ScreenDef } from './portals/types';
import StaffSignIn from './screens/auth/StaffSignIn';
import { FieldAgentNotice } from './screens/shared/FieldAgentNotice';
import { NotFound } from './screens/shared/NotFound';
import { PortalLayout } from './screens/shared/PortalLayout';
import { ScreenRoute } from './screens/shared/ScreenRoute';

/**
 * Data defaults: a failed request is retried once unless it is a 4xx (the
 * answer will not change); data is fresh for 30 s; refetch on window focus
 * is off so a screen does not jump while someone reads it.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: (count, error) => !(isApiError(error) && error.status >= 400 && error.status < 500) && count < 1,
      },
      mutations: { retry: false },
    },
  });
}

/** All providers, shared by the app and by tests (tests pass their own router). */
export function AppProviders({ children, queryClient }: { children: ReactNode; queryClient?: QueryClient }) {
  const [client] = useState(() => queryClient ?? createQueryClient());
  return (
    <QueryClientProvider client={client}>
      <I18nProvider>
        <AuthProvider>
          <ToastProvider>
            {children}
            <TestModeBanner />
            <ResetNoticeBanner />
          </ToastProvider>
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

function HomeRedirect() {
  const { session } = useAuth();
  return <Navigate to={session && !session.totpSetupOnly ? ROLE_HOME[session.staff.role] : '/login'} replace />;
}

/**
 * A page that moved (Team Lead redesign, 21 Dec 2026): opens its new home, on the right tab, and keeps the query
 * string, so an old bookmark or a bell link like /team-lead/requests?kind=leave&id=… still lands on that request.
 */
export function MovedScreen({ portal, screen }: { portal: PortalDef; screen: ScreenDef }) {
  const location = useLocation();
  const params = useParams();
  const target = screen.redirectTo!;
  const query = new URLSearchParams(location.search);
  if (target.tab && !query.has('tab')) query.set('tab', target.tab);
  const text = query.toString();
  const known: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) if (typeof value === 'string' && key !== '*') known[key] = value;
  return <Navigate to={`${screenPath(portal, target.screen, known)}${text ? `?${text}` : ''}${location.hash}`} replace />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/login" element={<StaffSignIn />} />
      {/* Invite links were replaced by temporary passwords (Master Guide rev 174–175): an old link goes to sign-in. */}
      <Route path="/p/invite/*" element={<Navigate to="/login" replace />} />
      {/* Not /field-agent: that address is still the old field agent console on the server. */}
      <Route
        path="/field-app"
        element={
          <RequireRole roles={['field_agent']}>
            <FieldAgentNotice />
          </RequireRole>
        }
      />
      {PORTALS.map((portal) => (
        <Route
          key={portal.key}
          path={portal.root}
          element={
            portal.roles.length > 0 ? (
              <RequireRole roles={portal.roles}>
                <PortalLayout portal={portal} />
              </RequireRole>
            ) : (
              <PortalLayout portal={portal} />
            )
          }
        >
          {portal.screens.map((screen) =>
            screen.redirectTo ? (
              <Route key={`${screen.id}:${screen.path}`} path={screen.path} element={<MovedScreen portal={portal} screen={screen} />} />
            ) : screen.path === '' ? (
              <Route key={screen.id} index element={<ScreenRoute portal={portal} screen={screen} />} />
            ) : (
              <Route key={`${screen.id}:${screen.path}`} path={screen.path} element={<ScreenRoute portal={portal} screen={screen} />} />
            ),
          )}
          {/* The CEO's staff page is the team page: /ceo/staff (typed or bookmarked) opens it (TL / Manager test, 5 Dec). */}
          {portal.key === 'ceo' && <Route path="staff" element={<Navigate to="/ceo/team" replace />} />}
          {/* Owner, 20 Dec 2026: "Open vacancies" became the "Open now" tab of Vacancies; old bookmarks still open it. */}
          {(portal.key === 'ceo' || portal.key === 'team-lead') && (
            <Route path="open-vacancies" element={<Navigate to={`${portal.root}/vacancies/open`} replace />} />
          )}
          <Route path="*" element={<NotFound />} />
        </Route>
      ))}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

export function App() {
  return (
    <AppProviders>
      {/* At the site root (decided 14 Nov): app.laboura.com/ceo, /call-agent, /p/…; old /app/… links are redirected by the server. */}
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AppProviders>
  );
}
