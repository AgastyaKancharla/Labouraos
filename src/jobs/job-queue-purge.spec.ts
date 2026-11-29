import type Redis from 'ioredis';
import { DEFAULT_JOB_OPTIONS, LABOURA_JOBS_QUEUE, purgeFinishedJobs } from './job-queue';

/** A tiny in-memory stand-in for the four plain Redis commands the clean-up uses. */
function fakeRedis(completed: number, failed: number) {
  const keys = new Set<string>();
  const sets: Record<string, string[]> = {
    [`bull:${LABOURA_JOBS_QUEUE}:completed`]: [],
    [`bull:${LABOURA_JOBS_QUEUE}:failed`]: [],
  };
  const fill = (set: string, n: number, from: number) => {
    for (let i = 0; i < n; i++) {
      const id = String(from + i);
      sets[set].push(id); // oldest first, like a ZSET scored by finish time
      keys.add(`bull:${LABOURA_JOBS_QUEUE}:${id}`);
      keys.add(`bull:${LABOURA_JOBS_QUEUE}:${id}:logs`);
    }
  };
  fill(`bull:${LABOURA_JOBS_QUEUE}:completed`, completed, 1);
  fill(`bull:${LABOURA_JOBS_QUEUE}:failed`, failed, 1_000_000);
  const client = {
    zcard: jest.fn(async (set: string) => sets[set].length),
    zrange: jest.fn(async (set: string, start: string, stop: string) => sets[set].slice(Number(start), Number(stop) + 1)),
    del: jest.fn(async (...ks: string[]) => ks.filter((k) => keys.delete(k)).length),
    zrem: jest.fn(async (set: string, ...ids: string[]) => {
      const before = sets[set].length;
      sets[set] = sets[set].filter((id) => !ids.includes(id));
      return before - sets[set].length;
    }),
    eval: jest.fn(),
    evalsha: jest.fn(),
  };
  return { client, keys, sets };
}

describe('Finished jobs never pile up in Redis (29 Nov: free Key Value full, no job ran)', () => {
  it('every job leaves Redis when it completes, and only the last 100 failures are kept', () => {
    expect(DEFAULT_JOB_OPTIONS).toEqual({ removeOnComplete: true, removeOnFail: 100 });
  });

  it('start-up clean-up deletes every completed job and failed jobs beyond the newest 100, with their keys', async () => {
    const { client, keys, sets } = fakeRedis(1_234, 150);
    const deleted = await purgeFinishedJobs(client as unknown as Redis);

    expect(deleted).toBe(1_234 + 50);
    expect(sets[`bull:${LABOURA_JOBS_QUEUE}:completed`]).toHaveLength(0);
    // The newest 100 failures stay (the oldest 50 went).
    expect(sets[`bull:${LABOURA_JOBS_QUEUE}:failed`]).toHaveLength(100);
    expect(sets[`bull:${LABOURA_JOBS_QUEUE}:failed`][0]).toBe(String(1_000_000 + 50));
    expect(keys.has(`bull:${LABOURA_JOBS_QUEUE}:1`)).toBe(false);
    expect(keys.has(`bull:${LABOURA_JOBS_QUEUE}:1:logs`)).toBe(false);
    expect(keys.has(`bull:${LABOURA_JOBS_QUEUE}:${1_000_000 + 149}`)).toBe(true);
  });

  it('never uses a Lua script, because Redis refuses scripts while it is over maxmemory', async () => {
    const { client } = fakeRedis(10, 0);
    await purgeFinishedJobs(client as unknown as Redis);
    expect(client.eval).not.toHaveBeenCalled();
    expect(client.evalsha).not.toHaveBeenCalled();
  });

  it('works in batches and does nothing when there is nothing to delete', async () => {
    const big = fakeRedis(1_200, 0);
    await purgeFinishedJobs(big.client as unknown as Redis);
    expect(big.client.del.mock.calls.length).toBe(3); // 500 + 500 + 200

    const empty = fakeRedis(0, 40);
    expect(await purgeFinishedJobs(empty.client as unknown as Redis)).toBe(0);
    expect(empty.client.del).not.toHaveBeenCalled();
  });
});
