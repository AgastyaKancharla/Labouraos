import { formatDateTimeIST, formatTimeIST, istDateKey } from './format/date';

/**
 * The standard row's "last contact" lines (23 Dec 2026), the same two lines the Missed calls row shows: the last call and the
 * last line of the WhatsApp chat. The server sends `lastContact` on the list rows (words and times only: no phone number, no
 * rupee amount); an older answer without it shows no line.
 */
export interface LastContact {
  call: { at: string; direction: 'out' | 'in'; answered: boolean; by: string | null } | null;
  chat: { from: 'them' | 'agent' | 'auto'; at: string; text: string } | null;
}

const SPEAKER = { them: 'They', agent: 'Us', auto: 'Automatic' } as const;

function when(at: string, now: Date): string {
  return istDateKey(at) === istDateKey(now) ? `Today ${formatTimeIST(at)}` : formatDateTimeIST(at);
}

/** "Last call: Today 3:10 PM · we called, answered" / "No call yet". */
export function lastCallLine(c: LastContact | null | undefined, now: Date = new Date()): string {
  const call = c?.call;
  if (!call) return 'Last call: none yet';
  const how = call.direction === 'in' ? 'they called, answered' : call.answered ? `${call.by ? `${call.by} called` : 'we called'}, answered` : `${call.by ? `${call.by} called` : 'we called'}, no answer`;
  return `Last call: ${when(call.at, now)} · ${how}`;
}

/** "Last chat: They · Today 3:12 PM · text" / "No chat". */
export function lastChatLine(c: LastContact | null | undefined, now: Date = new Date()): string {
  const chat = c?.chat;
  if (!chat) return 'Last chat: none';
  return `Last chat: ${SPEAKER[chat.from]} · ${when(chat.at, now)} · ${chat.text}`;
}

/** The two lines, or none when the answer is from an older server that sends no `lastContact`. */
export function lastContactLines(c: LastContact | null | undefined, now: Date = new Date()): string[] {
  return c === undefined ? [] : [lastCallLine(c, now), lastChatLine(c, now)];
}
