import { useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { ChatPage } from '@/api/types';
import { useI18n } from '@/i18n';
import { useAct, type Act, type Words } from './core';
import { switchOf, useFlags } from './useFlags';

/** The longest message the server takes. */
export const MESSAGE_MOST = 1000;
export const CHAT_WORDS: Words = { LIMIT_REACHED: 'You sent many messages. Wait a little and try again.' };

/** One message for our team: what it is about first, in English, then the person's own words. */
export function teamText(about: string, own?: string | null): string {
  const words = own?.trim();
  return (words ? `${about}\n${words}` : about).slice(0, MESSAGE_MOST);
}

/**
 * Everything the server has no place for yet goes to our team as a chat message (problems, complaints, "I want my money back",
 * "none of these times"). The answer comes in the chat (H04). Never promise a time: `team.open` and `team.nextOpensAt` say when
 * somebody is there. `available: false` on a server without a chat: then show the phone and the email of `useSupport`.
 */
export function useTeamMessage(profileId: string | null): { available: boolean; send: Act<[about: string, own?: string | null], ChatPage> } {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { language } = useI18n();
  const on = switchOf(useFlags(), 'chat');
  const send = useAct(
    async (about: string, own?: string | null) => {
      const page = await api.sendChat({ text: teamText(about, own), profileId: profileId || null, language, toTeam: true });
      client.setQueryData(queryKeys.chat, page);
      return page;
    },
    { words: CHAT_WORDS },
  );
  return { available: on !== false, send };
}
