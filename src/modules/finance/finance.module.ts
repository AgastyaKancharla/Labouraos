import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { AuditModule } from '../../common/audit/audit.module';
import { IdModule } from '../../common/id/id.module';
import { PricingModule } from '../pricing/pricing.module';
import { PaymentModule } from '../payment/payment.module';
import { AttendanceModule } from '../attendance/attendance.module';
import { NotificationModule } from '../notification/notification.module';
import { RefundModule } from '../refund/refund.module';
import { MonthLockModule } from '../month-lock/month-lock.module';
import { ReviewFlagModule } from '../review-flag/review-flag.module';
import { CustomerNotificationModule } from '../customer-notification/customer-notification.module';
import { FinanceController } from './finance.controller';
import { ExpenseService } from './expense.service';
import { FinancePayoutsService } from './finance-payouts.service';
import { FinanceBooksService } from './finance-books.service';
import { FinanceHomeService } from './finance-home.service';
import { EXPENSE_BILL_STORAGE, expenseBillStorageFactory } from './expense-bill.storage';
import { FinanceBController } from './finance-b.controller';
import { PayrollSelfController } from './payroll-self.controller';
import { PayrollCorrectionsController } from './payroll-corrections.controller';
import { PayrollService } from './payroll.service';
import { MonthEndService } from './month-end.service';
import { FinanceTaxService } from './finance-tax.service';
import { FinanceReportsService } from './finance-reports.service';
import { FinanceInvoiceActionsService } from './finance-invoice-actions.service';
import { FinanceRefundsService } from './finance-refunds.service';
import { FinanceCController } from './finance-c.controller';
import { CaPackController } from './ca-pack.controller';
import { CaPackService } from './ca-pack.service';
import { BankCreditFixService } from './bank-credit-fix.service';
import { BankDaysService } from './bank-days.service';
import { StaffSalaryAccountService } from './staff-salary-account.service';
import { StatutoryController } from './statutory.controller';
import { StatutoryService } from './statutory.service';
import { SettlementController } from './settlement.controller';
import { SettlementService } from './settlement.service';

/** Phase 22: the Finance back office, parts A and B (specs/phase-22.md). */
@Module({
  imports: [PrismaModule, AuditModule, IdModule, PricingModule, PaymentModule, AttendanceModule, NotificationModule, RefundModule, MonthLockModule, ReviewFlagModule, CustomerNotificationModule],
  controllers: [FinanceController, FinanceBController, FinanceCController, CaPackController, PayrollSelfController, PayrollCorrectionsController, StatutoryController, SettlementController],
  providers: [
    ExpenseService,
    FinancePayoutsService,
    FinanceBooksService,
    FinanceHomeService,
    PayrollService,
    MonthEndService,
    FinanceTaxService,
    CaPackService,
    FinanceReportsService,
    FinanceRefundsService,
    FinanceInvoiceActionsService,
    BankCreditFixService,
    BankDaysService,
    StaffSalaryAccountService,
    StatutoryService,
    SettlementService,
    { provide: EXPENSE_BILL_STORAGE, useFactory: expenseBillStorageFactory },
  ],
  exports: [ExpenseService, FinancePayoutsService, FinanceBooksService, PayrollService, StatutoryService],
})
export class FinanceModule {}
