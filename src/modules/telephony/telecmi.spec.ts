import {
  TeleCmiTelephonyProvider,
  TELECMI_CLICK_TO_CALL_URL, TELECMI_CHUB_CLICK_TO_CALL_URL,
  mapTeleCmiReport,
  plausiblePhone,
  safeTeleCmiFilename,
  teleCmiAgentMap,
  teleCmiAgentPhone,
  teleCmiKeyMatches,
  teleCmiLiveShape,
  teleCmiRecordingDownloadUrl,
} from './telecmi';
import { HttpRecordingDownloader } from '../call/recording-storage';

/**
 * TeleCMI (21 Nov fixes), from TeleCMI's public docs: click to call
 * (adminConnect) and the call reports (CDR) sent to our webhook.
 */
describe('TeleCMI calling company', () => {
  const KEY = 'telecmi_webhook_key_for_tests_32_chars_x';

  describe('webhook key (TeleCMI signs nothing)', () => {
    it('accepts only the exact key, compared in constant time; no key or a short key set refuses everything', () => {
      expect(teleCmiKeyMatches(KEY, KEY)).toBe(true);
      expect(teleCmiKeyMatches(`${KEY}x`, KEY)).toBe(false);
      expect(teleCmiKeyMatches(undefined, KEY)).toBe(false);
      expect(teleCmiKeyMatches('', '')).toBe(false);
      expect(teleCmiKeyMatches('short', 'short')).toBe(false);
    });
  });

  describe('call reports', () => {
    it('an incoming missed call goes on the missed-call list, by its number', () => {
      const report = mapTeleCmiReport(
        { appid: 1111113, type: 'cdr', direction: 'inbound', cmiuuid: '5f0f', status: 'missed', from: 9110000000, time: 1570114018000, waitedsec: 119 },
        '1111113',
        new Date(1570114018000),
      );
      expect(report).toEqual({ kind: 'missed_inbound', callId: 'telecmi:5f0f', callerPhone: '9110000000', at: new Date(1570114018000) });
    });

    it('an outgoing answered call: completed, answered, its length, and our call record from the custom value', () => {
      const report = mapTeleCmiReport(
        { type: 'cdr', appid: 1111113, to: 9100000000, cmiuuid: '760d', status: 'answered', user: '103_1111113', time: 1570184401056, direction: 'outbound', answeredsec: 13, click_to_call: 'true', record: 'true', filename: 'x.mp3', custom: 'call-record-1' },
        '1111113',
        new Date(1570184401056),
      );
      expect(report).toMatchObject({
        kind: 'status',
        callRecordId: 'call-record-1',
        agentId: '103_1111113',
        event: { provider: 'telecmi', status: 'completed', answered: true, durationSec: 13, direction: 'outbound', startedAt: new Date(1570184401056), endedAt: new Date(1570184414056) },
      });
    });

    it('4 Dec: the recording is kept as a file reference (never the download address), with the other side\'s number', () => {
      // TeleCMI's documented outgoing answered report, word for word: no `custom`, no `request_id`.
      const sample = { type: 'cdr', appid: 1111113, to: 9100000000, cmiuuid: '760df326-7f03-4b5d-b573-278dec867f13', status: 'answered', user: '103_1111113', time: 1570184401056, direction: 'outbound', answeredsec: 13, click_to_call: 'true', record: 'true', filename: '157018440105699392452463833_1111113.mp3' };
      const report = mapTeleCmiReport(sample, '1111113', new Date(1570184401056));
      expect(report).toMatchObject({
        kind: 'status',
        callRecordId: null,
        agentId: '103_1111113',
        otherPhone: '9100000000',
        event: { providerCallId: '760df326-7f03-4b5d-b573-278dec867f13', recordingUrl: 'telecmi-file:157018440105699392452463833_1111113.mp3' },
      });
      // 8 Dec: a JSON true (not the text "true") counts too.
      expect(mapTeleCmiReport({ ...sample, record: true }, '1111113', new Date(1570184401056))).toMatchObject({ event: { recordingUrl: 'telecmi-file:157018440105699392452463833_1111113.mp3' } });
      // No recording when it is off, the call was not answered or the name is not a plain file name.
      expect(mapTeleCmiReport({ ...sample, record: 'false' }, '1111113', new Date(1570184401056))).toMatchObject({ event: { recordingUrl: null } });
      expect(mapTeleCmiReport({ ...sample, status: 'missed' }, '1111113', new Date(1570184401056))).toMatchObject({ event: { recordingUrl: null } });
      expect(mapTeleCmiReport({ ...sample, filename: '../../etc/passwd.mp3' }, '1111113', new Date(1570184401056))).toMatchObject({ event: { recordingUrl: null } });
    });

    it('4 Dec: an answered incoming call keeps the caller (from), the agent (user) and its own call id', () => {
      const sample = { appid: 1111113, type: 'cdr', direction: 'inbound', cmiuuid: 'dbff2a12', user: '103_1111113', status: 'answered', to: 9100000000, from: 9200000000, time: 1570114729565, answeredsec: 117, team: 'Support_1111113', record: 'true', filename: '15700950846189478332012_1111113.mp3' };
      expect(mapTeleCmiReport(sample, '1111113', new Date(1570114729565))).toMatchObject({
        kind: 'status',
        callRecordId: null,
        agentId: '103_1111113',
        otherPhone: '9200000000',
        event: { providerCallId: 'telecmi:dbff2a12', direction: 'inbound', status: 'completed', durationSec: 117 },
      });
    });

    it('an outgoing missed call is no answer (the retry rules follow)', () => {
      const report = mapTeleCmiReport({ type: 'cdr', appid: 7, to: 9100000000, cmiuuid: 'deb1', status: 'missed', user: '103_7', time: 1570184113597, direction: 'outbound' }, '7', new Date(1570184113597));
      expect(report).toMatchObject({ kind: 'status', event: { status: 'no_answer', answered: false, durationSec: 0, providerCallId: 'deb1' } });
    });

    it('7 Dec: the agent\'s own leg (leg a) never says the PERSON answered; the person\'s leg (leg b) decides', () => {
      const base = { type: 'cdr', appid: 7, to: 9100000000, cmiuuid: 'c1', user: '103_7', time: 1570184401056, direction: 'outbound', answeredsec: 28 };
      const now = new Date(1570184401056);
      // Agent's browser connected and stayed 28 s while the person's phone rang unanswered: leg a "answered" is ignored.
      expect(mapTeleCmiReport({ ...base, leg: 'a', status: 'answered', hangup_reason: 'sent_bye' }, '7', now)).toMatchObject({ kind: 'ignored' });
      // The person's leg says missed: the call is no answer, 0 s of talk.
      expect(mapTeleCmiReport({ ...base, leg: 'b', status: 'missed', answeredsec: undefined, hangup_reason: 'recv_cancel' }, '7', now)).toMatchObject({
        kind: 'status',
        event: { status: 'no_answer', answered: false, durationSec: 0 },
      });
      // When the person did answer, leg b carries the real talk time.
      expect(mapTeleCmiReport({ ...base, leg: 'b', status: 'answered', answeredsec: 15 }, '7', now)).toMatchObject({
        kind: 'status',
        event: { status: 'completed', answered: true, durationSec: 15 },
      });
      // The agent never picked up (leg a missed): no answer too.
      expect(mapTeleCmiReport({ ...base, leg: 'a', status: 'missed', answeredsec: undefined }, '7', now)).toMatchObject({ kind: 'status', event: { answered: false } });
    });

    it('refuses everything without our app id, old or future reports (more than 24 h away) and junk numbers', () => {
      const missed = { appid: 7, type: 'cdr', direction: 'inbound', cmiuuid: 'x1', status: 'missed', from: 9110000000, time: 1570114018000 };
      expect(mapTeleCmiReport(missed, undefined, new Date(1570114018000))).toEqual({ kind: 'ignored', reason: 'app id not set' });
      expect(mapTeleCmiReport(missed, '7', new Date(1570114018000 + 25 * 3600_000))).toEqual({ kind: 'ignored', reason: 'report time out of range' });
      expect(mapTeleCmiReport({ ...missed, time: undefined }, '7', new Date(1570114018000))).toEqual({ kind: 'ignored', reason: 'no report time' });
      for (const from of ['12345', 'abc9110000000', '9110000000999999', '<script>']) {
        expect(mapTeleCmiReport({ ...missed, from }, '7', new Date(1570114018000))).toEqual({ kind: 'ignored', reason: 'missed call with no valid number' });
      }
      // A time sent in epoch seconds is read as seconds.
      expect(mapTeleCmiReport({ ...missed, time: 1570114018 }, '7', new Date(1570114018000))).toMatchObject({ kind: 'missed_inbound', at: new Date(1570114018000) });
      expect(plausiblePhone('+91 98123 00001')).toBe(true);
      expect(plausiblePhone('09812300001')).toBe(true);
    });

    describe('live ringing events (26 Dec 2026)', () => {
      const now = new Date(1_790_000_000_000);
      const waiting = { type: 'event', direction: 'inbound', status: 'waiting', cmiuuid: 'c1', conversation_uuid: 'v1', from: 9200000000, to: 8000000000, app_id: 7, time: 1_790_000_000_000 };

      it('TeleCMI\'s documented `waiting` event is a ring with the caller\'s number', () => {
        expect(mapTeleCmiReport(waiting, '7', now)).toEqual({ kind: 'ringing', leg: 'caller', callId: 'c1', conversationId: 'v1', callerPhone: '9200000000', agentId: null });
      });

      it('accepts other likely field names (caller / cli / number, agent_id, event / state)', () => {
        expect(mapTeleCmiReport({ type: 'event', appid: 7, event: 'ringing', caller: '+919200000000', uuid: 'x' }, '7', now)).toMatchObject({ kind: 'ringing', leg: 'caller', callerPhone: '+919200000000', callId: 'x', agentId: null });
        expect(mapTeleCmiReport({ type: 'event', app_id: 7, state: 'incoming', cli: '919200000000', agent_id: '103_7' }, '7', now)).toMatchObject({ kind: 'ringing', callerPhone: '919200000000', agentId: '103_7' });
        expect(mapTeleCmiReport({ app_id: 7, type: 'ringing', number: 9200000000 }, '7', now)).toMatchObject({ kind: 'ringing', callerPhone: '9200000000' });
      });

      it('the call TeleCMI makes to an agent is an agent ring (needs the conversation id; its number comes from the caller\'s event)', () => {
        const leg = { type: 'event', direction: 'outbound', status: 'ringing', cmiuuid: 'c2', conversation_uuid: 'v1', user: '103_7', team: 'sales', app_id: 7, time: 1_790_000_000_000 };
        expect(mapTeleCmiReport(leg, '7', now)).toEqual({ kind: 'ringing', leg: 'agent', callId: 'c2', conversationId: 'v1', callerPhone: null, agentId: '103_7' });
        expect(mapTeleCmiReport({ ...leg, conversation_uuid: undefined }, '7', now)).toEqual({ kind: 'ignored', reason: 'agent ring without a conversation id' });
      });

      it('click-to-call events (they carry `leg`) and outgoing events with no agent are not rings', () => {
        expect(mapTeleCmiReport({ ...waiting, direction: 'outbound', leg: 'a', status: 'started', user: '103_7' }, '7', now)).toEqual({ kind: 'ignored', reason: 'not a call report' });
        expect(mapTeleCmiReport({ ...waiting, direction: 'outbound', status: 'started' }, '7', now)).toEqual({ kind: 'ignored', reason: 'not a call report' });
      });

      it('answered / hangup events stay ignored, as before', () => {
        for (const status of ['answered', 'hangup', 'missed']) {
          expect(mapTeleCmiReport({ ...waiting, status }, '7', now)).toEqual({ kind: 'ignored', reason: 'not a call report' });
        }
      });

      it('refuses a ring with no valid number, another app, no app id set, or an old event', () => {
        expect(mapTeleCmiReport({ ...waiting, from: '12' }, '7', now)).toEqual({ kind: 'ignored', reason: 'ring with no valid number' });
        expect(mapTeleCmiReport({ ...waiting, from: undefined }, '7', now)).toEqual({ kind: 'ignored', reason: 'ring with no valid number' });
        expect(mapTeleCmiReport({ ...waiting, app_id: 8 }, '7', now)).toEqual({ kind: 'ignored', reason: 'another app' });
        expect(mapTeleCmiReport(waiting, undefined, now)).toEqual({ kind: 'ignored', reason: 'app id not set' });
        expect(mapTeleCmiReport(waiting, '7', new Date(1_790_000_000_000 + 6 * 60_000))).toEqual({ kind: 'ignored', reason: 'ring event out of range' });
      });

      it('an event with no time is taken as now, and no payload ever throws', () => {
        expect(mapTeleCmiReport({ ...waiting, time: undefined }, '7', now)).toMatchObject({ kind: 'ringing' });
        for (const junk of [{}, { type: 'event' }, { type: 5, status: {} }, { status: ['waiting'], from: {} }, { type: 'event', status: 'waiting', from: null, user: 3 }]) {
          expect(() => mapTeleCmiReport(junk as Record<string, unknown>, '7', now)).not.toThrow();
        }
      });
    });

    describe('documented CHUB events of an incoming call to a team (doc.telecmi.com/chub/docs, read 28 Dec 2026)', () => {
      const now = new Date(1634724629956);
      const base = { type: 'event', app_id: 2222223, conversation_uuid: '5202a928-07c3-4d32-a1a4-d304c9275971', custom: '{"crm": "true"}' };
      const waiting = { ...base, direction: 'inbound', status: 'waiting', cmiuuid: base.conversation_uuid, from: '440000000000', to: '440000000001', time: 1634724624830 };
      const legB = { ...base, leg: 'b', status: 'started', direction: 'outbound', team: 'Sales_2222223', user: '204_2222223', cmiuuid: 'f4c65be7-4b4d-4d38-8aa9-4392fab50bd8', from: '440000000000', time: 1634724629956 };
      const map = (p: Record<string, unknown>) => mapTeleCmiReport(p, '2222223', now);

      it('the caller waiting, then leg B started for each agent rung', () => {
        expect(map(waiting)).toMatchObject({ kind: 'ringing', leg: 'caller', callerPhone: '440000000000', conversationId: base.conversation_uuid });
        for (const user of ['204_2222223', '205_2222223']) {
          expect(map({ ...legB, user })).toEqual({ kind: 'ringing', leg: 'agent', callId: legB.cmiuuid, conversationId: base.conversation_uuid, callerPhone: null, agentId: user });
        }
      });

      it('leg B answered / hangup, and legs of a call we placed, are not rings', () => {
        for (const status of ['answered', 'hangup']) expect(map({ ...legB, status })).toMatchObject({ kind: 'ignored' });
        for (const extra of [{ request_id: 'r1' }, { extra_params: { click2call: 'true' } }, { extra_params: '{"click2call":"true"}' }, { callerid: '442000000000' }, { team: undefined }, { leg: 'a' }]) {
          expect(map({ ...legB, ...extra })).toEqual({ kind: 'ignored', reason: 'not a call report' });
        }
      });

      it('the shape kept of an event holds no phone number and no call id', () => {
        for (const event of [waiting, legB, { ...legB, user: '919812300001', status: '919812300001', '919812300001': 'x', k9812300001: 1 }]) {
          const shape = JSON.stringify(teleCmiLiveShape(event, '2222223'));
          expect(shape).not.toMatch(/\d{10}|5202a928|f4c65be7/);
        }
        expect(teleCmiLiveShape(legB, '2222223')).toMatchObject({ statusWord: 'started', direction: 'outbound', leg: 'b', hasTeam: true, callerPresent: true, agentField: 'user', agentId: '204_2222223', appIdMatch: true });
      });
    });

    it('ignores live events, another app and reports without a call id', () => {
      expect(mapTeleCmiReport({ type: 'event', appid: 7, cmiuuid: 'a' }, '7')).toMatchObject({ kind: 'ignored' });
      expect(mapTeleCmiReport({ type: 'cdr', appid: 8, cmiuuid: 'a', direction: 'inbound', status: 'missed', from: 9100000000 }, '7')).toEqual({ kind: 'ignored', reason: 'another app' });
      expect(mapTeleCmiReport({ type: 'cdr', appid: 7, direction: 'inbound', status: 'missed', from: 9100000000 }, '7')).toEqual({ kind: 'ignored', reason: 'no call id' });
    });
  });

  describe('recordings and agents (4 Dec)', () => {
    it('file names: plain .mp3 / .wav only', () => {
      expect(safeTeleCmiFilename('157018440105699392452463833_1111113.mp3')).toBe('157018440105699392452463833_1111113.mp3');
      expect(safeTeleCmiFilename('demo_1111113.wav')).toBe('demo_1111113.wav');
      for (const bad of ['../x.mp3', 'a/b.mp3', 'x.mp3?token=1', 'x.exe', '', 7, null, 'a..mp3']) expect(safeTeleCmiFilename(bad)).toBeNull();
    });

    it('builds the play address with the app id and secret only at download time', () => {
      const url = teleCmiRecordingDownloadUrl('telecmi-file:demo_1111113.wav', '1111113', 'sec ret');
      expect(url).toBe('https://piopiy.telecmi.com/v1/play?appid=1111113&token=sec+ret&file=demo_1111113.wav');
      expect(teleCmiRecordingDownloadUrl('telecmi-file:demo.wav', undefined, 's')).toBeNull();
      expect(teleCmiRecordingDownloadUrl('telecmi-file:demo.wav', '1', '')).toBeNull();
      expect(teleCmiRecordingDownloadUrl('https://evil.example/x.mp3', '1', 's')).toBeNull();
      expect(teleCmiRecordingDownloadUrl('telecmi-file:../x.mp3', '1', 's')).toBeNull();
    });

    it('the downloader fetches a TeleCMI file through the play address and refuses a JSON error answer', async () => {
      const env = { appId: process.env.TELECMI_APP_ID, secret: process.env.TELECMI_SECRET };
      process.env.TELECMI_APP_ID = '1111113';
      process.env.TELECMI_SECRET = 'app-secret';
      try {
        const audio = jest.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers({ 'content-type': 'audio/mpeg' }), arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer });
        const bytes = await new HttpRecordingDownloader(audio as never).download('telecmi-file:demo_1111113.mp3');
        expect([...bytes]).toEqual([1, 2, 3]);
        expect(audio).toHaveBeenCalledWith('https://piopiy.telecmi.com/v1/play?appid=1111113&token=app-secret&file=demo_1111113.mp3');
        const json = jest.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), arrayBuffer: async () => new ArrayBuffer(0) });
        await expect(new HttpRecordingDownloader(json as never).download('telecmi-file:demo_1111113.mp3')).rejects.toThrow(/not audio/);
        delete process.env.TELECMI_SECRET;
        await expect(new HttpRecordingDownloader(audio as never).download('telecmi-file:demo_1111113.mp3')).rejects.toThrow(/TELECMI_SECRET/);
      } finally {
        if (env.appId === undefined) delete process.env.TELECMI_APP_ID; else process.env.TELECMI_APP_ID = env.appId;
        if (env.secret === undefined) delete process.env.TELECMI_SECRET; else process.env.TELECMI_SECRET = env.secret;
      }
    });

    it('finds the calling phone set for a TeleCMI agent id', () => {
      const agents = teleCmiAgentMap('{"9812300001":"101_1111112","9812300002":"102_1111112"}');
      expect(teleCmiAgentPhone('102_1111112', agents)).toBe('9812300002');
      expect(teleCmiAgentPhone('999_1', agents)).toBeNull();
      expect(teleCmiAgentPhone(null, agents)).toBeNull();
    });
  });

  describe('click to call', () => {
    const agents = teleCmiAgentMap('{"+91 98123 00001":"101_1111112","bad":"x"}');

    it('reads the agent map by the 10-digit calling phone', () => {
      expect([...agents.entries()]).toEqual([['9812300001', '101_1111112']]);
    });

    it('asks TeleCMI to ring the agent, then the person, with our call record as the custom value', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: 200, msg: 'Call initiated', request_id: 'req-1' }) });
      const provider = new TeleCmiTelephonyProvider({} as never, {} as never, { secret: 'app-secret', agents, fetchImpl: fetchImpl as never });
      const result = await provider.initiateOutboundCall({ agentPhone: '+919812300001', customerPhone: '+919900011122', recordCall: true, metadata: { callRecordId: 'cr-1' } });
      expect(result).toMatchObject({ callId: 'req-1', status: 'initiated' });
      const [url, init] = fetchImpl.mock.calls[0];
      expect(url).toBe(TELECMI_CLICK_TO_CALL_URL);
      expect(JSON.parse(init.body)).toEqual({ agent_id: '101_1111112', token: 'app-secret', to: '9900011122', custom: 'cr-1' });
      expect(provider.getCapacity().vendor).toBe('telecmi');
    });

    it('on the newer chub platform (TELECMI_PLATFORM=chub): its own address and field names; a field agent has the mobile rung first', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: 200, msg: 'Call initiated', request_id: 'req-2' }) });
      const provider = new TeleCmiTelephonyProvider({} as never, {} as never, { secret: 'app-secret', agents, fetchImpl: fetchImpl as never, platform: 'chub' });
      const result = await provider.initiateOutboundCall({ agentPhone: '+919812300001', customerPhone: '+919900011122', recordCall: true, ringMode: 'mobile', metadata: { callRecordId: 'cr-2' } });
      expect(result).toMatchObject({ callId: 'req-2', status: 'initiated' });
      const [url, init] = fetchImpl.mock.calls[0];
      expect(url).toBe(TELECMI_CHUB_CLICK_TO_CALL_URL);
      expect(JSON.parse(init.body)).toEqual({
        user_id: '101_1111112', secret: 'app-secret', to: 919900011122, extra_params: { custom: 'cr-2' }, webrtc: false, followme: true,
      });
    });

    it('on chub, office staff take the call in the browser: nothing rings on a personal phone (also the default)', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ code: 200, msg: 'Call initiated', request_id: 'req-3' }) });
      const provider = new TeleCmiTelephonyProvider({} as never, {} as never, { secret: 'app-secret', agents, fetchImpl: fetchImpl as never, platform: 'chub' });
      await provider.initiateOutboundCall({ agentPhone: '+919812300001', customerPhone: '+919900011122', recordCall: true, ringMode: 'browser', metadata: { callRecordId: 'cr-3' } });
      await provider.initiateOutboundCall({ agentPhone: '+919812300001', customerPhone: '+919900011122', recordCall: true, metadata: { callRecordId: 'cr-4' } });
      for (const call of fetchImpl.mock.calls) {
        expect(JSON.parse(call[1].body)).toMatchObject({ webrtc: true, followme: false });
      }
    });

    it('says why when the agent has no TeleCMI id, the secret is missing or TeleCMI refuses', async () => {
      const refused = jest.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ code: 401, msg: 'Authentication failed' }) });
      const noAgent = new TeleCmiTelephonyProvider({} as never, {} as never, { secret: 's', agents, fetchImpl: refused as never });
      expect(await noAgent.initiateOutboundCall({ agentPhone: '+919000000000', customerPhone: '+919900011122' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/No TeleCMI agent/) });
      const noSecret = new TeleCmiTelephonyProvider({} as never, {} as never, { secret: '', agents, fetchImpl: refused as never });
      expect(await noSecret.initiateOutboundCall({ agentPhone: '+919812300001', customerPhone: '+919900011122' })).toMatchObject({ status: 'failed', error: 'TELECMI_SECRET is not set' });
      const provider = new TeleCmiTelephonyProvider({} as never, {} as never, { secret: 's', agents, fetchImpl: refused as never });
      expect(await provider.initiateOutboundCall({ agentPhone: '+919812300001', customerPhone: '+919900011122' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/refused the call \(401: Authentication failed\)/) });
    });
  });
});
