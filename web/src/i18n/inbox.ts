/* Inbox screen for call agents (owner plan, 21 Dec 2026): screens/call-agent/CA21-Inbox. Shown only while the
   `inbox_screen` switch is on for the person. Plain, short words. {n}-style holes are filled by `fill`. */
export const inboxEn = {
  'screen.CA21-Inbox': 'Inbox',
  'nav.inbox': 'Inbox',
} as const;

export const inboxText = {
  title: 'Inbox',
  subtitle: 'Everyone who is waiting for us, in one place.',
  off: 'The Inbox is not switched on for you yet. Use the WhatsApp and Call tabs.',
  tabs: { todo: 'To do', waiting: 'Waiting for them', done: 'Done today', pile: 'Pile' },
  empty: { todo: 'Nothing to do right now.', waiting: 'Nobody is waiting for a reply.', done: 'Nothing done yet today.', pile: 'The pile is empty.' },
  loadMore: 'Show more',
  loading: 'Loading…',
  failed: 'Could not load. Try again.',
  retry: 'Try again',
  pickOne: 'Pick a person on the left.',
  newNumber: 'New number',
  state: { new: 'New', waiting_us: 'Waiting for us', tried: 'Tried', waiting_them: 'Waiting for them', call_back: 'Call back', done: 'Done' },
  owes: { reply: 'Reply', call: 'Call' },
  badge: { business: 'Business', paid: 'Paid', whatsapp: 'Answered on WhatsApp' },
  rings: 'Rang {n} times',
  ring1: 'Rang once',
  take: 'Take',
  taking: 'Taking…',
  taken: 'It is yours now.',
  notYours: 'Another agent has this one.',
  nothingToTake: 'There is nothing to take here.',
  call: 'Call',
  calling: 'Calling…',
  looking: '{names} is also looking at this.',
  older: 'Show older',
  timeline: 'What happened',
  noEvents: 'Nothing yet.',
  event: {
    customer: 'Them',
    bot: 'Bot',
    auto: 'Automatic',
    person: 'Us',
    missed: 'Missed call',
    callIn: 'Call received',
    callOut: 'Call made',
    answered: 'Answered',
    notAnswered: 'Not answered',
    play: '▶ Play',
    outcome: 'Outcome',
    failed: 'Not delivered',
    media: 'Photo, voice note or file',
  },
  reply: {
    label: 'Your reply',
    placeholder: 'Type your reply',
    send: 'Send',
    sending: 'Sending…',
    sent: 'Sent.',
    closed: 'More than 24 hours have passed. Open the WhatsApp tab to send the approved message.',
    openChat: 'Open in WhatsApp tab',
    none: 'No chat with this number yet.',
    notYours: 'Take it first to reply.',
  },
  outcome: 'Outcome of this chat',
} as const;

/** Fills {name} holes. */
export function fill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
