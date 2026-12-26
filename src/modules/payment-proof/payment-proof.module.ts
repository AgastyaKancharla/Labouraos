import { Module } from '@nestjs/common';
import { PaymentModule } from '../payment/payment.module';
import { BusinessPaymentProofController, JobSeekerPaymentProofController } from './payment-proof.controller';

/**
 * Payment proof (owner, 27 Dec 2026): the routes of the "Payment proof" form on a person's page. The service itself is provided
 * by PaymentModule (the pay page and the WhatsApp inbox use it too, and it needs PaymentService).
 */
@Module({
  imports: [PaymentModule],
  controllers: [JobSeekerPaymentProofController, BusinessPaymentProofController],
})
export class PaymentProofModule {}
