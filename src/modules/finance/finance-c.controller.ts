import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { BankCreditFixService, CorrectCreditInput } from './bank-credit-fix.service';
import { BankDaysService } from './bank-days.service';
import { SalaryAccountInput, StaffSalaryAccountService } from './staff-salary-account.service';
import { FinanceRefundsService } from './finance-refunds.service';

type AuthedRequest = Request & { user: JwtPayload };

/**
 * Finance must-haves before go-live (5 Dec 2026): correct or void a statement credit typed
 * wrongly, reopen a closed bank day, the opening bank balance, and staff salary accounts.
 * Finance and the CEO only (Managers see no money; nobody else any of this). Every write is
 * audit-logged in the services; the CEO-only parts (voiding a matched credit, changing the
 * opening balance once set) are checked there.
 */
@Controller('finance')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo', 'finance')
@UseInterceptors(PiiMaskingInterceptor)
export class FinanceCController {
  constructor(
    private readonly credits: BankCreditFixService,
    private readonly days: BankDaysService,
    private readonly salaryAccounts: StaffSalaryAccountService,
    private readonly refunds: FinanceRefundsService,
  ) {}

  /** P2-05: Finance asks the CEO to cancel an approved refund (it goes to the CEO's Refund approvals). */
  @Post('refunds/:ref/ask-ceo-cancel')
  @RequireRoles('ceo', 'finance')
  @HttpCode(HttpStatus.OK)
  askCeoToCancel(@Param('ref') ref: string, @Body() body: { reason?: unknown }, @Req() req: AuthedRequest) {
    return this.refunds.askCeoToCancel(req.user.sub, ref, body ?? {});
  }

  /** P2-05: the CEO keeps a refund Finance asked to cancel (the CEO cancels it with Reject instead). */
  @Post('refunds/:ref/keep')
  @RequireRoles('ceo')
  @HttpCode(HttpStatus.OK)
  keepRefund(@Param('ref') ref: string, @Body() body: { note?: unknown }, @Req() req: AuthedRequest) {
    return this.refunds.keepRefund(req.user.sub, ref, body ?? {});
  }

  @Post('bank-credits/:id/correct')
  @RequireRoles('ceo', 'finance')
  @HttpCode(HttpStatus.OK)
  correctCredit(@Param('id') id: string, @Body() body: CorrectCreditInput, @Req() req: AuthedRequest) {
    return this.credits.correct(id, body ?? {}, req.user.sub);
  }

  @Post('bank-credits/:id/void')
  @RequireRoles('ceo', 'finance')
  @HttpCode(HttpStatus.OK)
  voidCredit(@Param('id') id: string, @Body() body: { reason?: unknown }, @Req() req: AuthedRequest) {
    return this.credits.voidCredit(id, body ?? {}, req.user.sub);
  }

  @Get('bank-credits/:id/voided-payments')
  @RequireRoles('ceo', 'finance')
  voidedPayments(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.credits.voidedPayments(id, req.user.sub);
  }

  @Post('bank-credits/:id/relink-voided')
  @RequireRoles('ceo', 'finance')
  @HttpCode(HttpStatus.OK)
  relinkVoided(@Param('id') id: string, @Body() body: { paymentId?: unknown }, @Req() req: AuthedRequest) {
    return this.credits.relinkVoided(id, body ?? {}, req.user.sub);
  }

  /** CEO (checked in the service): void the statement credit a payment was matched to (C-Payments). */
  @Post('payments/:paymentId/void-bank-credit')
  @RequireRoles('ceo', 'finance')
  @HttpCode(HttpStatus.OK)
  voidCreditOfPayment(@Param('paymentId') paymentId: string, @Body() body: { reason?: unknown }, @Req() req: AuthedRequest) {
    return this.credits.voidCreditOfPayment(paymentId, body ?? {}, req.user.sub);
  }

  @Post('bank/reopen-day')
  @RequireRoles('ceo', 'finance')
  @HttpCode(HttpStatus.OK)
  reopenDay(@Body() body: { day?: unknown; reason?: unknown }, @Req() req: AuthedRequest) {
    return this.days.reopenDay(body ?? {}, req.user.sub);
  }

  @Get('bank/opening-balance')
  @RequireRoles('ceo', 'finance')
  openingBalance() {
    return this.days.openingBalance();
  }

  @Put('bank/opening-balance')
  @RequireRoles('ceo', 'finance')
  setOpeningBalance(@Body() body: { day?: unknown; amountPaise?: unknown; note?: unknown; reason?: unknown }, @Req() req: AuthedRequest) {
    return this.days.setOpeningBalance(body ?? {}, req.user.sub);
  }

  @Get('staff-salary-accounts')
  @RequireRoles('ceo', 'finance')
  listSalaryAccounts(@Req() req: AuthedRequest) {
    return this.salaryAccounts.list(req.user.sub);
  }

  @Put('staff-salary-accounts/:staffId')
  @RequireRoles('ceo', 'finance')
  setSalaryAccount(@Param('staffId') staffId: string, @Body() body: SalaryAccountInput, @Req() req: AuthedRequest) {
    return this.salaryAccounts.set(staffId, body ?? {}, req.user.sub);
  }

  @Post('staff-salary-accounts/:staffId/reveal')
  @RequireRoles('ceo', 'finance')
  @HttpCode(HttpStatus.OK)
  revealSalaryAccount(@Param('staffId') staffId: string, @Req() req: AuthedRequest) {
    return this.salaryAccounts.reveal(staffId, req.user.sub);
  }
}
