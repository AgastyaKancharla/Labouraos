/* Runtime switches (owner, 21 Dec 2026): the CEO's "Switches" card on System health. The names and descriptions of each switch
   come from the server (GET /runtime-switches); only the card's own words are here. */
export const switchesEn = {
  title: 'Switches',
  subtitle: 'Turn new features on and off here. No deploy needed; a change reaches everyone within about 15 seconds.',
  on: 'On',
  off: 'Off',
  shadow: 'Watching only',
  // The WhatsApp sales bot (28 Dec 2026): more than on and off, so each choice has its own button.
  test: 'Test numbers only',
  onForPeople: 'On for real people',
  changeTo: 'Change to: {value}',
  forcedOff: 'Forced off by the server setting',
  default: 'Normal setting: {value}',
  neverChanged: 'Never changed',
  changedBy: 'Last changed by {who} on {when}',
  changedAt: 'Last changed {when}',
  turnOn: 'Turn on',
  turnOff: 'Turn off',
  watch: 'Watch only',
  reasonLabel: 'Why are you changing this?',
  reasonHint: 'At least 3 characters. It is kept in the audit log.',
  codesLabel: 'Only these people (staff codes, separated by commas)',
  codesButton: 'Show to these people only',
  codesOnlyLabel: 'Staff codes, separated by commas',
  codesOnlyButton: 'Send to these people',
  saved: 'Switch changed',
  loadError: 'The switches could not be loaded.',
} as const;
