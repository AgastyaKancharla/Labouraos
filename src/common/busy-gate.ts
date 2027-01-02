import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Lets only a few heavy reads run at the same moment; the others wait their turn, and when too many wait the next one is told
 * to try again. Load test, 27 Dec 2026: fifty people opening "Jobs" together filled the server's memory and stopped it for
 * the office too. A short wait is always better than that.
 */
export class BusyGate {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly atOnce: number, private readonly mayWait: number) {}

  /** Nobody works or waits here. */
  get idle(): boolean {
    return this.running === 0 && this.waiting.length === 0;
  }

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.running >= this.atOnce) {
      if (this.waiting.length >= this.mayWait) {
        // 429, not 503: it is the plan working, not a fault that has to wake somebody up.
        throw new HttpException('Many people are using Laboura right now. Try again in a minute.', HttpStatus.TOO_MANY_REQUESTS);
      }
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.running += 1;
    }
    try {
      return await work();
    } finally {
      // The place goes straight to the next one waiting, so nobody new can slip in between.
      const next = this.waiting.shift();
      if (next) next();
      else this.running -= 1;
    }
  }
}
