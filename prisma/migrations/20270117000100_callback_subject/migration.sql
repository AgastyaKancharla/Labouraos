-- 21 Dec 2026: an "app_connect" call-back names the record the office made with the number,
-- so the call task is about that record although the app account has no profile yet.
ALTER TABLE "CustomerCallbackRequest" ADD COLUMN "subjectType" TEXT;
ALTER TABLE "CustomerCallbackRequest" ADD COLUMN "subjectId" TEXT;
