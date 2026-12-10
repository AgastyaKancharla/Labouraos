import { Body, Controller, ForbiddenException, Get, Headers, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { Public } from '../../common/rbac/public.decorator';
import { wantsHtml } from '../../common/public-pages';
import { renderInvoicePage } from '../placement/invoice-page';
import { isValidBypassInvoiceToken } from './bypass-invoice-link';
import { BypassChargeService, RaiseBypassChargeBody } from './bypass-charge.service';

type AuthedRequest = Request & { user: JwtPayload };

/** The no-bypass charge: the CEO raises it; the CEO and Finance read it and its invoice. Never a Manager (company money). */
@Controller('bypass-charges')
@UseGuards(JwtAuthGuard, RbacGuard)
export class BypassChargeController {
  constructor(private readonly charges: BypassChargeService) {}

  @Get('business/:businessId')
  @RequireRoles('ceo', 'finance')
  list(@Param('businessId') businessId: string) {
    return this.charges.list(businessId);
  }

  @Get('business/:businessId/candidates')
  @RequireRoles('ceo')
  candidates(@Param('businessId') businessId: string) {
    return this.charges.candidates(businessId, new Date());
  }

  @Post('business/:businessId')
  @RequireRoles('ceo')
  raise(@Req() req: AuthedRequest, @Param('businessId') businessId: string, @Body() body: RaiseBypassChargeBody) {
    return this.charges.raise(req.user.sub, businessId, body ?? {}, new Date());
  }

  @Post(':id/cancel')
  @RequireRoles('ceo')
  cancel(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: { reason?: unknown }) {
    return this.charges.cancel(req.user.sub, id, body ?? {}, new Date());
  }

  /** Gives back a paid charge (the fee and penalty, never the GST): a refund the CEO approves by this action and Finance pays. */
  @Post(':id/refund')
  @RequireRoles('ceo')
  refund(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: { reason?: unknown; amountPaise?: unknown }) {
    return this.charges.refund(req.user.sub, id, body ?? {}, new Date());
  }

  @Get(':id/invoice')
  @RequireRoles('ceo', 'finance')
  invoice(@Param('id') id: string) {
    return this.charges.invoice(id);
  }
}

/**
 * A no-bypass charge's printable invoice, opened from the signed link the CEO's and Finance's screens carry
 * (public and read-only, like the placement invoice copy). A charge id without the token opens nothing.
 */
@Controller('bypass-charges')
export class BypassInvoiceCopyController {
  constructor(private readonly charges: BypassChargeService) {}

  @Get(':id/invoice/copy')
  @Public('token page: staff open the charge invoice with the signed link token')
  async copy(
    @Param('id') id: string,
    @Query('token') token: string | undefined,
    @Headers('accept') accept: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!isValidBypassInvoiceToken(id, token)) throw new ForbiddenException('This invoice link is not valid');
    const invoice = await this.charges.invoice(id);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    if (wantsHtml(accept)) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return renderInvoicePage(invoice);
    }
    return invoice;
  }
}
