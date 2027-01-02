import { linkChannel } from '../message/link-channel';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';
import { PaymentService } from './payment.service';
import { BankStatementImportService } from './bank-statement-import.service';
import { MAX_PDF_BYTES } from './statement-pdf-text';
import { PaymentFilterDto } from './dto/payment-filter.dto';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { Response } from 'express';
import { UpiCollectionService } from './upi-collection.service';
import { RecordPayoutDto } from './dto/record-payout.dto';
import { PaymentReceiptGuard } from './payment-receipt.guard';
import { Public } from '../../common/rbac/public.decorator';
import { publicPageLink, wantsHtml } from '../../common/public-pages';
import { renderReceiptPage } from './receipt-page';
import { PRINTABLE_PAGE_CSP } from '../../common/printable-page';
import { legalCompanyFrom } from '../legal/legal-document.service';
import { PricingService } from '../pricing/pricing.service';
import { maskPublicPhone } from '../job-seeker/registration-journey';
import { isValidPaymentInvoiceToken } from './payment-invoice-link';
import { buildPaymentInvoice, paymentHasInvoice } from './payment-invoice';
import { renderInvoicePage } from '../placement/invoice-page';
import { mockPaymentToolsAllowed } from './payment-mode';
import { assertUtrShape } from '../../common/money/utr-registry';

@Controller('payments')
@UseInterceptors(PiiMaskingInterceptor)
export class PaymentController {
  constructor(
    private readonly paymentService: PaymentService,
    private readonly upiCollectionService: UpiCollectionService,
    private readonly pricing: PricingService,
    private readonly statements: BankStatementImportService,
  ) {}

  @Get('request/:token')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async paymentRequestPage(
    @Param('token') token: string,
    @Headers('accept') accept: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    // Links already sent by SMS open the new phone page (P05b) in a browser.
    if (wantsHtml(accept)) {
      res.redirect(302, publicPageLink('payment', token));
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return this.upiCollectionService.getPaymentPage(token);
  }

  /** The public payment page's data (P05b): state, amount, the fee breakdown and the UPI QR while it is unpaid. */
  @Get('request/:token/summary')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  async paymentRequestSummary(@Param('token') token: string) {
    return this.upiCollectionService.getPublicSummary(token);
  }

  /**
   * The payer opens this with the signed token from their receipt link; staff
   * need a login with the CEO or Finance role (Managers see no money).
   */
  @Get(':id/receipt')
  @UseGuards(PaymentReceiptGuard)
  @RequireRoles('ceo', 'finance')
  async getPaymentReceipt(
    @Param('id') id: string,
    @Headers('accept') accept: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const payment = await this.paymentService.findById(id);
    if (wantsHtml(accept)) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'private, no-store');
      // The print button's own script is allowed by its hash; nothing else runs on this page.
      res.setHeader('Content-Security-Policy', PRINTABLE_PAGE_CSP);
      const company = legalCompanyFrom(await this.pricing.current());
      const payer = payment.jobSeeker ?? payment.business ?? null;
      const payerPhone = payment.jobSeeker?.phone ?? null;
      return renderReceiptPage({
        paymentCode: payment.code, amountPaise: payment.amount, status: payment.status,
        confirmedAt: payment.confirmedAt, type: payment.type,
        forInterviews: await this.paymentService.paidForInterviews(payment),
        laterVacancy: payment.laterVacancy,
        firstPaymentPrices: await this.pricing.firstPaymentPrices(),
        payerName: payer && 'name' in payer ? payer.name : null,
        payerCode: payer && 'code' in payer ? payer.code : null,
        payerPhoneMasked: payerPhone ? maskPublicPhone(payerPhone) : null,
        method: payment.method,
        bankReferenceLast4: payment.bankUtr ? payment.bankUtr.slice(-4) : null,
        company: {
          legalName: company.legalName,
          registeredOffice: company.registeredOffice,
          cin: company.cin,
          gstin: company.gstin,
          supportLine: company.grievanceOfficerPhone ? `Questions: ${company.grievanceOfficerPhone}` : null,
        },
      });
    }
    return {
      paymentId: payment.id,
      paymentCode: payment.code,
      amountPaise: payment.amount,
      status: payment.status,
      confirmedAt: payment.confirmedAt,
      type: payment.type,
      receiptType: 'registration_receipt',
      note: 'Registration receipt. No GST is added to this fee.',
    };
  }

  /**
   * The invoice on a business's own payment (the ₹499 first hire, with or without the guarantee), opened with
   * a signed link: staff browser tabs carry no login header. A payment id without the token opens nothing.
   */
  @Get(':id/invoice')
  @Public('token page: staff and the business open the first-hire invoice with the signed link token')
  async getPaymentInvoice(
    @Param('id') id: string,
    @Query('token') token: string | undefined,
    @Headers('accept') accept: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!isValidPaymentInvoiceToken(id, token)) throw new ForbiddenException('This invoice link is not valid');
    const payment = await this.paymentService.findById(id);
    if (!paymentHasInvoice(payment)) throw new NotFoundException('This payment has no invoice');
    const invoice = buildPaymentInvoice(payment, await this.pricing.current());
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    if (wantsHtml(accept)) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return renderInvoicePage(invoice);
    }
    return invoice;
  }

  /**
   * Finance re-sends an unpaid placement fee's link from Invoices ("Send reminder").
   * L8: only Finance, the CEO and the agent who holds the account (the
   * business's account agent, or the agent who registered the job seeker)
   * may send it, so nobody can make Laboura text a business they do not handle.
   */
  @Post(':id/resend')
  @UseGuards(JwtAuthGuard, RbacGuard)
  // Rev 211: the CEO has no send buttons; Finance and the account's agent do.
  @RequireRoles('call_agent', 'field_agent', 'finance')
  async resendPayment(@Param('id') id: string, @Req() req: Request & { user: JwtPayload }, @Body('channel') channel?: unknown) {
    if (req.user.role === 'call_agent' || req.user.role === 'field_agent') {
      await this.upiCollectionService.assertAccountAgentForPayment(id, req.user.sub);
    }
    return this.upiCollectionService.resendRequest(id, undefined, undefined, undefined, linkChannel(channel));
  }

  /** "Copy link" beside "Send reminder" (23 Dec 2026): same roles and account rule as the resend; sends nothing. */
  @Post(':id/resend/copy')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('call_agent', 'field_agent', 'finance')
  async copyResendLink(@Param('id') id: string, @Req() req: Request & { user: JwtPayload }) {
    if (req.user.role === 'call_agent' || req.user.role === 'field_agent') {
      await this.upiCollectionService.assertAccountAgentForPayment(id, req.user.sub);
    }
    return this.upiCollectionService.copyRequestLink(id, req.user.sub);
  }

  /** Owner, 19 Dec 2026: kept for pages still open; the plan is the agent's, so only the plan already set is accepted (else 409). */
  @Post('request/:token/first-hire-plan')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  @HttpCode(HttpStatus.OK)
  async chooseFirstHirePlan(@Param('token') token: string, @Body('plan') plan: unknown) {
    return this.upiCollectionService.chooseFirstHirePlanByLink(token, plan);
  }

  @Post('request/:token/utr-hint')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  @HttpCode(HttpStatus.OK)
  async savePaymentUtrHint(@Param('token') token: string, @Body('utr') utr: unknown) {
    return this.upiCollectionService.saveUtrHint(token, utr);
  }

  @Post('request/:token/card')
  @Public('token page: the job seeker, business or partner proves who they are with the link token')
  @HttpCode(HttpStatus.OK)
  async payByCard(
    @Param('token') token: string,
    @Headers('accept') accept: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    // INF-1: the page token is resolved to its request first (never the UPI reference).
    const result = await this.upiCollectionService.payByCard(token);
    if (accept?.includes('text/html')) {
      res.redirect(result.paymentLink);
      return;
    }
    return result;
  }

  @Post('bank-feed/webhook')
  @Public('webhook: the sender is checked by its signature, not a staff login')
  @HttpCode(HttpStatus.OK)
  async bankFeedWebhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-bank-signature') bankSig?: string,
    @Headers('x-bank-feed-signature') bankFeedSig?: string,
    @Headers('x-signature') sig?: string,
    @Headers('x-webhook-signature') webhookSig?: string,
  ) {
    const signature = bankSig || bankFeedSig || sig || webhookSig;
    return this.paymentService.handleBankFeedWebhook(req.rawBody, signature);
  }

  @Post('bank-credits')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'write')
  @RequireRoles('ceo', 'finance')
  async recordBankCredit(
    @Body()
    body: {
      bankUtr: string;
      amountPaise: number;
      receivedAt: string;
      payerName?: string;
      payerVpaMasked?: string;
      remark?: string;
    },
    @Req() req: Request & { user: JwtPayload },
  ) {
    // 5 Dec 2026 (S9): the one UTR shape check every money form uses (spaces from a statement ignored).
    if (typeof body?.bankUtr === 'string' && body.bankUtr.trim()) assertUtrShape(body.bankUtr);
    return this.paymentService.recordManualBankCredit(body, req.user.sub);
  }

  /**
   * 10 Dec 2026: what a bank statement would add, line by line. Adds nothing. 28 Dec 2026 (B08): the file can also be the AU PDF as
   * downloaded (multipart: `file`, and `password` for a locked PDF), read on our own server; the CSV text still works as `{ csv }`.
   * CEO and Finance only (no path parameter, so nothing to register as service-scoped).
   */
  @Post('bank-credits/statement/preview')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'write')
  @RequireRoles('ceo', 'finance')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_PDF_BYTES } }))
  async previewStatement(@Body() body: { csv?: unknown; password?: unknown }, @UploadedFile() file?: { buffer: Buffer; originalname?: string; size?: number }) {
    return this.statements.preview({ csv: body?.csv, file, password: body?.password });
  }

  /** 10 Dec 2026: adds every new credit of a bank statement, each through the same checks as a typed one; keeps the money-out lines. */
  @Post('bank-credits/statement/import')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'write')
  @RequireRoles('ceo', 'finance')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_PDF_BYTES } }))
  async importStatement(
    @Body() body: { csv?: unknown; password?: unknown; acceptDifference?: unknown },
    @UploadedFile() file: { buffer: Buffer; originalname?: string; size?: number } | undefined,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.statements.import({ csv: body?.csv, file, password: body?.password, acceptDifference: body?.acceptDifference }, req.user.sub);
  }

  @Get('bank-credits')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'read')
  @RequireRoles('ceo', 'finance')
  async listBankCredits(@Query('status') status?: string) {
    return this.paymentService.listBankCredits({ status });
  }

  @Post('bank-credits/:id/ignore')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'write')
  @RequireRoles('ceo', 'finance')
  async ignoreBankCredit(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.paymentService.ignoreBankCredit(id, body.reason, req.user.sub);
  }

  /** CEO only: put a set-aside credit back to unmatched, with a reason (owner decision 14 Nov). */
  @Post('bank-credits/:id/undo-set-aside')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'write')
  @RequireRoles('ceo')
  async undoSetAside(
    @Param('id') id: string,
    @Body() body: { reason?: string },
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.paymentService.undoSetAside(id, body?.reason ?? '', req.user.sub);
  }

  @Get('review-flags')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'read')
  @RequireRoles('ceo', 'finance')
  async listReviewFlags(@Query('status') status?: string) {
    return this.paymentService.listPaymentMismatchFlags(status);
  }

  @Post('review-flags/:id/resolve')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'write')
  @RequireRoles('ceo', 'finance')
  async resolveReviewFlag(
    @Param('id') id: string,
    @Body() body: { resolution: string; outcome?: string },
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.paymentService.resolvePaymentMismatchFlag(id, body?.resolution, req.user.sub, body?.outcome);
  }

  /** TDS businesses deducted from placement fees, with each certificate's status. */
  @Get('tds-receivables')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'read')
  @RequireRoles('ceo', 'finance')
  async listTdsReceivables(
    @Query('status') status?: string,
    @Query('placementId') placementId?: string,
  ) {
    return this.paymentService.listTdsReceivables({ status, placementId });
  }

  /** Refunds waiting for the CEO: above Finance's limit, outside the rules, or sent by Finance. */
  @Get('refunds/with-ceo')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'read')
  @RequireRoles('ceo', 'finance')
  async listRefundsWithCeo() {
    return this.paymentService.listRefundsWithCeo();
  }

  @Post(':id/reject-refund')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'write')
  @RequireRoles('ceo')
  async rejectRefund(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.paymentService.rejectRefund(id, req.user.sub, body?.reason);
  }

  /**
   * Match a bank credit to a payment. A placement fee that arrived short because the
   * business deducted TDS is confirmed by sending `tdsDeductedPaise` (exactly the short
   * amount) and `tdsNote` (the TDS section or a note); no TDS rate is assumed.
   */
  @Post(':id/confirm')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'write')
  @RequireRoles('ceo', 'finance')
  async confirmPayment(
    @Param('id') id: string,
    @Body() body: { bankCreditId: string; tdsDeductedPaise?: number; tdsNote?: string },
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.paymentService.confirmPaymentWithBankCredit(id, body.bankCreditId, req.user.sub, {
      tdsDeductedPaise: body.tdsDeductedPaise,
      tdsNote: body.tdsNote,
    });
  }

  @Get()
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'read')
  @RequireRoles('ceo', 'finance')
  async findAll(@Query() query: PaymentFilterDto) {
    return this.paymentService.findAll(query);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'read')
  @RequireRoles('ceo', 'finance')
  async findById(@Param('id') id: string) {
    return this.paymentService.findById(id);
  }

  @Post(':id/approve')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'write')
  @RequireRoles('ceo', 'finance')
  async approvePayment(
    @Param('id') id: string,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.paymentService.approvePayment(id, req.user.sub);
  }

  @Post(':id/record-payout')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'write')
  @RequireRoles('ceo', 'finance')
  async recordPayout(
    @Param('id') id: string,
    @Body() body: RecordPayoutDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    // 5 Dec 2026 (S9): the same UTR shape check as Finance's pay forms.
    if (typeof body?.bankUtr === 'string' && body.bankUtr.trim()) body.bankUtr = assertUtrShape(body.bankUtr);
    return this.paymentService.recordPayout(id, req.user.sub, body);
  }

  @Post(':id/reveal-payout-details')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequirePermission('payment', 'read')
  @RequireRoles('ceo', 'finance')
  async revealPayoutDetails(
    @Param('id') id: string,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.paymentService.revealPayoutDetails(id, req.user.sub);
  }

  /**
   * Collection webhook (activation and placement-fee payments). The signature is
   * verified over `req.rawBody`, the bytes the gateway sent, which requires
   * `rawBody: true` at app creation (see main.ts).
   */
  @Post('webhook')
  @Public('webhook: the sender is checked by its signature, not a staff login')
  async webhook(
    @Body() body: Record<string, unknown>,
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-signature') xSig?: string,
    @Headers('x-razorpay-signature') rzpSig?: string,
    @Headers('x-webhook-signature') webhookSig?: string,
  ) {
    const signature = xSig || rzpSig || webhookSig;
    return this.paymentService.handleWebhook(body, signature, req.rawBody);
  }

  @Post('mock/simulate-webhook')
  @Public('test-only mock webhook; 404 unless payments are in mock mode, and always in production')
  async simulateWebhook(@Body() body: Record<string, unknown>) {
    if (!mockPaymentToolsAllowed()) {
      throw new NotFoundException('Cannot POST /payments/mock/simulate-webhook');
    }
    return this.paymentService.simulateMockWebhook(body);
  }
}
