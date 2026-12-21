import type { CustomerApi } from './customerApi';
import type { ApiError } from './errors';
import type { CallbackRequestItem, ChatButton, ChatConversation, ChatMessage, ChatStep, ProfileHome, ProfileKind } from './types';

/**
 * The pretend chat (EXPO_PUBLIC_API_MODE=mock, owner 21 Dec 2026): a small button bot that answers from the
 * pretend Home, a name change with Confirm, and "Talk to a person" that gets a pretend agent's reply after a
 * few seconds. Kept in memory only (a new chat after the app restarts). Names are made up.
 */
type ChatApi = Pick<CustomerApi, 'chat' | 'chatStart' | 'chatTap' | 'chatMessage' | 'chatUpdates' | 'chatClose'>;

interface Deps {
  wait: <T>(value: T | (() => T)) => Promise<T>;
  fail: (status: number, code: string, message: string, extra?: object) => ApiError;
  home: (profileId: string) => ProfileHome | undefined;
  kind: (profileId: string) => ProfileKind | null;
  firstName: (profileId: string) => string;
  /** The person confirmed a new name: the pretend profile shows it. */
  rename: (profileId: string, name: string) => void;
  addCallback: (item: CallbackRequestItem) => void;
  /** How long the pretend agent takes to answer (ms). */
  agentDelayMs?: number;
}

interface Chat {
  conversation: ChatConversation;
  messages: ChatMessage[];
  /** The bot asked for the correct name. */
  askingName: boolean;
  /** The name waiting for Confirm. */
  pendingName: string | null;
}

const AGENT = 'Asha';
const btn = (id: string, kind: ChatButton['kind'] = 'action', route?: string): ChatButton => ({ id, labelKey: `appchat.btn.${id}`, kind, ...(route ? { route } : {}) });
const BACK = [btn('menu'), btn('talk_to_person')];

const MENU: Record<ProfileKind, string[]> = {
  job_seeker: ['js_signup_status', 'js_interview', 'js_guarantee', 'js_hits', 'js_refund', 'js_change_name', 'js_change_other'],
  business: ['biz_status', 'biz_interviews', 'biz_vacancies', 'biz_change_details', 'biz_pay_fee'],
  referral_partner: ['ref_earnings', 'ref_people', 'ref_change_upi', 'ref_change_name'],
};

/** Inside 10 AM to 6 PM IST. */
function openNow(now = Date.now()): boolean {
  const hour = new Date(now + 330 * 60_000).getUTCHours();
  return hour >= 10 && hour < 18;
}

export function mockChatApi(deps: Deps): ChatApi {
  const chats: Record<string, Chat> = {};
  let seq = 0;
  const agentDelay = deps.agentDelayMs ?? 4000;

  const add = (chat: Chat, m: Omit<ChatMessage, 'id' | 'createdAt' | 'body' | 'textKey' | 'params' | 'buttons' | 'tappedButtonId'> & Partial<ChatMessage>): ChatMessage => {
    seq += 1;
    const message: ChatMessage = { id: `cm-${seq}`, createdAt: new Date().toISOString(), body: null, textKey: null, params: null, buttons: null, tappedButtonId: null, ...m };
    chat.messages.push(message);
    return message;
  };
  const bot = (chat: Chat, textKey: string, params: Record<string, string | number> | null = null, buttons: ChatButton[] | null = null) => add(chat, { sender: 'bot', textKey, params, buttons });
  const system = (chat: Chat, textKey: string, params: Record<string, string | number> | null = null) => add(chat, { sender: 'system', textKey, params });
  const menu = (chat: Chat, profileId: string) => bot(chat, 'appchat.bot.menuPrompt', null, [...(MENU[deps.kind(profileId) ?? 'job_seeker'] ?? []).map((id) => btn(id)), btn('call_me_back'), btn('report_fraud'), btn('talk_to_person')]);

  const open = (profileId: string): Chat => {
    const chat = chats[profileId];
    if (!chat || chat.conversation.status === 'closed') throw deps.fail(404, 'CHAT_NOT_FOUND', 'No open chat');
    return chat;
  };
  const after = (chat: Chat, from: number): ChatStep => ({ conversation: { ...chat.conversation }, messages: chat.messages.slice(from) });

  const handOff = (chat: Chat) => {
    chat.conversation.status = 'waiting';
    chat.askingName = false;
    chat.pendingName = null;
    if (!openNow()) {
      system(chat, 'appchat.sys.handoffLater');
      return;
    }
    system(chat, 'appchat.sys.handoffNow');
    setTimeout(() => {
      if (chat.conversation.status !== 'waiting') return;
      chat.conversation.status = 'with_agent';
      chat.conversation.agentFirstName = AGENT;
      system(chat, 'appchat.sys.agentJoined', { name: AGENT });
      add(chat, { sender: 'agent', body: `Hello, I am ${AGENT} from Laboura. How can I help you?` });
    }, agentDelay);
  };

  const answer = (chat: Chat, profileId: string, buttonId: string) => {
    const home = deps.home(profileId);
    switch (buttonId) {
      case 'menu':
        menu(chat, profileId);
        return;
      case 'talk_to_person':
        handOff(chat);
        return;
      case 'report_fraud':
        bot(chat, 'appchat.bot.fraud');
        handOff(chat);
        return;
      case 'call_me_back':
        deps.addCallback({ id: `cb-chat-${seq + 1}`, topic: 'other', status: 'open', preferredFrom: null, preferredTo: null, createdAt: new Date().toISOString(), doneAt: null });
        system(chat, 'appchat.sys.callbackBooked');
        menu(chat, profileId);
        return;
      case 'js_change_name':
      case 'ref_change_name':
        chat.askingName = true;
        bot(chat, 'appchat.bot.askName', null, [btn('cancel', 'cancel')]);
        return;
      case 'confirm':
        if (chat.pendingName) {
          deps.rename(profileId, chat.pendingName);
          bot(chat, 'appchat.bot.nameChanged', null, BACK);
        } else bot(chat, 'appchat.bot.notUnderstood', null, BACK);
        chat.askingName = false;
        chat.pendingName = null;
        return;
      case 'cancel':
        chat.askingName = false;
        chat.pendingName = null;
        bot(chat, 'appchat.bot.cancelled');
        menu(chat, profileId);
        return;
      case 'js_change_other':
      case 'biz_change_details':
        bot(chat, 'appchat.bot.openScreen', null, [btn('open_screen', 'route', '/edit-details'), ...BACK]);
        return;
      case 'ref_people':
        bot(chat, 'appchat.bot.openScreen', null, [btn('open_screen', 'route', '/referrals'), ...BACK]);
        return;
      case 'ref_change_upi':
        bot(chat, 'appchat.bot.ref.upiInfo', null, [btn('open_screen', 'route', '/earnings'), ...BACK]);
        return;
      case 'ref_earnings': {
        const money = home?.kind === 'referral_partner' ? home.money : { duePaise: 15_000, approvedPaise: 0, paidPaise: 30_000 };
        const failedPaise = 'failedPaise' in money ? (money.failedPaise ?? 0) : 0;
        bot(chat, 'appchat.bot.ref.earnings', { duePaise: money.duePaise, approvedPaise: money.approvedPaise, paidPaise: money.paidPaise }, failedPaise > 0 ? null : BACK);
        if (failedPaise > 0) bot(chat, 'appchat.bot.ref.payoutFailed', { amountPaise: failedPaise }, BACK);
        return;
      }
      case 'js_signup_status': {
        if (home?.kind !== 'job_seeker') break;
        if (home.payment.status === 'confirming') {
          bot(chat, 'appchat.bot.js.paidConfirming', null, BACK);
          return;
        }
        const step = (['consent', 'selfie', 'payment', 'idCheck'] as const).find((s) => home.steps[s] !== 'done');
        if (!step) bot(chat, 'appchat.bot.js.signupDone', null, BACK);
        else bot(chat, 'appchat.bot.js.signupNext', { step }, [btn('open_screen', 'route', `/verify/registration?profileId=${encodeURIComponent(profileId)}`), ...BACK]);
        return;
      }
      case 'js_interview':
        if (home?.kind === 'job_seeker' && home.interview) bot(chat, 'appchat.bot.js.interview', { business: home.interview.businessName, at: home.interview.startsAt }, BACK);
        else if (home?.kind === 'job_seeker' && home.offer) bot(chat, 'appchat.bot.js.offer', { job: 'Cook', area: 'BTM Layout', at: home.offer.startsAt }, BACK);
        else bot(chat, 'appchat.bot.js.noInterview', null, BACK);
        return;
      case 'js_guarantee':
        if (home?.kind === 'job_seeker' && home.guarantee.status === 'running') bot(chat, 'appchat.bot.js.guaranteeDay', { day: home.guarantee.day ?? 1, total: home.guarantee.totalDays }, BACK);
        else bot(chat, 'appchat.bot.js.guaranteeNotStarted', null, BACK);
        return;
      case 'js_hits':
        bot(chat, 'appchat.bot.js.hits', { count: home?.kind === 'job_seeker' ? home.guarantee.hits : 0 }, BACK);
        return;
      case 'js_refund': {
        const status = home?.kind === 'job_seeker' ? home.refund?.status : null;
        const refund = status === 'paid' ? 'paid' : status === 'with_finance' ? 'approved' : status === 'due' ? 'due' : status === 'not_eligible' ? 'rejected' : 'none';
        bot(chat, 'appchat.bot.js.refundStatus', { refund }, BACK);
        return;
      }
      case 'biz_status':
        if (home?.kind !== 'business') break;
        if (home.tracker.agreement !== 'signed') bot(chat, 'appchat.bot.biz.signAgreement', null, BACK);
        else if (home.tracker.approval !== 'approved') bot(chat, 'appchat.bot.biz.waitingCheck', null, BACK);
        else bot(chat, 'appchat.bot.biz.ready', null, BACK);
        return;
      case 'biz_interviews': {
        if (home?.kind !== 'business') break;
        const due = home.interviews.filter((i) => i.state === 'result_due').length;
        const next = home.interviews.find((i) => i.state === 'upcoming');
        if (due) bot(chat, 'appchat.bot.biz.resultsDue', { count: due }, BACK);
        else if (next) bot(chat, 'appchat.bot.biz.nextInterview', { name: next.candidate.firstName, at: next.startsAt }, BACK);
        else bot(chat, 'appchat.bot.biz.noInterviews', null, BACK);
        return;
      }
      case 'biz_vacancies':
        if (home?.kind !== 'business') break;
        bot(chat, 'appchat.bot.biz.vacancies', { open: home.vacancies.filter((v) => v.status === 'open').length, draft: home.vacancies.filter((v) => v.status === 'draft').length }, BACK);
        return;
      case 'biz_pay_fee':
        bot(chat, 'appchat.bot.biz.payFirstHire', null, [btn('open_screen', 'route', '/first-hire'), ...BACK]);
        return;
      default:
        break;
    }
    bot(chat, 'appchat.bot.notUnderstood', null, BACK);
  };

  return {
    chat: (profileId) =>
      deps.wait(() => {
        const chat = chats[profileId];
        return {
          conversation: chat && chat.conversation.status !== 'closed' ? { ...chat.conversation } : null,
          messages: chat && chat.conversation.status !== 'closed' ? chat.messages.slice(-100) : [],
          hours: { from: '10:00', to: '18:00', openNow: openNow() },
        };
      }),
    chatStart: (profileId, language) =>
      deps.wait(() => {
        const existing = chats[profileId];
        if (existing && existing.conversation.status !== 'closed') return after(existing, 0);
        seq += 1;
        const chat: Chat = { conversation: { id: `conv-${seq}`, status: 'bot', agentFirstName: null, language }, messages: [], askingName: false, pendingName: null };
        chats[profileId] = chat;
        bot(chat, 'appchat.bot.greeting', { name: deps.firstName(profileId) });
        menu(chat, profileId);
        return after(chat, 0);
      }),
    chatTap: (profileId, buttonId) =>
      deps.wait(() => {
        const chat = open(profileId);
        const latest = [...chat.messages].reverse().find((m) => m.sender === 'bot');
        // As the server: only a button of the latest bot message, while the bot is answering; Talk to a person at any time.
        if (chat.conversation.status !== 'bot' || !latest || (buttonId !== 'talk_to_person' && !latest.buttons?.some((b) => b.id === buttonId))) throw deps.fail(409, 'CHAT_BUTTON_STALE', 'That button is no longer offered');
        const from = chat.messages.length;
        add(chat, { sender: 'customer', tappedButtonId: buttonId });
        answer(chat, profileId, buttonId);
        return after(chat, from);
      }),
    chatMessage: (profileId, text) =>
      deps.wait(() => {
        const chat = open(profileId);
        const typed = text.trim();
        if (!typed || typed.length > 1000) throw deps.fail(400, 'VALIDATION_FAILED', 'Type 1 to 1000 characters');
        const from = chat.messages.length;
        add(chat, { sender: 'customer', body: typed });
        if (chat.conversation.status === 'bot') {
          if (chat.askingName) {
            if (typed.length >= 2 && typed.length <= 60 && !/[\d@#$%^&*_+=<>{}[\]\\|/~`!?:;]/.test(typed)) {
              chat.pendingName = typed.replace(/\s+/g, ' ');
              bot(chat, 'appchat.bot.confirmName', { value: chat.pendingName }, [btn('confirm', 'confirm'), btn('cancel', 'cancel')]);
            } else bot(chat, 'appchat.bot.nameInvalid', null, [btn('cancel', 'cancel')]);
          } else bot(chat, 'appchat.bot.notUnderstood', null, BACK);
        } else if (chat.conversation.status === 'with_agent') {
          setTimeout(() => {
            if (chat.conversation.status === 'with_agent') add(chat, { sender: 'agent', body: 'Thank you. Let me check that for you.' });
          }, agentDelay);
        }
        return after(chat, from);
      }),
    chatUpdates: (profileId, afterId) =>
      deps.wait(() => {
        const chat = chats[profileId];
        if (!chat) return { conversation: null, messages: [] };
        const index = afterId ? chat.messages.findIndex((m) => m.id === afterId) : -1;
        return after(chat, index + 1);
      }),
    chatClose: (profileId) =>
      deps.wait(() => {
        const chat = open(profileId);
        const from = chat.messages.length;
        chat.conversation.status = 'closed';
        system(chat, 'appchat.sys.closedByYou');
        return after(chat, from);
      }),
  };
}
