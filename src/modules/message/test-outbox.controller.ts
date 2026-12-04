import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { queryText } from '../../common/http/plain-query';
import { TestOutboxService } from './test-outbox';

/**
 * C-TestMessages (test setup only, 4 Dec 2026): the messages the pretend WhatsApp / SMS sender
 * "sent", with their links. CEO only; the list is 404 when test-mode links are off.
 */
@Controller('ceo/test-messages')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class TestOutboxController {
  constructor(private readonly outbox: TestOutboxService) {}

  /** Whether the CEO menu shows "Test messages" (never any message). */
  @Get('status')
  status() {
    return this.outbox.status();
  }

  @Get()
  list(@Query('template') template?: string, @Query('code') code?: string) {
    return this.outbox.list({ template: queryText(template, 'template'), code: queryText(code, 'code') });
  }
}
