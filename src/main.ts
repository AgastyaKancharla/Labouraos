import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { StructuredLogger } from './common/observability/structured-logger.service';
import { GlobalExceptionFilter } from './common/observability/global-exception.filter';
import { AlertService } from './common/observability/alert.service';
import { applyTrustProxy } from './common/http/trust-proxy';
import { uploadGate } from './common/http/upload-gate';
import { securityHeaders } from './common/http/security-headers';
import { caseSensitiveHttpAdapter } from './common/http/case-sensitive-routing';
import { getPublicAppUrl } from './common/public-link';
import { assertDurableUploadStorage } from './common/storage/durable-storage';
import { assertNoMockIdCheck } from './common/process/no-mock-id-check';
import { assertNoPretendSmsOnLive } from './common/process/no-pretend-sms';
import { assertNoPretendOtpOnLive } from './common/process/no-pretend-otp';
import { assertNoCodeProofSafe } from './common/number-proof/no-code-proof';
import { assertStoreReviewLoginSafe } from './common/otp/store-review-login';
import { assertSafeRecipientsSafe } from './common/safe-recipients/safe-recipients';
import { assertUidaiCertificatesPinned } from './modules/aadhaar-qr/uidai-certificates';
import { assertKnownProcessRole, startupRoleMessage } from './common/process/process-role';
import { installShutdownDeadline } from './common/process/shutdown-deadline';

export async function bootstrap() {
  const role = assertKnownProcessRole();
  getPublicAppUrl();
  assertDurableUploadStorage();
  assertNoMockIdCheck();
  assertNoPretendSmsOnLive();
  assertNoPretendOtpOnLive();
  assertNoCodeProofSafe();
  assertStoreReviewLoginSafe();
  assertSafeRecipientsSafe();
  assertUidaiCertificatesPinned();
  // Case-sensitive routing: /Job-Seekers/… is a 404, not /job-seekers/….
  const app = await NestFactory.create(AppModule, caseSensitiveHttpAdapter(), {
    bufferLogs: true,
    // Webhook signatures are computed over the exact bytes the gateway sent
    rawBody: true,
  });
  // StructuredLogger is never actually DI-resolved anywhere else in this
  // codebase (every call site, including its own tests, does
  // `new StructuredLogger(name)` directly) — its constructor takes a plain
  // `context?: string`, which isn't a valid DI token, so asking Nest's
  // container to build one (via get() or resolve()) always fails. Construct
  // it directly here too, consistent with the rest of the app.
  const logger = new StructuredLogger('Bootstrap');
  app.useLogger(logger);
  applyTrustProxy(app);
  (app.getHttpAdapter().getInstance() as { disable(setting: string): void }).disable('x-powered-by');
  app.use(securityHeaders());
  app.use(uploadGate());
  const alertService = app.get(AlertService);
  app.useGlobalFilters(new GlobalExceptionFilter(alertService));
  // SIGTERM (a Render deploy stopping the old instance) runs the shutdown
  // hooks: the job worker stops and the Redis connections are closed at once.
  app.enableShutdownHooks();
  installShutdownDeadline((message) => logger.warn(message, 'Bootstrap'));

  // Longer than Caddy keeps an idle connection (2 minutes): after Node's own 5 seconds a request could meet a closing one.
  const server = app.getHttpServer() as { keepAliveTimeout: number; headersTimeout: number };
  server.keepAliveTimeout = 130_000;
  server.headersTimeout = 135_000;
  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  logger.log(startupRoleMessage(role), 'Bootstrap');
}

if (require.main === module) {
  void bootstrap();
}
