import { setTeleCmiUserStatus, TELECMI_CHUB_USER_STATUS_URL } from './telecmi';

describe('setTeleCmiUserStatus (17 Dec 2026): the console marks the agent online so company-number calls ring him', () => {
  it('posts appid, secret, the user id and the status to TeleCMI and reads its answer', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fetchImpl = (async (url: string, init: { body: string }) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return { ok: true, json: async () => ({ code: 200, status: 'online', msg: 'status updated successfully' }) };
    }) as unknown as typeof fetch;
    await expect(setTeleCmiUserStatus('5006_33339475', 'online', { appId: '33339475', secret: 's', fetchImpl })).resolves.toBe(true);
    expect(calls).toEqual([{ url: TELECMI_CHUB_USER_STATUS_URL, body: { appid: 33339475, secret: 's', id: '5006_33339475', status: 'online' } }]);
  });
  it('a refusal, a network error or no settings is false and never throws', async () => {
    const refused = (async () => ({ ok: true, json: async () => ({ code: 404 }) })) as unknown as typeof fetch;
    const broken = (async () => {
      throw new Error('down');
    }) as unknown as typeof fetch;
    await expect(setTeleCmiUserStatus('5006_1', 'break', { appId: '1', secret: 's', fetchImpl: refused })).resolves.toBe(false);
    await expect(setTeleCmiUserStatus('5006_1', 'offline', { appId: '1', secret: 's', fetchImpl: broken })).resolves.toBe(false);
    await expect(setTeleCmiUserStatus('5006_1', 'online', { appId: '', secret: '' })).resolves.toBe(false);
  });
});
