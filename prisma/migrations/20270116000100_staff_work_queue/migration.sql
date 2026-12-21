-- Work queues (owner decision 21 Dec 2026): chats / calls / calls_and_chats / outbound. One per call agent.
-- Additive: a column with a default (everyone keeps getting both calls and chats) and one nullable timestamp.
ALTER TABLE "Staff" ADD COLUMN "workQueue" TEXT NOT NULL DEFAULT 'calls_and_chats';
ALTER TABLE "Staff" ADD COLUMN "workQueueChangedAt" TIMESTAMP(3);
ALTER TABLE "Staff" ADD CONSTRAINT "Staff_workQueue_check" CHECK ("workQueue" IN ('chats', 'calls', 'calls_and_chats', 'outbound'));
