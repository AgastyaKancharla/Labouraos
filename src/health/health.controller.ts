import { Controller, Get, Header, HttpException, HttpStatus, Req, UseGuards } from '@nestjs/common';
import { feePlanAtSelectionOn } from '../modules/first-hire/fee-plan-switch';
import { businessCheckRequired } from '../modules/business/business-check-switch';
import { quickOnboardingOn } from '../modules/business/quick-onboarding';
import { Request } from 'express';
import { HealthService, ScheduleCheckStatus, WorkerHeartbeatStatus } from './health.service';
import { Public } from '../common/rbac/public.decorator';
import { JwtAuthGuard } from '../common/auth/jwt-auth.guard';
import { RbacGuard } from '../common/rbac/rbac.guard';
import { RequireRoles } from '../common/rbac/roles.decorator';
import { ProxyCheck, proxyCheckFor } from '../common/http/proxy-check';
import { noCodeGatesSetting, noCodeProofOn, numberCheckOff, whatsappDisplayNumber } from '../common/number-proof/no-code-proof';
import { smsCodesAvailable } from '../common/otp/sms-availability';
import { cardPaymentsEnabled } from '../modules/payment/card-payments';
import { safetyListSummary } from '../common/safe-recipients/safe-recipients';
import { testSiteNotice, TestSiteNotice } from '../common/test-site-notice';

@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @Public('liveness and readiness probes for the host and monitors')
  getHealth(): {
    status: string;
    upiCollection: string;
    smsCodes: boolean;
    cardPayments: boolean;
    /** BUSINESS_CHECK_REQUIRED (27 Dec 2026): false = no business is checked; the screens hide the check words. */
    businessCheckRequired: boolean;
    noCodeProof?: boolean;
    noCodeGates?: string[];
    /** NUMBER_CHECK=off (17 Dec 2026): no number check at all; the screens hide the check. */
    numberCheck?: false;
    /** BUSINESS_QUICK_ONBOARDING=on (19 Dec 2026): staff-saved businesses need no documents; their vacancies open at once. */
    quickOnboarding?: true;
    /** GOOGLE_PLACES_API_KEY is set (20 Dec 2026): the business forms offer "Find on Google"; absent when off. */
    googlePlaces?: true;
    /** FEE_PLAN_AT_SELECTION=off (21 Dec 2026): the third fee plan, "15% at selection", is hidden; the screens hide its button. Absent = on. */
    feePlanAtSelection?: false;
    whatsappNumber?: string;
    safetyList?: string;
    testSite?: TestSiteNotice;
  } {
    // Cheap liveness probe with NO external dependency checks.
    // Pointed to by Render's healthCheckPath so container boot and deploys never gate on dependency reachability.
    const configured = Boolean(process.env.COMPANY_UPI_VPA?.trim() && process.env.COMPANY_UPI_PAYEE_NAME?.trim());
    // Test site safety list (TEST_SAFE_RECIPIENTS): "Safety list on: N numbers", only the count; absent when off.
    const safetyList = safetyListSummary();
    // Laboura Field has no signed-in portal bell to carry the "TEST SITE" strip (B17) like the web
    // consoles do, and reads `GET /health` already (serverFeatures.ts) with no session, so the field
    // app's banner (field QA pass, 14 Dec 2026) reads it from here instead — same words, same rule:
    // never on the live system (`testSiteNotice` returns null there, so the key is left out).
    const testSite = testSiteNotice();
    return {
      status: 'ok',
      upiCollection: configured ? 'configured' : 'UPI collection not configured',
      // What the screens may offer (no secrets, no personal data): "Send by SMS" on the code
      // screens only while SMS is on, and "Pay by card" only while a card gateway is set up.
      smsCodes: smsCodesAvailable(),
      cardPayments: cardPaymentsEnabled(),
      businessCheckRequired: businessCheckRequired(),
      // Number proof instead of codes (NO_CODE_PROOF; noCodeGates empty = every gate) and Laboura's WhatsApp number for "Send Hi".
      // Present only while the setting is on (absent = off), so with NO_CODE_PROOF=off the answer is exactly what it was.
      ...(noCodeProofOn() ? { noCodeProof: true, noCodeGates: noCodeGatesSetting(), ...(numberCheckOff() ? { numberCheck: false as const } : {}) } : {}),
      // Present only while the setting is on, so with it off the answer is exactly what it was.
      ...(quickOnboardingOn() ? { quickOnboarding: true as const } : {}),
      ...(process.env.GOOGLE_PLACES_API_KEY?.trim() ? { googlePlaces: true as const } : {}),
      ...(feePlanAtSelectionOn() ? {} : { feePlanAtSelection: false as const }),
      ...(whatsappDisplayNumber() ? { whatsappNumber: whatsappDisplayNumber() as string } : {}),
      ...(safetyList ? { safetyList } : {}),
      ...(testSite ? { testSite } : {}),
    };
  }

  @Get('ready')
  @Public('liveness and readiness probes for the host and monitors')
  async getReadiness(): Promise<{
    status: string;
    postgres: string;
    redis: string;
    sweep?: {
      status: 'healthy' | 'stale';
      hoursElapsed: number | null;
      lastCompletedAt: string | null;
    };
    worker?: WorkerHeartbeatStatus;
    schedules?: ScheduleCheckStatus;
  }> {
    // Quick readiness probe checking PostgreSQL and Redis with a 2-second timeout.
    // Pointed to by monitoring and alert systems; returns 503 naming which dependency failed.
    // Note: Sweep staleness is reported in body as informational and never forces a 503.
    // With WORKER_HEARTBEAT_CHECK=true (set on Render's web service) a missing
    // background-worker heartbeat also answers 503, naming `worker`, and so
    // does a job schedule missing from Redis, naming `schedules`.
    const result = await this.healthService.checkReadiness();
    if (!result.ready) {
      throw new HttpException(
        {
          status: 'unavailable',
          failed: result.failed,
          errors: result.errors,
          ...(result.schedules ? { schedules: result.schedules } : {}),
          message: `Readiness check failed for: ${result.failed.join(', ')}`,
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    return {
      status: 'ready',
      postgres: 'ok',
      redis: 'ok',
      ...(result.sweep ? { sweep: result.sweep } : {}),
      ...(result.worker ? { worker: result.worker } : {}),
      ...(result.schedules ? { schedules: result.schedules } : {}),
    };
  }

  /**
   * CEO only: is TRUST_PROXY_HOPS right? (DEPLOY.md step F11, a gate before
   * going live.) Answers only how many X-Forwarded-For entries this request
   * carried, the TRUST_PROXY_HOPS value, and whether the address the server
   * took as the visitor's is public (right) or a private/proxy address (the
   * value is too low). Never an address itself.
   */
  @Get('proxy-check')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('ceo')
  @Header('Cache-Control', 'no-store')
  proxyCheck(@Req() req: Request): ProxyCheck {
    return proxyCheckFor(req.headers['x-forwarded-for'], req.ip, req.app?.get('trust proxy'));
  }
}
