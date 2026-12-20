import { Injectable } from '@nestjs/common';

/** The time contact outcomes use; tests replace it to move the clock. */
@Injectable()
export class ContactOutcomeClock {
  now(): Date {
    return new Date();
  }
}
