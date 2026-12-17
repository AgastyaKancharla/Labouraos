import { createHmac } from 'crypto';
import { parseWhatsAppWebhook, verifyChallenge, whatsappSignatureMatches } from './meta-webhook';
import { LeadAgent, OWNER_ESCALATION_SECONDS, pickLeadAgent, pickNextFreeAgent } from './lead-assignment';
import { agentTemplates, renderTemplate, whatsappTemplate, WHATSAPP_TEMPLATES } from '../message/whatsapp-templates';
import { APPROVED_TEMPLATES } from '../../common/whatsapp/real-whatsapp.provider';

const SECRET = 'whatsapp_app_secret_for_tests_32_chars!';

function envelope(value: Record<string, unknown>) {
  return { object: 'whatsapp_business_account', entry: [{ id: 'WABA', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '918000000000', phone_number_id: '1' }, ...value } }] }] };
}

describe('WhatsApp Cloud API webhook format (rev 202)', () => {
  it('rev 211: a "failed" status carries Meta\'s first error code (131026: the number cannot get WhatsApp)', () => {
    const parsed = parseWhatsAppWebhook(envelope({
      statuses: [
        { id: 'wamid.F1', status: 'failed', timestamp: '1', recipient_id: '919876543210', errors: [{ code: 131026, title: 'Message undeliverable' }] },
        { id: 'wamid.D1', status: 'delivered', timestamp: '1', recipient_id: '919876543210' },
        { id: 'wamid.F2', status: 'failed', timestamp: '1' },
      ],
    }));
    expect(parsed.statuses).toEqual([
      { providerMessageId: 'wamid.F1', status: 'failed', errorCode: '131026' },
      { providerMessageId: 'wamid.D1', status: 'delivered' },
      { providerMessageId: 'wamid.F2', status: 'failed' },
    ]);
  });

  it('reads an inbound text with the sender name, number and time', () => {
    const parsed = parseWhatsAppWebhook(envelope({
      contacts: [{ profile: { name: 'Ravi Kumar' }, wa_id: '919876543210' }],
      messages: [{ from: '919876543210', id: 'wamid.A1', timestamp: '1795000000', type: 'text', text: { body: 'Hi, I need a job' } }],
    }));
    expect(parsed.messages).toEqual([
      { providerMessageId: 'wamid.A1', waId: '919876543210', phone: '+919876543210', profileName: 'Ravi Kumar', receivedAt: new Date(1795000000 * 1000), kind: 'text', body: 'Hi, I need a job', media: null },
    ]);
    expect(parsed.statuses).toEqual([]);
  });

  it('reads button and list replies as text, and media as a short note (nothing downloaded)', () => {
    const parsed = parseWhatsAppWebhook(envelope({
      messages: [
        { from: '919876543210', id: 'b1', timestamp: '1', type: 'button', button: { text: 'Call me' } },
        { from: '919876543210', id: 'b2', timestamp: '1', type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'x', title: 'Cook' } } },
        { from: '919876543210', id: 'b3', timestamp: '1', type: 'image', image: { id: 'media1', caption: 'my card' } },
      ],
    }));
    expect(parsed.messages.map((m) => [m.kind, m.body])).toEqual([['text', 'Call me'], ['text', 'Cook'], ['other', '[image] my card']]);
    // Item 37 (3 Dec 2026): the media id and type are kept so the agent can open it (the file stays at Meta).
    expect(parsed.messages.map((m) => m.media)).toEqual([null, null, { id: 'media1', type: 'image' }]);
  });

  it('item 37: keeps a voice note\'s media id; an odd id is not kept', () => {
    const parsed = parseWhatsAppWebhook(envelope({
      messages: [
        { from: '919876543210', id: 'v1', timestamp: '1', type: 'audio', audio: { id: '1234567890', mime_type: 'audio/ogg; codecs=opus', voice: true } },
        { from: '919876543210', id: 'v2', timestamp: '1', type: 'audio', audio: { id: '../../etc' } },
      ],
    }));
    expect(parsed.messages.map((m) => [m.body, m.media])).toEqual([['[audio]', { id: '1234567890', type: 'audio' }], ['[audio]', null]]);
  });

  it('reads delivery statuses and skips anything else', () => {
    const parsed = parseWhatsAppWebhook(envelope({
      statuses: [
        { id: 'wamid.S1', status: 'delivered', timestamp: '1', recipient_id: '919876543210' },
        { id: 'wamid.S2', status: 'deleted', timestamp: '1' },
        { status: 'read' },
      ],
    }));
    expect(parsed.statuses).toEqual([{ providerMessageId: 'wamid.S1', status: 'delivered' }]);
    expect(parseWhatsAppWebhook({ object: 'page', entry: [] })).toEqual({ messages: [], statuses: [] });
    expect(parseWhatsAppWebhook('garbage')).toEqual({ messages: [], statuses: [] });
    expect(parseWhatsAppWebhook(envelope({ messages: [{ id: 'no-sender' }, 'x'] })).messages).toEqual([]);
  });

  it('keeps a non-Indian sender with its own digits and cuts very long text', () => {
    const parsed = parseWhatsAppWebhook(envelope({ messages: [{ from: '447700900123', id: 'u1', timestamp: '1', type: 'text', text: { body: 'x'.repeat(5000) } }] }));
    expect(parsed.messages[0].phone).toBe('+447700900123');
    expect(parsed.messages[0].body).toHaveLength(4096);
  });

  it('checks X-Hub-Signature-256 (HMAC-SHA256 of the raw body with the app secret), failing closed', () => {
    const body = Buffer.from(JSON.stringify(envelope({})));
    const good = `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;
    expect(whatsappSignatureMatches(body, good, SECRET)).toBe(true);
    expect(whatsappSignatureMatches(body, good.replace(/.$/, '0'), SECRET)).toBe(false);
    expect(whatsappSignatureMatches(body, good.replace('sha256=', ''), SECRET)).toBe(false);
    expect(whatsappSignatureMatches(body, undefined, SECRET)).toBe(false);
    expect(whatsappSignatureMatches(body, good, '')).toBe(false);
    expect(whatsappSignatureMatches(undefined, good, SECRET)).toBe(false);
  });

  it('answers the verification GET only with the right verify token', () => {
    const token = 'verify-token-for-tests-123';
    expect(verifyChallenge({ 'hub.mode': 'subscribe', 'hub.verify_token': token, 'hub.challenge': '1158201444' }, token)).toBe('1158201444');
    expect(verifyChallenge({ 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': '1' }, token)).toBeNull();
    expect(verifyChallenge({ 'hub.mode': 'unsubscribe', 'hub.verify_token': token, 'hub.challenge': '1' }, token)).toBeNull();
    expect(verifyChallenge({ 'hub.mode': 'subscribe', 'hub.verify_token': '', 'hub.challenge': '1' }, '')).toBeNull();
  });
});

describe('Who gets a WhatsApp conversation or a partner lead (owner keeps the contact, 9 Dec 2026)', () => {
  const agent = (id: string, onShift: boolean, openItems: number, last: string | null = null, onLeave = false): LeadAgent => ({
    id, code: `CA-${id}`, teamLeadId: null, onShift, openItems, lastAssignedAt: last ? new Date(last) : null, onLeave,
  });

  it('the person\'s own agent keeps the contact when on shift', () => {
    expect(pickLeadAgent([agent('a', true, 9), agent('b', true, 0)], ['a'])).toEqual({ staffId: 'a', reason: 'own_agent' });
  });

  it('the own agent keeps it even off shift or not signed in (it shows in their dashboard when they sign in)', () => {
    expect(pickLeadAgent([agent('a', false, 9), agent('b', true, 0)], ['a'])).toEqual({ staffId: 'a', reason: 'own_agent' });
    expect(pickLeadAgent([agent('a', false, 0)], ['a'])).toEqual({ staffId: 'a', reason: 'own_agent' });
  });

  it('the registering agent is the owner when the assigned agent has left (not a candidate)', () => {
    expect(pickLeadAgent([agent('r', false, 4), agent('b', true, 0)], ['gone', 'r'])).toEqual({ staffId: 'r', reason: 'own_agent' });
  });

  it('an owner who has left or is deactivated (not in the candidates) hands over in turn among the logged-in agents', () => {
    expect(pickLeadAgent([agent('b', true, 3, '2026-12-02T05:00:00Z'), agent('c', true, 1, '2026-12-02T06:00:00Z')], ['gone'])).toEqual({ staffId: 'b', reason: 'fair_share' });
  });

  it('an owner on a leave day: that item goes in turn to a logged-in agent', () => {
    expect(pickLeadAgent([agent('a', false, 0, null, true), agent('b', true, 3, '2026-12-02T06:00:00Z'), agent('c', true, 1, '2026-12-02T05:00:00Z')], ['a'])).toEqual({ staffId: 'c', reason: 'fair_share' });
  });

  it('otherwise in turn (owner, 17 Dec 2026): the logged-in agent given one longest ago, then by code; open items do not count', () => {
    expect(pickLeadAgent([agent('b', true, 0, '2026-12-02T05:00:00Z'), agent('c', true, 9, '2026-12-02T04:00:00Z')], [])).toEqual({ staffId: 'c', reason: 'fair_share' });
    expect(pickLeadAgent([agent('b', true, 1, '2026-12-02T05:00:00Z'), agent('c', true, 1, '2026-12-02T04:00:00Z')], [])).toEqual({ staffId: 'c', reason: 'fair_share' });
    expect(pickLeadAgent([agent('d', true, 0), agent('c', true, 0)], [null, undefined])).toEqual({ staffId: 'c', reason: 'fair_share' });
    // Never given one goes first.
    expect(pickLeadAgent([agent('b', true, 0, '2026-12-02T05:00:00Z'), agent('e', true, 5)], [])).toEqual({ staffId: 'e', reason: 'fair_share' });
  });

  it('an item moved by the older 2-hour rule ignores the owner (in turn only)', () => {
    expect(pickLeadAgent([agent('a', true, 0, '2026-12-02T04:00:00Z'), agent('c', true, 1, '2026-12-02T05:00:00Z')], ['a'], { skipOwner: true })).toEqual({ staffId: 'a', reason: 'fair_share' });
    expect(pickLeadAgent([agent('a', true, 9, '2026-12-02T06:00:00Z'), agent('c', true, 1, '2026-12-02T05:00:00Z')], ['a'], { skipOwner: true })).toEqual({ staffId: 'c', reason: 'fair_share' });
  });

  it('nobody logged in and no owner: in turn among the active agents anyway (not unassigned)', () => {
    expect(pickLeadAgent([agent('a', false, 5, '2026-12-02T06:00:00Z'), agent('b', false, 2, '2026-12-02T05:00:00Z')], [])).toEqual({ staffId: 'b', reason: 'fair_share_off_shift' });
    // Agents on a leave day are last choice.
    expect(pickLeadAgent([agent('a', false, 0, null, true), agent('b', false, 4)], [])).toEqual({ staffId: 'b', reason: 'fair_share_off_shift' });
    expect(pickLeadAgent([agent('a', false, 0, null, true)], [])).toEqual({ staffId: 'a', reason: 'fair_share_off_shift' });
    // The current holder stays put so a sweep does not shuffle items.
    expect(pickLeadAgent([agent('a', false, 5), agent('b', false, 2)], [], { keepId: 'a' })).toEqual({ staffId: 'a', reason: 'fair_share_off_shift' });
  });

  it('unassigned only when there is no active call agent at all', () => {
    expect(pickLeadAgent([], [])).toBeNull();
    expect(pickLeadAgent([], ['a'])).toBeNull();
  });
});

describe('The next free agent helper and the 2-hour limit', () => {
  const agent = (id: string, onShift: boolean, openItems: number, onLeave = false): LeadAgent => ({
    id, code: `CA-${id}`, teamLeadId: null, onShift, openItems, lastAssignedAt: null, onLeave,
  });

  it('is the next logged-in agent in turn (then by code), never the holder, never off shift or on leave', () => {
    expect(pickNextFreeAgent([agent('a', true, 0), agent('b', true, 4), agent('c', true, 2), agent('d', false, 0), agent('e', true, 0, true)], 'a')?.id).toBe('b');
  });

  it('is nobody when nobody else is on shift', () => {
    expect(pickNextFreeAgent([agent('a', true, 0), agent('b', false, 0)], 'a')).toBeNull();
    expect(OWNER_ESCALATION_SECONDS).toBe(7200);
  });
});

describe('WhatsApp templates as config (English, Meta-approved names)', () => {
  it('every template is on the real provider\'s approved list, so it can actually be sent', () => {
    for (const name of Object.keys(WHATSAPP_TEMPLATES)) expect(APPROVED_TEMPLATES).toContain(name);
  });

  it('declares every variable its text uses, and fills them', () => {
    for (const def of Object.values(WHATSAPP_TEMPLATES)) {
      const used = [...def.text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
      expect([...def.variables].sort()).toEqual(used);
    }
    expect(renderTemplate('registration_stopped', { firstName: 'Ravi', step: 'selfie', link: 'https://x/p/register/t' }))
      .toBe('Hi Ravi, your Laboura registration is not finished yet: the selfie step is waiting. Finish it to start getting job offers: https://x/p/register/t Reply here if you need help.');
    expect(renderTemplate('whatsapp_off_shift_reply')).toBe('Thanks for your message! Our team is away right now. An agent will call you when our next shift starts.');
    expect(renderTemplate('no_such_template')).toBe('');
    expect(whatsappTemplate('nope')).toBeNull();
  });

  it('agents pick only the conversation templates', () => {
    expect(agentTemplates().map((t) => t.name).sort()).toEqual(['whatsapp_follow_up', 'whatsapp_missed_you']);
  });
});
