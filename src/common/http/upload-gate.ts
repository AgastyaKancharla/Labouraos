import type { NextFunction, Request, Response } from 'express';

const MB = 1024 * 1024;
/** Photos and papers being read at the same moment, all people together. A photo needs about 3.5 times its size until it is stored. */
export const UPLOADS_AT_ONCE_BYTES = 100 * MB;
/** Longer than this nobody waits for a turn. */
export const UPLOAD_WAIT_MS = 30_000;

/**
 * Load test, 28 Dec 2026: 200 people sending a 2 MB photo at the same moment filled the server's memory (1.2 GB) and stopped it
 * for everybody. Here an upload waits, unread, until there is room; the phone only sees a slightly longer upload.
 */
export function uploadGate(room = UPLOADS_AT_ONCE_BYTES, waitMs = UPLOAD_WAIT_MS) {
  let used = 0;
  const waiting: Array<{ size: number; go: () => void }> = [];
  const next = () => {
    while (waiting.length > 0 && (used === 0 || used + waiting[0]!.size <= room)) waiting.shift()!.go();
  };
  return (req: Request, res: Response, proceed: NextFunction): void => {
    if (!/^multipart\/form-data/i.test(req.headers['content-type'] ?? '')) return proceed();
    const size = Number(req.headers['content-length']) || 5 * MB;
    let state: 'waiting' | 'reading' | 'over' = 'waiting';
    const turn = {
      size,
      go: () => {
        clearTimeout(timer);
        state = 'reading';
        used += size;
        proceed();
      },
    };
    const timer = setTimeout(() => {
      waiting.splice(waiting.indexOf(turn), 1);
      state = 'over';
      res.setHeader('Connection', 'close');
      res.status(429).json({ statusCode: 429, message: 'Many people are sending photos right now. Try again in a minute.' });
    }, waitMs);
    // Answered or gone: the place is free, whether it was being read or still waited.
    res.once('close', () => {
      clearTimeout(timer);
      if (state === 'reading') used -= size;
      else if (state === 'waiting') waiting.splice(waiting.indexOf(turn), 1);
      state = 'over';
      next();
    });
    waiting.push(turn);
    next();
  };
}
