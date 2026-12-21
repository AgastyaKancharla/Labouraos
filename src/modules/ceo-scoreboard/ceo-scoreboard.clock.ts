import { Injectable } from '@nestjs/common';

/** The time the scoreboard uses for "today"; tests replace it to move the clock. */
@Injectable()
export class CeoScoreboardClock {
  now(): Date {
    return new Date();
  }
}
