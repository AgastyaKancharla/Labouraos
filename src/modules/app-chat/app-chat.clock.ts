import { Injectable } from '@nestjs/common';

/** The time the app chat uses (hand-off hours, message times); tests replace it to move the clock. */
@Injectable()
export class AppChatClock {
  now(): Date {
    return new Date();
  }
}
