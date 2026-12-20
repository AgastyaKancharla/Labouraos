import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useOptionalToast } from '../components/Toast';
import { useT } from '../i18n/I18nProvider';
import { isApiError } from '../lib/api/errors';
import { api } from '../lib/api/client';
import { useLiveEvent } from '../lib/live/liveChannel';
import { useOptionalPortal } from '../portals/PortalContext';
import { screenPath } from '../portals';
import { playMessageSound, readSoundEnabled, unlockAudio, writeSoundEnabled } from './sound';

/**
 * New-message alerts for the office WhatsApp inbox (owner decision, 18 Dec 2026, "WhatsApp inbox v2"):
 * about 100 chats a day reach four call agents, so a new message must be heard and seen like on WhatsApp.
 *
 * On the live event `whatsapp_message` (conversationId, displayName, preview, at, unreadCount):
 *  - a short beep, at most once every 2 seconds, unless the agent switched sound off;
 *  - a browser notification (permission granted only), one per chat (tag = conversation), whose click
 *    opens that chat; not shown while the agent is looking at that very chat;
 *  - a toast with an Open button while the tab is visible and the agent is on another chat.
 * The browser tab title gets "(N) " in front, N = chats with unread messages (people, not messages) from GET /whatsapp/unread (30 s poll,
 * refreshed on every WhatsApp event); where the server has no such endpoint yet, nothing changes.
 *
 * Mounted once by AppShell for call agents, Team Leads, Managers and the CEO.
 */
export const ALERT_ROLES: readonly string[] = ['call_agent', 'team_lead', 'manager', 'ceo'];
export const WHATSAPP_SCREEN = 'CA18-WhatsApp';
/** At most one beep in this many milliseconds, so a burst of messages is not a siren. */
export const SOUND_GAP_MS = 2000;
export const UNREAD_POLL_MS = 30_000;

export interface WhatsAppMessageEvent {
  conversationId: string;
  displayName?: string | null;
  preview?: string | null;
  at?: string;
  unreadCount?: number;
}

interface UnreadCounts {
  conversations: number;
  messages: number;
}

export type AlertPermission = NotificationPermission | 'unsupported';

interface AlertsValue {
  soundOn: boolean;
  setSoundOn: (on: boolean) => void;
  permission: AlertPermission;
  requestPermission: () => Promise<void>;
}

const AlertsContext = createContext<AlertsValue | null>(null);

/** The alert settings, or null where alerts do not apply (other roles, public pages). */
export function useWhatsAppAlerts(): AlertsValue | null {
  return useContext(AlertsContext);
}

function currentPermission(): AlertPermission {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

const TITLE_PREFIX = /^\(\d+\) /;

/** Keeps "(N) " in front of whatever title the screens set, and puts the plain title back at 0. */
function useTabTitlePrefix(count: number): void {
  useEffect(() => {
    const apply = () => {
      const base = document.title.replace(TITLE_PREFIX, '');
      const next = count > 0 ? `(${count}) ${base}` : base;
      if (document.title !== next) document.title = next;
    };
    apply();
    // Screens set their own title when they open: put the prefix back each time.
    const node = document.querySelector('title');
    const observer = node && typeof MutationObserver !== 'undefined' ? new MutationObserver(apply) : null;
    if (node && observer) observer.observe(node, { childList: true, characterData: true, subtree: true });
    return () => {
      observer?.disconnect();
      document.title = document.title.replace(TITLE_PREFIX, '');
    };
  }, [count]);
}

function ActiveAlerts({ children }: { children: ReactNode }) {
  const t = useT();
  const qc = useQueryClient();
  const toast = useOptionalToast();
  const navigate = useNavigate();
  const location = useLocation();
  const portal = useOptionalPortal();
  const [soundOn, setSoundOnState] = useState(readSoundEnabled);
  const [permission, setPermission] = useState<AlertPermission>(currentPermission);

  const locationRef = useRef(location);
  locationRef.current = location;
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;
  const lastSoundAt = useRef(0);

  const unread = useQuery({
    queryKey: ['whatsapp', 'unread'],
    queryFn: () => api.get<UnreadCounts>('/whatsapp/unread'),
    refetchInterval: (query) => (isApiError(query.state.error) && query.state.error.status === 404 ? false : UNREAD_POLL_MS),
    retry: false,
    staleTime: 10_000,
  });
  const unreadMessages = typeof unread.data?.conversations === 'number' && unread.data.conversations > 0 ? unread.data.conversations : 0;
  useTabTitlePrefix(unreadMessages);

  // Audio stays locked until the first click or key press.
  useEffect(() => {
    const unlock = () => unlockAudio();
    document.addEventListener('pointerdown', unlock, { capture: true });
    document.addEventListener('click', unlock, { capture: true });
    document.addEventListener('keydown', unlock, { capture: true });
    return () => {
      document.removeEventListener('pointerdown', unlock, { capture: true });
      document.removeEventListener('click', unlock, { capture: true });
      document.removeEventListener('keydown', unlock, { capture: true });
    };
  }, []);

  const chatPath = useCallback(
    (conversationId: string): string | null => {
      if (!portal || !portal.screens.some((s) => s.id === WHATSAPP_SCREEN)) return null;
      return `${screenPath(portal, WHATSAPP_SCREEN)}?c=${encodeURIComponent(conversationId)}`;
    },
    [portal],
  );

  const refreshCounts = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['whatsapp'] });
    void qc.invalidateQueries({ queryKey: ['nav-badge', 'whatsapp-waiting'] });
  }, [qc]);

  useLiveEvent('whatsapp_update', refreshCounts);

  useLiveEvent<WhatsAppMessageEvent>('whatsapp_message', (data) => {
    refreshCounts();
    const id = data?.conversationId ? String(data.conversationId) : '';
    if (!id) return;

    if (soundOnRef.current) {
      const now = Date.now();
      if (now - lastSoundAt.current >= SOUND_GAP_MS) {
        lastSoundAt.current = now;
        playMessageSound();
      }
    }

    const visible = document.visibilityState === 'visible';
    const viewingChat = visible && new URLSearchParams(locationRef.current.search).get('c') === id;
    if (viewingChat) return;

    const name = data.displayName?.trim() || t('wa.alert.unknownName');
    const to = chatPath(id);
    const open = () => {
      if (to) navigate(to);
    };

    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        const popup = new Notification(name, { body: data.preview ?? '', tag: id });
        popup.onclick = () => {
          try {
            window.focus();
          } catch {
            // Some browsers refuse; the navigation below still runs.
          }
          open();
          popup.close();
        };
      } catch {
        // A browser that refuses `new Notification` (some phones): the sound and toast remain.
      }
    }

    if (visible && toast) {
      toast.show(
        <span className="wa-alert-toast">
          {t('wa.alert.toast', { name })}
          {to && (
            <button type="button" className="wa-alert-toast__open" onClick={open}>
              {t('wa.alert.open')}
            </button>
          )}
        </span>,
      );
    }
  });

  const setSoundOn = useCallback((on: boolean) => {
    setSoundOnState(on);
    writeSoundEnabled(on);
    if (on) unlockAudio();
  }, []);

  const requestPermission = useCallback(async () => {
    if (typeof Notification === 'undefined') return;
    try {
      await Notification.requestPermission();
    } catch {
      // Older browsers use a callback form; the state below is read either way.
    }
    setPermission(currentPermission());
  }, []);

  const value = useMemo<AlertsValue>(() => ({ soundOn, setSoundOn, permission, requestPermission }), [soundOn, setSoundOn, permission, requestPermission]);
  return <AlertsContext.Provider value={value}>{children}</AlertsContext.Provider>;
}

/** Wraps the shell: alerts run only for the roles that work the WhatsApp inbox. */
export function WhatsAppAlerts({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const eligible = Boolean(session && !session.totpSetupOnly && ALERT_ROLES.includes(session.staff.role));
  if (!eligible) return <>{children}</>;
  return <ActiveAlerts>{children}</ActiveAlerts>;
}
