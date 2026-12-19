-- Owner, 19 Dec 2026 ("an agent did not log out and every chat from 6:30 PM went to her; take them back and share them
-- when the agents log in tomorrow").
-- Data only, once. Every open chat the software handed out by turn (not a repeat customer's own agent, not a Team
-- Lead's choice, not one an agent took) at or after 6:30 PM IST on 19 Dec 2026, that no agent has replied to since it
-- was handed out, goes back to waiting (unassigned). The new morning share-out divides them among the call agents who
-- log in. Chats an agent already replied to stay with that agent.
UPDATE "WhatsAppConversation" c
SET "assignedStaffId" = NULL,
    "assignedAt" = NULL,
    "assignmentReason" = NULL,
    "ownerWaitSeconds" = 0,
    "ownerWaitCountedAt" = NULL
WHERE c."status" = 'open'
  AND c."assignedStaffId" IS NOT NULL
  AND c."assignedAt" >= TIMESTAMP '2026-12-19 13:00:00'
  AND c."assignmentReason" IN ('fair_share', 'fair_share_off_shift')
  AND NOT EXISTS (
    SELECT 1 FROM "WhatsAppMessage" m
    WHERE m."conversationId" = c."id"
      AND m."direction" = 'out'
      AND m."sentByStaffId" IS NOT NULL
      AND m."createdAt" >= c."assignedAt"
  );
