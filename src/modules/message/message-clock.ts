import { Injectable } from '@nestjs/common';

/** The time the missed-call message uses; tests replace it to move the clock. */
@Injectable()
export class MessageClock {
  now(): Date {
    return new Date();
  }
}
