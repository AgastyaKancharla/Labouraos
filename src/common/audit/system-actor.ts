/**
 * The audit actor for changes nobody on the staff made: a job seeker or business acting on their
 * own link or app, a bank or gateway confirmation, a scheduled job (CEO check 5 Dec 2026: these
 * were credited to the first CEO account). AuditLog.actorId has no foreign key since
 * 20261028140000_allow_sentinel_audit_actor, so the row has no actor and screens show "System".
 * Never attribute such a change to a real staff member.
 */
export const SYSTEM_ACTOR_ID = 'system';
