/**
 * "Who will handle this?" (owner, 21 Dec 2026): when the CEO, a Manager or a Team Lead registers a job seeker,
 * a business, a referral partner or a vacancy, they must pick the agent who gets the credit and the follow-up.
 */
export const handledByEn = {
  'handled.label': 'Who will handle this?',
  'handled.hint': 'This agent gets the credit and follows it up. You cannot save without picking one.',
  'handled.hintBusiness': 'The call agent who follows this business up and gets the credit. You cannot save without picking one.',
  'handled.choose': 'Pick an agent',
  'handled.loading': 'Loading agents…',
  'handled.none': 'No active agent to pick yet.',
  'handled.failed': 'Could not load the agents. Try again.',
  'handled.required': 'Pick who will handle this',
  'handled.missing': 'who will handle this',
  'handled.fieldLabel': 'Field agent for the shop visit (optional)',
  'handled.fieldHint': 'Leave empty if no visit is needed yet.',
  'handled.fieldNone': 'No field agent',
  'handled.role.call_agent': 'Call agent',
  'handled.role.field_agent': 'Field agent',
  'assign.ceoHint': 'Who takes this {noun}? Any active agent. They get a notification.',
  'assign.ceoBusinessHint': 'A business goes to a call agent (follow-up), a field agent or a Team Lead.',
} as const;
