import { useEffect } from 'react';
import { Linking } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { CallbackRequestItem, CallbackTopic, ChatPage, CompanyDetails } from '@/api/types';
import { useI18n } from '@/i18n';
import { asLoad, useAct, type Act, type Load } from './core';
import { switchOf, useFlags } from './useFlags';
import { CHAT_WORDS, MESSAGE_MOST } from './useTeamMessage';

const open = (url: string) => Linking.openURL(url).then(() => true, () => false);

export interface Support {
  /** Laboura's own, from the server. Null: hide that way. */
  phone: string | null;
  email: string | null;
  company: CompanyDetails | null;
  chat: boolean;
  /** False: nothing on this phone could open it. */
  call: () => Promise<boolean>;
  mail: (subject: string) => Promise<boolean>;
  /** India's emergency number, for "I feel unsafe". */
  emergency: () => Promise<boolean>;
}

/** The ways to reach Laboura (H01, H03, H09, H08). Nothing typed into the app: an empty one is not shown. */
export function useSupport(): Support {
  const { support, company, flags } = useFlags();
  const phone = support?.phone ?? null;
  const email = support?.email ?? null;
  return {
    phone,
    email,
    company,
    chat: flags.chat,
    call: async () => (phone ? open(`tel:${phone.replace(/[^\d+]/g, '')}`) : false),
    mail: async (subject) => (email ? open(`mailto:${email}?subject=${encodeURIComponent(subject)}`) : false),
    emergency: () => open('tel:112'),
  };
}

export interface ChatNow extends Load<ChatPage> {
  /** The assistant (a computer) may be asked only after the person read what it is and said yes, once. */
  askFirst: boolean;
  /** `to`: 'assistant' also says that yes. Without it the message goes where the chat is now. */
  send: Act<[text: string, to?: 'assistant' | 'team'], ChatPage>;
  /** "Talk to a person". */
  person: Act<[], ChatPage>;
  close: Act<[], ChatPage>;
  report: Act<[messageId: string], ChatPage>;
}

/** The chat (H04). While a person of our team has it, it looks again every 5 seconds. What was not sent stays in the page's box: clear it only when `send` answers ok. */
export function useChat(profileId: string | null): ChatNow {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { language } = useI18n();
  const on = switchOf(useFlags(), 'chat');
  const query = useQuery({
    queryKey: queryKeys.chat,
    queryFn: () => api.chat(),
    enabled: on === true,
    refetchInterval: (q) => (['waiting', 'with_staff'].includes(q.state.data?.chat?.status ?? '') ? 5_000 : false),
  });
  const keep = (page: ChatPage): ChatPage => {
    client.setQueryData(queryKeys.chat, page);
    return page;
  };
  const load = asLoad<ChatPage>(query, { on });
  const unread = load.data?.unread ?? 0;
  useEffect(() => {
    if (unread === 0) return;
    void api.chatRead().then(
      () => client.invalidateQueries({ queryKey: queryKeys.chatUnread }),
      () => undefined,
    );
  }, [unread, api, client]);
  const live = load.data?.chat && load.data.chat.status !== 'closed';
  return {
    ...load,
    askFirst: Boolean(load.data?.assistant.on && !load.data.assistant.agreed && !live),
    send: useAct(
      async (text: string, to?: 'assistant' | 'team') => {
        const words = text.trim().slice(0, MESSAGE_MOST);
        if (!words) throw new Error('nothing typed');
        return keep(await api.sendChat({ text: words, profileId: profileId || null, language, ...(to === 'team' ? { toTeam: true } : to === 'assistant' ? { assistantAgreed: true } : {}) }));
      },
      { words: CHAT_WORDS },
    ),
    person: useAct(async () => keep(await api.chatPerson())),
    close: useAct(async () => keep(await api.chatClose())),
    report: useAct(async (id: string) => keep(await api.reportAnswer(id))),
  };
}

/** The times offered for a call. The server keeps a time of day, not a date. */
export const CALL_WINDOWS: readonly { label: string; from: string; to: string }[] = [
  { label: 'Morning · 9 AM to 12 PM', from: '09:00', to: '12:00' },
  { label: 'Afternoon · 12 PM to 4 PM', from: '12:00', to: '16:00' },
  { label: 'Evening · 4 PM to 9 PM', from: '16:00', to: '21:00' },
];

/** "Call me back" (H03). An account has one open request: with `open` set, show it and do not offer a second (the server would keep the old one silently). */
export function useCallBack(profileId: string | null): Load<CallbackRequestItem[]> & { open: CallbackRequestItem | null; ask: Act<[topic: CallbackTopic, window?: (typeof CALL_WINDOWS)[number] | null, note?: string | null], void> } {
  const api = useCustomerApi();
  const client = useQueryClient();
  const load = asLoad<CallbackRequestItem[]>(useQuery({ queryKey: queryKeys.callbackRequests, queryFn: () => api.callbackRequests() }));
  return {
    ...load,
    open: load.data?.find((r) => r.status === 'open' || r.status === 'assigned') ?? null,
    ask: useAct(
      async (topic: CallbackTopic, window?: (typeof CALL_WINDOWS)[number] | null, note?: string | null) => {
        await api.requestCallback({ profileId: profileId || null, topic, when: window ? 'later' : 'now', from: window?.from ?? null, to: window?.to ?? null, note: note ?? null });
      },
      { after: () => void client.invalidateQueries({ queryKey: queryKeys.callbackRequests }) },
    ),
  };
}
