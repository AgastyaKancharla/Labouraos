import { Controller, Get, Logger, Query, Req, Res, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { CaPackFile, CaPackService } from './ca-pack.service';
import { renderInvoicePdf } from './ca-pack/invoice-pdf';
import { ZipStreamWriter } from './ca-pack/zip-writer';

type AuthedRequest = Request & { user: JwtPayload };

/**
 * The month-end pack for the CA (read only). Finance and the CEO only: a Manager, Team Lead or agent is
 * refused by the role guard. Every download writes an audit row before it starts. The Finance person
 * saves the files into the shared Drive folder; the system sends nothing.
 */
@Controller('finance/ca-pack')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo', 'finance')
@UseInterceptors(PiiMaskingInterceptor)
export class CaPackController {
  private readonly logger = new Logger(CaPackController.name);

  constructor(private readonly pack: CaPackService) {}

  private actor(req: AuthedRequest) {
    return { id: req.user.sub, role: req.user.role };
  }

  private async sendCsv(req: AuthedRequest, res: Response, file: CaPackFile, month: string, made: { filename: string; csv: string; rows: number }): Promise<string> {
    await this.pack.record(this.actor(req), file, month, made.rows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${made.filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return made.csv;
  }

  @Get('invoices-register.csv')
  @RequireRoles('ceo', 'finance')
  async register(@Query('month') month: string | undefined, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    const m = this.pack.month(month);
    return this.sendCsv(req, res, 'invoices-register', m, await this.pack.invoicesRegister(m));
  }

  @Get('receipts.csv')
  @RequireRoles('ceo', 'finance')
  async receipts(@Query('month') month: string | undefined, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    const m = this.pack.month(month);
    return this.sendCsv(req, res, 'receipts', m, await this.pack.receiptsCsv(m));
  }

  @Get('refunds.csv')
  @RequireRoles('ceo', 'finance')
  async refunds(@Query('month') month: string | undefined, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    const m = this.pack.month(month);
    return this.sendCsv(req, res, 'refunds', m, await this.pack.refundsCsv(m));
  }

  @Get('payouts.csv')
  @RequireRoles('ceo', 'finance')
  async payouts(@Query('month') month: string | undefined, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    const m = this.pack.month(month);
    return this.sendCsv(req, res, 'payouts', m, await this.pack.payoutsCsv(m));
  }

  /**
   * Every invoice of the month as a PDF in one ZIP, streamed: one PDF is made, written and let go of
   * before the next, so memory stays flat however many invoices there are (capped at CA_PACK_MAX_INVOICES).
   */
  @Get('invoices.zip')
  @RequireRoles('ceo', 'finance')
  async invoicesZip(@Query('month') month: string | undefined, @Req() req: AuthedRequest, @Res() res: Response): Promise<void> {
    const m = this.pack.month(month);
    const invoices = await this.pack.invoicesForZip(m);
    await this.pack.record(this.actor(req), 'invoices-zip', m, invoices.length);
    res.status(200);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="invoices-${m}.zip"`);
    res.setHeader('Cache-Control', 'private, no-store');
    const zip = new ZipStreamWriter(res);
    try {
      await zip.addFile(`invoices-register-${m}.csv`, Buffer.from(this.pack.registerCsv(m, invoices).csv, 'utf8'));
      for (const invoice of invoices) await zip.addFile(`${invoice.invoiceNumber}.pdf`, renderInvoicePdf(invoice));
      await zip.finish();
    } catch (error) {
      // Headers are already out: a broken download is better than a ZIP that looks complete.
      this.logger.warn(`CA pack ZIP for ${m} stopped: ${(error as Error).message}`);
      res.destroy();
    }
  }
}
