import { Injectable } from '@nestjs/common';

/** The time source of the letters and policy services; tests replace it (injectable clock, AGENTS rules). */
@Injectable()
export class HrClock {
  now(): Date {
    return new Date();
  }
}
