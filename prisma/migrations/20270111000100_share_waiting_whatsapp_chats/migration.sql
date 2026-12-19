-- Owner, 19 Dec 2026 ("all leads should be shared between all agents"; "share her unanswered ones"; "before login
-- they go to all, after login they go to who logged in").
-- Data only, once. The old sweep moved every waiting chat whose agent was not yet out of "Start of day" to the one
-- agent who was, so one agent held them all. Every open chat still waiting for a person's reply that was handed out by
-- turn (not a repeat customer's own agent, not a Team Lead's choice, not one an agent took) is shared again, in turn,
-- across the call agents logged in today (any status), or every active call agent when nobody is logged in. Never an
-- owner's own account, never anyone on leave today.
WITH active AS (
  SELECT s."id", s."code",
    EXISTS (
      SELECT 1 FROM "AttendanceDay" d
      WHERE d."staffId" = s."id"
        AND d."date" = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
        AND d."loginAt" IS NOT NULL
        AND d."logoutAt" IS NULL
        AND d."dayType" <> 'leave'
    ) AS logged_in
  FROM "Staff" s
  WHERE s."role" = 'call_agent'
    AND s."status" = 'active'
    AND s."isOwnerAccount" = false
    AND s."lockedByStaffId" IS NULL
    AND (s."lockedUntil" IS NULL OR s."lockedUntil" <= NOW())
    AND NOT EXISTS (
      SELECT 1 FROM "AttendanceDay" d
      WHERE d."staffId" = s."id"
        AND d."date" = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
        AND d."dayType" = 'leave'
        AND d."leaveHalf" IS NULL
    )
),
agents AS (
  SELECT a."id", ROW_NUMBER() OVER (ORDER BY a."code") - 1 AS slot, COUNT(*) OVER () AS total
  FROM active a
  WHERE a.logged_in OR NOT EXISTS (SELECT 1 FROM active x WHERE x.logged_in)
),
waiting AS (
  SELECT c."id", ROW_NUMBER() OVER (ORDER BY c."waitingSince", c."openedAt", c."id") - 1 AS n
  FROM "WhatsAppConversation" c
  WHERE c."status" = 'open'
    AND c."waitingSince" IS NOT NULL
    AND c."escalatedFromStaffId" IS NULL
    AND (c."assignmentReason" IS NULL OR c."assignmentReason" IN ('fair_share', 'fair_share_off_shift'))
),
plan AS (
  SELECT w."id" AS conversation_id, a."id" AS staff_id
  FROM waiting w
  JOIN agents a ON a.slot = w.n % a.total
)
UPDATE "WhatsAppConversation" c
SET "assignedStaffId" = p.staff_id,
    "assignedAt" = NOW(),
    "assignmentReason" = 'fair_share',
    "ownerWaitSeconds" = 0,
    "ownerWaitCountedAt" = NOW(),
    "updatedAt" = NOW()
FROM plan p
WHERE c."id" = p.conversation_id
  AND c."assignedStaffId" IS DISTINCT FROM p.staff_id;
