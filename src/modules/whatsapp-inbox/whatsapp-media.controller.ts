import {
  ArgumentsHost,
  Body,
  Catch,
  Controller,
  ExceptionFilter,
  HttpCode,
  HttpStatus,
  Param,
  PayloadTooLargeException,
  Post,
  Req,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { MAX_OUTGOING_MEDIA_BYTES } from './whatsapp-media-type';
import { UploadedMedia, WhatsAppMediaSendService } from './whatsapp-media-send.service';

type AuthRequest = Request & { user: JwtPayload };

/** A file over the route's 16 MB cap gets plain words like the other refusals (not multer's "File too large"). */
@Catch(PayloadTooLargeException)
export class MediaTooLargeFilter implements ExceptionFilter {
  catch(_error: PayloadTooLargeException, host: ArgumentsHost) {
    host.switchToHttp().getResponse<Response>().status(HttpStatus.PAYLOAD_TOO_LARGE).json({
      statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
      error: 'Payload Too Large',
      code: 'FILE_TOO_BIG',
      message: `Files can be at most ${MAX_OUTGOING_MEDIA_BYTES / (1024 * 1024)} MB on WhatsApp (photos 5 MB).`,
    });
  }
}

/**
 * Agents send photos, voice notes and files (owner, 18 Dec 2026). The same people as the text reply
 * (`POST /whatsapp/conversations/:id/reply`): the chat's call agent, or a Team Lead / Manager / CEO who sees it;
 * inside the 24-hour window only. Multipart: `file` (one) and an optional `caption`.
 */
@Controller('whatsapp')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class WhatsAppMediaController {
  constructor(private readonly media: WhatsAppMediaSendService) {}

  @Post('conversations/:id/media')
  @HttpCode(200)
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  @UseFilters(MediaTooLargeFilter)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_OUTGOING_MEDIA_BYTES, files: 1 } }))
  send(@Req() req: AuthRequest, @Param('id') id: string, @UploadedFile() file: UploadedMedia | undefined, @Body('caption') caption: unknown) {
    return this.media.send({ id: req.user.sub, role: req.user.role }, id, file, caption);
  }
}
