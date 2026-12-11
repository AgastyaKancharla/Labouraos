import { Injectable, Logger, Optional } from '@nestjs/common';
import { CustomerNotificationService } from '../customer-notification/customer-notification.service';
import { SignupReminder, SignupReminderSender } from './signup-reminder.port';
import { SignupWhatsAppNudgeService } from './signup-whatsapp-nudge.service';

/**
 * Sends the sign-up reminders for real (21 Nov fixes: "reminders are actually
 * sent"): the customer app inbox plus a push, through the customer
 * notification service, which applies quiet hours, the daily cap and the
 * person's switches. Never a contact attempt (C17).
 *
 * 10 Dec 2026 (owner: "whole WhatsApp messages should go as per the flow"):
 * the same reminder also goes on WhatsApp where a message fits the step
 * (signup-whatsapp-nudge.service.ts), once per person and step. WhatsApp goes
 * first, so a push problem never holds it back; a WhatsApp problem never stops
 * the push.
 */
@Injectable()
export class CustomerSignupReminderSender implements SignupReminderSender {
  private readonly logger = new Logger(CustomerSignupReminderSender.name);

  constructor(
    private readonly notifications: CustomerNotificationService,
    @Optional() private readonly whatsapp?: SignupWhatsAppNudgeService,
  ) {}

  async sendSignupReminder(reminder: SignupReminder): Promise<void> {
    if (this.whatsapp) {
      try {
        await this.whatsapp.nudge(reminder);
      } catch (error) {
        this.logger.warn(`WhatsApp sign-up reminder ${reminder.trackerId} failed: ${(error as Error).message}`);
      }
    }
    await this.notifications.notify(
      { accountId: reminder.accountId, profileId: reminder.profileId },
      'signup_reminder',
      { stepsLeft: String(Math.max(1, reminder.missing.length)) },
      { dedupeKey: reminder.dedupeKey, data: { trackerId: reminder.trackerId, stage: reminder.stage } },
    );
  }
}
