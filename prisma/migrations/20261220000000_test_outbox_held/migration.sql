-- Safety list for the test site (5 Dec 2026): a message, code or call the safety list
-- (TEST_SAFE_RECIPIENTS) held back is kept on the Test messages screen with this note.
ALTER TABLE "TestOutboxMessage" ADD COLUMN "heldReason" TEXT;
