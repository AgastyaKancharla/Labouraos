import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as express from 'express';
import { uploadGate } from './upload-gate';

/** Load check of 28 Dec 2026: photos wait their turn instead of filling the server's memory. */
describe('uploadGate', () => {
  let server: Server;
  const held: Array<() => void> = [];
  const start = async (room: number, waitMs: number) => {
    const app = express();
    app.use(uploadGate(room, waitMs));
    app.post('/photo', (_req, res) => { held.push(() => res.status(201).end()); });
    app.get('/page', (_req, res) => { res.status(200).end(); });
    server = createServer(app);
    await new Promise<void>((done) => server.listen(0, done));
  };
  const send = (method: string, path: string, headers: Record<string, string> = {}, body = '') =>
    new Promise<number>((done, fail) => {
      const req = request({ port: (server.address() as AddressInfo).port, method, path, headers }, (res) => { res.resume(); done(res.statusCode!); });
      req.on('error', fail);
      req.end(body);
    });
  const photo = () => send('POST', '/photo', { 'content-type': 'multipart/form-data; boundary=x', 'content-length': '60' }, 'x'.repeat(60));
  const soon = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 10)); expect(ok()).toBe(true); };
  afterEach(async () => { held.length = 0; server.closeAllConnections(); await new Promise((done) => server.close(done)); });

  it('the second photo is read when the first is stored; other pages never wait', async () => {
    await start(100, 5000);
    const [first, second] = [photo(), photo()];
    await soon(() => held.length === 1);
    expect(await send('GET', '/page')).toBe(200);
    expect(held).toHaveLength(1);
    held[0]!();
    await soon(() => held.length === 2);
    held[1]!();
    expect(await Promise.all([first, second])).toEqual([201, 201]);
  });

  it('nobody waits for ever: 429 when no place comes free, and the queue goes on', async () => {
    await start(100, 80);
    const first = photo();
    await soon(() => held.length === 1);
    expect(await photo()).toBe(429);
    held[0]!();
    expect(await first).toBe(201);
    const third = photo();
    await soon(() => held.length === 2);
    held[1]!();
    expect(await third).toBe(201);
  });
});
