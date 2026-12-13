import { BadRequestException, Body, Controller, NotFoundException, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { JwtPayload } from '../auth/jwt-payload.interface';
import { AuthThrottlerGuard } from '../auth/auth-throttler.guard';
import { RbacGuard } from '../rbac/rbac.guard';
import { RequireRoles } from '../rbac/roles.decorator';
import { requireIndianMobile } from '../phone/indian-mobile';
import { noCodeProofOn } from './no-code-proof';
import { phoneFromPrefill } from './form-proof';
import { NumberProofService } from './number-proof.service';
import type { ProofCheckAnswer } from './number-proof.types';

/** The roles that onboard people (the forms with a number to prove). Finance and HR never do. */
export const NUMBER_PROOF_CHECK_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'] as const;

/** What the form is for: only used to count the lookup (the audit row's screen), never to decide anything. */
const PURPOSE_PATTERN = /^[a-z_]{1,40}$/;

export interface NumberProofCheckBody {
  /** The number the link goes to (the WhatsApp number when one is named, else the main mobile). Omitted with `phonePrefillRef`. */
  phone?: string;
  /** The main mobile: an answered call by this agent to it counts. Omitted: the same as `phone`. */
  callPhone?: string;
  /** A form opened from a call holds this 30-minute reference instead of the number: it stands in for whichever of the two is omitted. */
  phonePrefillRef?: string;
  purpose?: string;
}

/**
 * The agent form's "Check" button (polled every 4 seconds while the agent waits for the person's "Hi").
 * Looks the number up in our own WhatsApp inbox and in the agent's own answered calls: a full-number lookup, so it counts once
 * per number per 30 minutes against the shared full-number limit (not once per refresh) and is audited with the last 4 digits only.
 */
@Controller('number-proof')
@UseGuards(JwtAuthGuard, RbacGuard, AuthThrottlerGuard)
@RequireRoles(...NUMBER_PROOF_CHECK_ROLES)
export class NumberProofController {
  constructor(private readonly proofs: NumberProofService) {}

  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('check')
  async check(@Body() body: NumberProofCheckBody, @Req() req: Request & { user: JwtPayload }): Promise<{ whatsapp: ProofCheckAnswer; call: ProofCheckAnswer }> {
    // Off: the route does not exist for the screens (they ask for a code).
    if (!noCodeProofOn()) throw new NotFoundException();
    if (!body || typeof body !== 'object') throw new BadRequestException('phone is required');
    const blank = (value: unknown) => value === undefined || value === null || value === '';
    const fromCall = !blank(body.phonePrefillRef) ? phoneFromPrefill(body.phonePrefillRef, req.user.sub) : null;
    if (blank(body.phone) && !fromCall) throw new BadRequestException('phone is required');
    const phone = blank(body.phone) ? (fromCall as string) : requireIndianMobile(body.phone, 'phone');
    const callPhone = blank(body.callPhone) ? (fromCall ?? phone) : requireIndianMobile(body.callPhone, 'callPhone');
    const purpose = body.purpose === undefined ? 'form' : body.purpose;
    if (typeof purpose !== 'string' || !PURPOSE_PATTERN.test(purpose)) throw new BadRequestException('purpose is not valid');
    const actor = { id: req.user.sub, role: req.user.role };
    const now = new Date();
    await this.proofs.countLookupOnce(actor, purpose, phone, now);
    if (callPhone !== phone) await this.proofs.countLookupOnce(actor, purpose, callPhone, now);
    const [whatsapp, call] = await Promise.all([this.proofs.checkWhatsApp(phone, now), this.proofs.checkCall(actor.id, callPhone, now)]);
    return { whatsapp: this.proofs.toAnswer(whatsapp), call: this.proofs.toAnswer(call) };
  }
}
