import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PaymentProofService } from './payment-proof.service';

type Authed = Request & { user: JwtPayload };

/**
 * Who may write down what a customer says about a payment (owner, 27 Dec 2026): call agents, Team Leads, the CEO and Finance.
 * A Manager sees no money at all, and a field agent does not take payments. It is only a hint: none of these routes marks anyone
 * paid. The person is checked by RbacGuard through the :id in the path (a Team Lead: his own team's job seekers and businesses).
 * Finance reads job seekers and businesses everywhere, so the read permission is the one asked for here (like the extra numbers).
 */
const PROOF_ROLES = ['call_agent', 'team_lead', 'ceo', 'finance'] as const;

@Controller('job-seekers')
@UseGuards(JwtAuthGuard, RbacGuard)
export class JobSeekerPaymentProofController {
  constructor(private readonly proofs: PaymentProofService) {}

  @Get(':id/payment-proofs')
  @RequireRoles(...PROOF_ROLES)
  @RequirePermission('job_seeker', 'read')
  list(@Param('id') id: string) {
    return this.proofs.list('job_seeker', id);
  }

  @Post(':id/payment-proofs')
  @RequireRoles(...PROOF_ROLES)
  @RequirePermission('job_seeker', 'read')
  save(@Param('id') id: string, @Body() body: Record<string, unknown>, @Req() req: Authed) {
    return this.proofs.captureByStaff(req.user.sub, 'job_seeker', id, body);
  }
}

@Controller('businesses')
@UseGuards(JwtAuthGuard, RbacGuard)
export class BusinessPaymentProofController {
  constructor(private readonly proofs: PaymentProofService) {}

  @Get(':id/payment-proofs')
  @RequireRoles(...PROOF_ROLES)
  @RequirePermission('business', 'read')
  list(@Param('id') id: string) {
    return this.proofs.list('business', id);
  }

  @Post(':id/payment-proofs')
  @RequireRoles(...PROOF_ROLES)
  @RequirePermission('business', 'read')
  save(@Param('id') id: string, @Body() body: Record<string, unknown>, @Req() req: Authed) {
    return this.proofs.captureByStaff(req.user.sub, 'business', id, body);
  }
}
