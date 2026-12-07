import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { CallService } from './call.service';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';
import { fetchTeleCmiBrowserLogin, TELECMI_CHUB_USER_GET_URL } from '../telephony/telecmi';

const KEY = 'browser_phone_routing_key_32_characters';

function serviceWith(opts: { vendor?: string; routing?: string | null }): CallService {
  const svc = Object.create(CallService.prototype) as CallService;
  Object.assign(svc, {
    telephony: { getCapacity: () => ({ vendor: opts.vendor ?? 'telecmi' }) },
    prisma: {
      staff: {
        findUnique: async () => ({ callRoutingPhone: opts.routing === undefined ? encryptCallRoutingPhone('+919812300001') : opts.routing }),
      },
    },
  });
  return svc;
}

describe('7 Dec: the browser phone sign-in', () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.CALL_ROUTING_KEY = KEY;
    process.env.TELECMI_PLATFORM = 'chub';
    process.env.TELECMI_APP_ID = '33339475';
    process.env.TELECMI_SECRET = 'app-secret';
    process.env.TELECMI_AGENTS = JSON.stringify({ '9812300001': '5003_33339475' });
  });
  afterEach(() => {
    process.env = { ...saved };
    jest.restoreAllMocks();
  });

  it('asks TeleCMI for the agent password with the app secret and returns only the sign-in', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: 200, agent: { agent_id: '5003_33339475', password: 'pw-123' } }) });
    const login = await fetchTeleCmiBrowserLogin('5003_33339475', { fetchImpl: fetchImpl as never });
    expect(login).toEqual({ userId: '5003_33339475', password: 'pw-123', sbc: 'sbcind.telecmi.com' });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(TELECMI_CHUB_USER_GET_URL);
    expect(JSON.parse(init.body)).toEqual({ appid: 33339475, secret: 'app-secret', id: '5003_33339475' });
  });

  it('gives nothing when TeleCMI refuses, answers without a password, or cannot be reached', async () => {
    for (const fetchImpl of [
      jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: 404, msg: 'invalid' }) }),
      jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: 200, agent: { agent_id: 'x' } }) }),
      jest.fn().mockRejectedValue(new Error('down')),
    ]) {
      await expect(fetchTeleCmiBrowserLogin('5003_33339475', { fetchImpl: fetchImpl as never })).resolves.toBeNull();
    }
    delete process.env.TELECMI_SECRET;
    await expect(fetchTeleCmiBrowserLogin('5003_33339475', { fetchImpl: jest.fn() as never, secret: undefined })).resolves.toBeNull();
  });

  it('a call agent gets their own TeleCMI user, found from their calling phone', async () => {
    jest.spyOn(global, 'fetch' as never).mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: 200, agent: { agent_id: '5003_33339475', password: 'pw-123' } }) } as never);
    await expect(serviceWith({}).browserPhoneLogin({ id: 's1', role: 'call_agent' })).resolves.toEqual({
      enabled: true, userId: '5003_33339475', password: 'pw-123', sbc: 'sbcind.telecmi.com',
    });
  });

  it('a field agent, the mock calling system and a non-chub account get no browser phone', async () => {
    await expect(serviceWith({}).browserPhoneLogin({ id: 's1', role: 'field_agent' })).resolves.toEqual({ enabled: false });
    await expect(serviceWith({ vendor: 'mock' }).browserPhoneLogin({ id: 's1', role: 'call_agent' })).resolves.toEqual({ enabled: false });
    delete process.env.TELECMI_PLATFORM;
    await expect(serviceWith({}).browserPhoneLogin({ id: 's1', role: 'call_agent' })).resolves.toEqual({ enabled: false });
  });

  it('says what is missing: no calling phone, no TeleCMI user for it, or TeleCMI not answering', async () => {
    await expect(serviceWith({ routing: null }).browserPhoneLogin({ id: 's1', role: 'team_lead' })).rejects.toBeInstanceOf(BadRequestException);
    process.env.TELECMI_AGENTS = JSON.stringify({ '9000000000': 'other' });
    await expect(serviceWith({}).browserPhoneLogin({ id: 's1', role: 'team_lead' })).rejects.toBeInstanceOf(BadRequestException);
    process.env.TELECMI_AGENTS = JSON.stringify({ '9812300001': '5003_33339475' });
    jest.spyOn(global, 'fetch' as never).mockRejectedValue(new Error('down') as never);
    await expect(serviceWith({}).browserPhoneLogin({ id: 's1', role: 'team_lead' })).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
