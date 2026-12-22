import { Injectable } from '@nestjs/common';

/** The time the runtime switches use for their cache; tests replace it to move the clock. */
@Injectable()
export class RuntimeSwitchClock {
  now(): Date {
    return new Date();
  }
}
