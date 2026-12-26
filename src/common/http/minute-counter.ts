/** How many requests one address or account made in its running minute. In memory, per process; idle ones are forgotten. */
export class MinuteCounter {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(private readonly most = 50_000) {}

  /** Counts this request; true while it is within the limit. */
  within(key: string, limit: number, now: number = Date.now()): boolean {
    let window = this.windows.get(key);
    if (!window || now - window.start >= 60_000) {
      if (!window && this.windows.size >= this.most) {
        for (const [old, w] of this.windows) if (now - w.start >= 60_000) this.windows.delete(old);
      }
      window = { start: now, count: 0 };
      this.windows.set(key, window);
    }
    window.count += 1;
    return window.count <= limit;
  }
}
