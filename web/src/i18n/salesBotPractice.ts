/* The sales bot's practice chat, on Inyora's page under Settings (owner, 28 Dec 2026; moved from System health on 29 Dec). CEO only. */
export const practiceEn = {
  title: 'Practise with Inyora',
  subtitle: 'Type as if you are the customer. The real bot answers. Nothing goes to WhatsApp, nobody is registered and no link is made. Each answer uses a little of the Claude money.',
  placeholder: 'Type as the customer, for example: Hi, need driver job',
  box: 'Your message as the customer',
  send: 'Send',
  again: 'Start again',
  writing: 'The bot is writing…',
  you: 'You (customer)',
  bot: 'Inyora',
  notes: {
    link: 'Here the real bot sends the link.',
    to_team: 'Here the real bot stops and your team gets the chat.',
    refused: 'The bot’s own words were not safe to send twice, so your team would get the chat.',
    stopped: 'Here the real bot stops and never messages this person again.',
    under_age: 'Under 18: the real bot stops here.',
    limit: 'The Claude money limit is reached. The bot does not answer any more.',
    no_key: 'The Claude key is not on this server yet (ANTHROPIC_API_KEY).',
    failed: 'Claude did not answer. Press Send again.',
  } as Record<string, string>,
} as const;
