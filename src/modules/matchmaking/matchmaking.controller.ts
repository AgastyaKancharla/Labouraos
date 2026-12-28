import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { MatchActionsService } from './actions.service';
import { MatchAnswersService } from './answers.service';
import { MatchCallService } from './match-call.service';
import { DESK_ROLES } from './matchmaking.types';

type Authed = Request & { user: JwtPayload };

/** The matchmaker desk, write side (owner, 28 Dec 2026): the answers of a call, the booking and what follows it. */
@Controller('matchmaking')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles(...DESK_ROLES)
export class MatchmakingController {
  constructor(
    private readonly answers: MatchAnswersService,
    private readonly actions: MatchActionsService,
    private readonly calls: MatchCallService,
  ) {}

  @Get('call-questions/:callRecordId')
  callQuestions(@Param('callRecordId') callRecordId: string, @Req() req: Authed) {
    return this.calls.questions(req.user, callRecordId);
  }

  @Post('seeker-answers')
  seekerAnswers(@Body() body: Record<string, unknown>, @Req() req: Authed) {
    return this.answers.seekerAnswers(req.user, body ?? {});
  }

  @Post('owner-answers')
  ownerAnswers(@Body() body: Record<string, unknown>, @Req() req: Authed) {
    return this.answers.ownerAnswers(req.user, body ?? {});
  }

  @Post('book')
  book(@Body() body: Record<string, unknown>, @Req() req: Authed) {
    return this.actions.book(req.user, body ?? {});
  }

  @Post('interviews/:id/arrived')
  arrived(@Param('id') id: string, @Req() req: Authed) {
    return this.actions.arrived(req.user, id);
  }

  @Post('interviews/:id/no-show')
  noShow(@Param('id') id: string, @Body() body: Record<string, unknown>, @Req() req: Authed) {
    return this.actions.noShow(req.user, id, body ?? {});
  }

  @Post('interviews/:id/opinion')
  opinion(@Param('id') id: string, @Body() body: Record<string, unknown>, @Req() req: Authed) {
    return this.actions.opinion(req.user, id, body ?? {});
  }

  @Post('hits/:hitId/follow-up-message')
  followUpMessage(@Param('hitId') hitId: string, @Req() req: Authed) {
    return this.actions.followUpMessage(req.user, hitId);
  }
}
