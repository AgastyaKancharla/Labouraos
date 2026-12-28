import { BadRequestException } from '@nestjs/common';
import { CallService } from '../call/call.service';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';
import { TELECMI_CHUB_USER_GET_URL } from './telecmi';
import { TELECMI_TRANSFER_CONTROL_URL, TELECMI_TRANSFER_URL, TELECMI_USER_LOGIN_URL, forgetTeleCmiTokens } from './telecmi-transfer';

const CALL = 'd3c4a9f0-7b21-4e0a-9f6e-1c2b3a4d5e6f';
const ME = { id: 's1', role: 'call_agent' };

const none = { findMany: async () => [] };
let audit: jest.Mock;
function service(vendor = 'telecmi', over: Record<string, unknown> = {}): CallService {
  const svc = Object.create(CallService.prototype) as CallService;
  Object.assign(svc, {
    telephony: { getCapacity: () => ({ vendor }) },
    auditService: { log: audit },
    prisma: {
      staff: { findUnique: async () => ({ callRoutingPhone: encryptCallRoutingPhone('+919812300001') }) },
      jobSeeker: none, business: none, referral: none, extraContactNumber: none,
      contactBlock: { findFirst: async () => null, findMany: async () => [], count: async () => 0 },
      ...over,
    },
  });
  return svc;
}

describe('28 Dec 2026: three-way calls through the Call Transfer API', () => {
  const saved = { ...process.env };
  let answers: Record<string, unknown[]>;
  let sent: { url: string; body: Record<string, unknown>; token?: string }[];
  beforeEach(() => {
    forgetTeleCmiTokens();
    audit = jest.fn();
    Object.assign(process.env, {
      CALL_ROUTING_KEY: 'browser_phone_routing_key_32_characters',
      TELECMI_PLATFORM: 'chub',
      TELECMI_APP_ID: '33339475',
      TELECMI_SECRET: 'app-secret',
      TELECMI_AGENTS: JSON.stringify({ '9812300001': '5003_33339475' }),
    });
    sent = [];
    answers = {
      [TELECMI_CHUB_USER_GET_URL]: [{ code: 200, agent: { agent_id: '5003_33339475', password: 'pw' } }],
      [TELECMI_USER_LOGIN_URL]: [{ code: 200, token: 't1' }, { code: 200, token: 't2' }],
      [TELECMI_TRANSFER_URL]: [{ code: 202, msg: 'transfer started', transfer_id: 'x' }],
      [TELECMI_TRANSFER_CONTROL_URL]: [{ code: 200, msg: 'conference sent' }],
    };
    jest.spyOn(global, 'fetch' as never).mockImplementation((async (url: string, init: { body: string; headers: Record<string, string> }) => {
      sent.push({ url, body: JSON.parse(init.body), token: init.headers['x-access-token'] });
      const list = answers[url];
      const body = list.length > 1 ? list.shift() : list[0];
      return { ok: true, status: 200, json: async () => body };
    }) as never);
  });
  afterEach(() => {
    process.env = { ...saved };
    jest.restoreAllMocks();
  });

  it("starts with the agent's own token, then joins all three with the same token", async () => {
    await expect(service().transferCall(ME, { callId: CALL, to: '919876543210' })).resolves.toEqual({ ok: true, code: 202, reason: null });
    await expect(service().transferControl(ME, { callId: CALL, action: 'merge' })).resolves.toMatchObject({ ok: true });
    expect(sent.filter((s) => s.url === TELECMI_USER_LOGIN_URL)).toHaveLength(1);
    expect(sent.find((s) => s.url === TELECMI_TRANSFER_URL)).toEqual({ url: TELECMI_TRANSFER_URL, token: 't1', body: { cmiuuid: CALL, to: '919876543210', type: 'attended' } });
    expect(sent.at(-1)).toEqual({ url: TELECMI_TRANSFER_CONTROL_URL, token: 't1', body: { cmiuuid: CALL, action: 'merge' } });
  });

  it('gives back why TeleCMI refused, with ids and numbers hidden', async () => {
    answers[TELECMI_TRANSFER_URL] = [{ code: 404, msg: `cmiuuid not found for agent 5003_33339475 in org 33339475 ${CALL}` }];
    const answer = await service().transferCall(ME, { callId: CALL, to: '919876543210' });
    expect(answer).toMatchObject({ ok: false, code: 404 });
    expect(answer.reason).toContain('cmiuuid not found');
    expect(answer.reason).not.toMatch(/\d{5,}|d3c4a9f0/);
  });

  it('an old token is replaced once', async () => {
    answers[TELECMI_TRANSFER_URL] = [{ code: 407, message: 'Failed to authenticate token.' }, { code: 202 }];
    await expect(service().transferCall(ME, { callId: CALL, to: '102' })).resolves.toMatchObject({ ok: true });
    expect(sent.at(-1)?.token).toBe('t2');
  });

  it('says so when TeleCMI cannot be reached or refuses the sign-in', async () => {
    answers[TELECMI_USER_LOGIN_URL] = [{ code: 404 }];
    await expect(service().transferCall(ME, { callId: CALL, to: '102' })).resolves.toMatchObject({ ok: false, code: null });
  });

  it('refuses a foreign number, a bad id or action, a field agent and the mock calling system', async () => {
    await expect(service().transferCall(ME, { callId: CALL, to: '13158050050' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service().transferCall(ME, { callId: '', to: '102' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service().transferControl(ME, { callId: CALL, action: 'hangup' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service().transferCall({ id: 's1', role: 'field_agent' }, { callId: CALL, to: '102' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service('mock').transferCall(ME, { callId: CALL, to: '102' })).rejects.toBeInstanceOf(BadRequestException);
    expect(sent).toHaveLength(0);
  });

  it('a slow or empty answer is never a yes, and says the person may be ringing', async () => {
    answers[TELECMI_TRANSFER_URL] = [{}];
    await expect(service().transferCall(ME, { callId: CALL, to: '919876543210' })).resolves.toEqual({ ok: false, code: null, reason: 'TeleCMI did not answer', maybeCalling: true });
  });

  it('never calls a "do not call" number, and writes who transferred with the last 4 digits only', async () => {
    const blocked = service('telecmi', { jobSeeker: { findMany: async () => [{ id: 'js1' }] } });
    Object.assign(blocked, { doNotCallOnNumber: async () => true });
    await expect(blocked.transferCall(ME, { callId: CALL, to: '919876543210' })).rejects.toMatchObject({ status: 403 });
    expect(sent.some((x) => x.url === TELECMI_TRANSFER_URL)).toBe(false);
    await service().transferCall(ME, { callId: CALL, to: '919876543210' });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'call.transfer_started', after: { toLast4: '3210', ok: true, code: 202 } }));
  });
});
