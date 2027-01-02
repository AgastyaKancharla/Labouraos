import { BusyGate } from './busy-gate';

describe('BusyGate', () => {
  it('runs a few at once, the others in turn, and refuses when too many wait', async () => {
    const gate = new BusyGate(2, 2);
    let now = 0;
    let most = 0;
    const free: (() => void)[] = [];
    const work = () => gate.run(async () => { now += 1; most = Math.max(most, now); await new Promise<void>((r) => free.push(r)); now -= 1; return 'done'; });
    const four = [work(), work(), work(), work()];
    await expect(work()).rejects.toThrow('Try again in a minute');
    for (let i = 0; i < 4; i += 1) { await new Promise((r) => setImmediate(r)); free.shift()?.(); }
    expect(await Promise.all(four)).toEqual(['done', 'done', 'done', 'done']);
    expect(most).toBe(2);
  });

  it('a failed one gives its place back', async () => {
    const gate = new BusyGate(1, 0);
    await expect(gate.run(async () => { throw new Error('no'); })).rejects.toThrow('no');
    expect(await gate.run(async () => 1)).toBe(1);
  });
});
