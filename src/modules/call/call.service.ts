import { noCodeProofOn } from '../../common/number-proof/no-code-proof';
import { BANNED_STATUS } from '../../common/banned/not-banned';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { coversPieceAt } from '../field-visit/field-handover.service';
import { OwnTeam } from '../../common/rbac/own-team';
import { managerCallWhere, managerTreeIds } from '../../common/rbac/manager-scope';
import { qualityAuditorScopeIds } from '../../common/rbac/quality-scope';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { CallRecord } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ConsentService } from '../consent/consent.service';
import { IdService } from '../../common/id/id.service';
import { AuditService } from '../../common/audit/audit.service';
import { Role, RBAC_MATRIX } from '../../common/rbac/rbac.types';
import { PricingService } from '../pricing/pricing.service';
import { TELEPHONY_PROVIDER, TelephonyProvider } from '../telephony/telephony.interface';
import { decryptCallRoutingPhone } from '../staff/call-routing-key';
import { mobileLookupValues, normaliseIndianMobile, parseIndianMobile, phoneLast4 } from '../../common/phone/indian-mobile';
import { extraNumberOwners } from '../../common/phone/extra-contact-numbers';
import { codedError } from '../../common/http/coded-error';
import { heldBySafetyList } from '../../common/safe-recipients/safe-recipients';
import { decryptDialledNumber, encryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { chatFollowsCall } from '../whatsapp-inbox/chat-follows-call';
import { LiveEventsService } from '../../common/live/live-events.service';
import { CallStatusEvent, toCallStatusEvent } from './call-status.event';
import { canAdvanceCallStatus, FINAL_CALL_STATUSES } from './call-status';
import { callStatusSignatureMatches } from './call-signature';
import { RecordingCopyJob } from './recording-copy.job';
import { RECORDING_LINK_TTL_SECONDS, RECORDING_STORAGE, RecordingStorage } from './recording-storage';
import { testRecordingFor } from './test-recordings';
import { CALL_ANNOUNCEMENT } from './call-announcement';
import { CallClock } from './call-clock';
import { ContactOutcomeService } from '../contact-outcome/contact-outcome.service';
import { assertNoPendingOutcome } from '../contact-outcome/pending-outcome';
import { mapOldOutcome, sameIstDay, toLegacyCallOutcome, validateOutcome, ValidOutcome } from '../contact-outcome/contact-outcomes';
import { isAgentOutcome, isCallPurpose, NO_ANSWER_OUTCOMES, STOP_OUTCOMES } from './call-outcomes';
import { ContactBlockKind, callsBlocked, liveKeyOf, phoneHash } from './contact-block';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import {
  fetchTeleCmiBrowserLogin,
  setTeleCmiUserStatus,
  mapTeleCmiReport,
  teleCmiAgentMap,
  teleCmiAgentPhone,
  teleCmiKeyMatches,
  TeleCmiBrowserLogin,
  TeleCmiReport,
  TELECMI_VENDOR,
} from '../telephony/telecmi';
import { recordRing, settleRings } from '../telephony/agent-ring';
import { keepLiveEventShape, listLiveEventShapes } from '../telephony/live-event-shapes';
import { InboundCallRouter, tenDigits } from '../telephony/inbound-call-router.service';
import { controlTeleCmiTransfer, isTransferCallId, isTransferTarget, startTeleCmiTransfer, type TransferAnswer } from '../telephony/telecmi-transfer';
import { statusForQueue } from './work-queue-presence';
import { TeleCmiStatusKeeper } from './telecmi-status-keeper.service';
import { MissedCallAssigner } from '../telephony/missed-call-assigner.service';
import { MissedCallMessageService } from '../message/missed-call-message.service';
import { getCalendarPartsInTimezone } from '../../common/time/period-boundary';
import { EditPolicyService, EditActor } from '../../common/edit-policy/edit-policy.service';
import { AttendanceService } from '../attendance/attendance.service';
import { CallFollowThroughService } from './call-follow-through.service';
import { CALL_TEST_OUTCOMES, CallTestOutcome, callTestModeEnabled } from './call-test-mode';

/** How long a ringing caller's number is kept in memory to join TeleCMI's agent event to it, and a shown ring is remembered. */
const TELECMI_RING_MEMORY_MS = 10 * 60 * 1000;

/** A TeleCMI outgoing call still waiting for its report. */
const TELECMI_OPEN_STATUSES = ['initiated', 'ringing', 'answered'];

/** Security L4: the only keys PATCH /calls/:id takes. */
const CALL_NOTE_EDIT_KEYS = new Set(['notes', 'agentOutcomeReason', 'reason']);

export interface CallActor {
  id: string;
  role: string;
}

/** Statuses (besides Available) in which a field agent may place a call (21 Nov, B2). */
const FIELD_CALLING_STATUSES: readonly string[] = ['on_visit', 'travelling'];

/** A call to an unknown number can be linked to a record the agent registered this recently (10 Dec 2026). */
const LINK_SUBJECT_WINDOW_MS = 2 * 60 * 60 * 1000;

@Injectable()
export class CallService {
  private readonly logger = new Logger(CallService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly consentService: ConsentService,
    private readonly idService: IdService,
    private readonly auditService: AuditService,
    private readonly copyJob: RecordingCopyJob,
    private readonly pricing: PricingService,
    private readonly clock: CallClock,
    @Inject(TELEPHONY_PROVIDER) private readonly telephony: TelephonyProvider,
    @Inject(RECORDING_STORAGE) private readonly storage: RecordingStorage,
    private readonly editPolicyService: EditPolicyService,
    private readonly attendance: AttendanceService,
    private readonly followThrough: CallFollowThroughService,
    private readonly reviewFlags: ReviewFlagService,
    // Always provided by CallModule (TelephonyModule exports it); optional only for specs built by hand.
    @Optional() private readonly inboundRouter?: InboundCallRouter,
    // 16 Dec 2026: the WhatsApp message to a caller whose call was missed (MessageModule); optional only for specs built by hand.
    @Optional() private readonly missedCallMessage?: MissedCallMessageService,
    // 17 Dec 2026: a missed call is handed to an agent at once, not at the next sweep.
    @Optional() private readonly missedCallAssigner?: MissedCallAssigner,
    // 21 Dec 2026: the history of every outcome (ContactOutcome); optional only for specs built by hand.
    @Optional() private readonly contactOutcomes?: ContactOutcomeService,
    // 25 Dec 2026: the chat of a person an agent talked to follows that agent; optional only for specs built by hand.
    @Optional() private readonly live?: LiveEventsService,
    // 30 Dec 2026: only an Active agent is rung; optional only for specs built by hand.
    @Optional() private readonly statusKeeper?: TeleCmiStatusKeeper,
  ) {
    this.team = new OwnTeam(prisma);
  }

  /** A Team Lead's own team (the one shared definition, OwnTeam). */
  private readonly team: OwnTeam;

  async updateNotes(
    actor: EditActor | string,
    id: string,
    body: { notes?: string; agentOutcomeReason?: string; reason?: string },
  ) {
    let editActor: EditActor;
    if (typeof actor === 'string') {
      const staff = await this.prisma.staff.findUnique({
        where: { id: actor },
        select: { id: true, role: true, teamLeadId: true },
      });
      if (staff) {
        editActor = { id: staff.id, role: staff.role, teamLeadId: staff.teamLeadId };
      } else {
        editActor = { id: actor, role: 'manager' };
      }
    } else {
      editActor = actor;
    }

    // Only the agent's note is editable (security AC-1, L4): any key other than
    // notes, agentOutcomeReason and reason is refused here, before the edit policy.
    const { notes, agentOutcomeReason } = (body ?? {}) as Record<string, unknown>;
    const refused = Object.keys(body ?? {}).filter((key) => !CALL_NOTE_EDIT_KEYS.has(key));
    if (refused.length) {
      throw new BadRequestException(
        `Call provider fields and recordings are never editable; only the agent's note can be changed (notes or agentOutcomeReason, with a reason). Refused: ${refused.join(', ')}`,
      );
    }
    for (const [key, value] of [['notes', notes], ['agentOutcomeReason', agentOutcomeReason]] as const) {
      if (value !== undefined && typeof value !== 'string') throw new BadRequestException(`${key} must be text`);
    }
    const updates: Record<string, unknown> = {};
    if (agentOutcomeReason !== undefined) {
      updates.agentOutcomeReason = agentOutcomeReason;
    }
    if (notes !== undefined) {
      updates.agentOutcomeReason = notes;
    }

    const { record, diff } = await this.editPolicyService.assertCanEdit({
      actor: editActor,
      entityType: 'call_record',
      entityId: id,
      updates,
      reason: body.reason,
    });

    if (!diff || !diff.hasChange) {
      return record;
    }

    const updated = await this.prisma.callRecord.update({
      where: { id: record.id as string },
      data: {
        agentOutcomeReason: (updates.agentOutcomeReason as string) ?? (record.agentOutcomeReason as string | null),
      },
    });

    await this.editPolicyService.logEdit({
      actorId: editActor.id,
      entityType: 'call_record',
      entityCode: record.code as string,
      diff,
      reason: body.reason,
    });

    return updated;
  }

  async applyWebhook(rawBody: Buffer | undefined, signature: string | undefined) {
    const secret = process.env.TELEPHONY_WEBHOOK_SECRET ?? '';
    if (!callStatusSignatureMatches(rawBody, signature, secret)) {
      throw new UnauthorizedException('Invalid call status signature');
    }
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody!.toString('utf8')) as Record<string, unknown>;
    } catch {
      throw new UnauthorizedException('Invalid call status signature');
    }
    const event = toCallStatusEvent(payload);
    if (!event) {
      throw new UnauthorizedException('Invalid call status signature');
    }
    return this.applyStatus(event);
  }

  /** The last live events from TeleCMI, as shapes only (CEO diagnostic). */
  liveEventShapes() {
    return listLiveEventShapes(this.prisma);
  }

  /**
   * TeleCMI call reports (21 Nov fixes, src/modules/telephony/telecmi.ts):
   * a missed inbound call goes on the missed-call list (handed out by the
   * software); an answered inbound call is kept as an inbound call record
   * (who answered, who called); an outbound call updates its call record
   * through applyStatus, like any other status webhook. Repeats are no-ops.
   */
  async applyTeleCmiReport(key: string | undefined, payload: Record<string, unknown>) {
    if (!teleCmiKeyMatches(key)) throw new UnauthorizedException('Invalid TeleCMI webhook key');
    if (!process.env.TELECMI_APP_ID) throw new UnauthorizedException('TeleCMI is not set up here (TELECMI_APP_ID)');
    const report = mapTeleCmiReport(payload ?? {}, process.env.TELECMI_APP_ID, this.clock.now());
    // 7 Dec: the owner's test calls were saved with another status/length than TeleCMI's own call log (answered vs
    // "No Answer"; 41 s vs 28 s). Until the real report shape is known, keep one line per report: the field NAMES and
    // the harmless status/length values only (never a number, call id, name or the key).
    this.logger.log(`TeleCMI report: ${teleCmiReportShape(payload ?? {})} -> ${report.kind}`);
    // 28 Dec 2026: the shape of each live event (never a number) is kept with what was done with it.
    const isLiveEvent = payload?.type !== 'cdr';
    if (report.kind === 'ignored') {
      if (isLiveEvent) await keepLiveEventShape(this.prisma, payload ?? {}, report.reason);
      // The reason and the field NAMES only: never a value (number, call id) or the key. The names show
      // the shape of TeleCMI's real reports and live events during the trial (4 Dec).
      const fields = Object.keys(payload ?? {}).filter((k) => /^[A-Za-z0-9_]{1,40}$/.test(k)).slice(0, 30).join(',');
      this.logger.warn(`TeleCMI report ignored: ${report.reason} (fields: ${fields})`);
      if (report.reason === 'another app') throw new UnauthorizedException('Report for another TeleCMI app');
      return { ignored: report.reason };
    }
    if (report.kind === 'ringing') {
      const { rang, ...answer } = await this.onTeleCmiRinging(report);
      const done = 'ignored' in answer ? answer.ignored : 'shown on the call bar';
      const ring = rang ? 'ring recorded; ' : report.agentId && rang === false ? 'no ring recorded; ' : '';
      await keepLiveEventShape(this.prisma, payload ?? {}, `${ring}${done}`);
      return answer;
    }
    if (report.kind === 'missed_inbound') {
      await settleRings(this.prisma, { callIds: [report.conversationId, report.callId.replace(/^telecmi:/, '')], phone: report.callerPhone, at: report.at, answered: false });
      const result = await this.telephony.handleInboundCall({ callId: report.callId, callerPhone: report.callerPhone, timestamp: report.at });
      // Only the first report made the callback task: a repeated report sends nothing (it never throws either).
      if (!result.isDuplicate) await this.missedCallMessage?.onMissedCall(result.callbackTaskId);
      if (!result.isDuplicate) await this.handOutNow();
      return { callbackTaskId: result.callbackTaskId, duplicate: result.isDuplicate };
    }
    if (report.event.direction === 'inbound') return this.recordTeleCmiInbound(report);
    // Only one of our own TeleCMI calls is ever changed (never another vendor's, never a new record),
    // and only forward (applyStatus refuses a step back).
    const select = { provider: true, providerCallId: true } as const;
    let ours = report.callRecordId ? await this.prisma.callRecord.findUnique({ where: { id: report.callRecordId }, select }) : null;
    if (!ours) {
      ours = await this.prisma.callRecord.findUnique({
        where: { provider_providerCallId: { provider: report.event.provider, providerCallId: report.event.providerCallId } },
        select,
      });
    }
    // 4 Dec: TeleCMI's documented reports carry neither `custom` nor `request_id`: match by agent + number + time.
    if (!ours) ours = await this.findTeleCmiOutbound(report);
    if (!ours || ours.provider !== TELECMI_VENDOR) {
      this.logger.warn('TeleCMI report ignored: no matching TeleCMI call');
      return { ignored: 'no matching TeleCMI call' };
    }
    return this.applyStatus({ ...report.event, provider: ours.provider, providerCallId: ours.providerCallId });
  }

  /** Callers of calls that are ringing now, by TeleCMI's conversation id: kept in memory for a few minutes, never saved or logged. */
  private readonly ringingCallers = new Map<string, { phone: string; at: number }>();
  /** Ring events already shown (call id + who), so a repeated delivery shows nothing twice. */
  private readonly ringsShown = new Map<string, number>();

  /**
   * 26 Dec 2026: TeleCMI's live "ringing" event → the call bar shows the number (`incoming_call` on the live channel).
   * The caller's own event (`waiting`) names the number; TeleCMI's call to an agent names the agent (linked by the
   * conversation id). Never throws: a failure here must not turn TeleCMI's delivery into an error.
   */
  private async onTeleCmiRinging(report: Extract<TeleCmiReport, { kind: 'ringing' }>) {
    let rang = false;
    // A new call, nobody rung yet: whoever is not Active is held on `break` now. Never waited for, never throws.
    if (report.leg === 'caller') void this.statusKeeper?.holdEveryoneNotActive();
    try {
      const nowMs = this.clock.now().getTime();
      for (const [key, entry] of this.ringingCallers) if (nowMs - entry.at > TELECMI_RING_MEMORY_MS) this.ringingCallers.delete(key);
      for (const [key, at] of this.ringsShown) if (nowMs - at > TELECMI_RING_MEMORY_MS) this.ringsShown.delete(key);
      let phone = report.callerPhone;
      if (phone && report.conversationId) this.ringingCallers.set(report.conversationId, { phone, at: nowMs });
      if (!phone && report.conversationId) phone = this.ringingCallers.get(report.conversationId)?.phone ?? null;
      const staffId = report.agentId ? await this.staffForTeleCmiAgent(report.agentId) : null;
      // Her phone rang: counted once per call and agent (the table refuses a second row).
      const ringId = report.conversationId ?? report.callId;
      // Recorded even when the caller's own event never reached us: the call report finds it by the conversation id.
      if (staffId && ringId) {
        await recordRing(this.prisma, { staffId, callId: ringId, phone, at: new Date(nowMs) });
        rang = true;
      }
      if (!phone) return { rang, ignored: 'ring of a call we have no caller for' };
      if (!this.inboundRouter) return { rang, ignored: 'no live router' };
      const shownKey = `${report.callId ?? report.conversationId ?? tenDigits(phone)}|${staffId ?? '*'}`;
      if (this.ringsShown.has(shownKey)) return { rang, ignored: 'ring already shown' };
      this.ringsShown.set(shownKey, nowMs);
      return { rang, announced: await this.inboundRouter.announceRinging(phone, staffId) };
    } catch (error) {
      this.logger.warn(`TeleCMI ring not shown: ${error instanceof Error ? error.message : 'unknown error'}`);
      return { rang, ignored: 'ring not shown' };
    }
  }

  /** Hands out waiting missed calls at once (in turn). Never breaks saving the missed call. */
  private async handOutNow(): Promise<void> {
    try {
      await this.missedCallAssigner?.assignWaiting(this.clock.now());
    } catch (error) {
      this.logger.warn(`Missed call not handed out at once (the sweep will): ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  /** The staff member whose calling phone is set for this TeleCMI agent id in TELECMI_AGENTS (an active one first). */
  private async staffForTeleCmiAgent(agentId: string | null): Promise<string | null> {
    const phone = teleCmiAgentPhone(agentId);
    if (!phone) return null;
    const rows = await this.prisma.staff.findMany({
      where: { callRoutingPhone: { not: null } },
      select: { id: true, status: true, callRoutingPhone: true },
    });
    let fallback: string | null = null;
    for (const row of rows) {
      let decrypted: string;
      try {
        decrypted = decryptCallRoutingPhone(row.callRoutingPhone!);
      } catch {
        continue;
      }
      if (tenDigits(decrypted) !== phone) continue;
      if (row.status === 'active') return row.id;
      fallback ??= row.id;
    }
    return fallback;
  }

  /**
   * An outgoing TeleCMI report with no id we know: the agent's own TeleCMI call
   * still open (initiated / ringing / answered), placed in the 2 hours before
   * the report (10 minutes after, for clock drift), to the number in `to`.
   *
   * 5 Dec (PR 271 review): the match must be unique, so a repeated report stays a no-op.
   * - A report already applied (the same agent's call to that number already closed with this
   *   report's exact time, which applyStatus saved as startedAt) returns that call: applyStatus
   *   then changes nothing, and the repeat can never close another open call.
   * - Two or more open calls by the same agent to the same number in the window: the report is
   *   refused (logged, no values), never given to the newest.
   */
  private async findTeleCmiOutbound(report: Extract<TeleCmiReport, { kind: 'status' }>) {
    const digits = report.otherPhone ? tenDigits(report.otherPhone) : '';
    if (digits.length !== 10) return null;
    const staffId = await this.staffForTeleCmiAgent(report.agentId);
    if (!staffId) return null;
    const reportedAt = report.event.startedAt ?? this.clock.now();
    const at = reportedAt.getTime();
    const select = { provider: true, providerCallId: true, subjectType: true, subjectId: true, extraNumberId: true } as const;
    const toThisNumber = async (rows: { provider: string; providerCallId: string; subjectType: string | null; subjectId: string | null; extraNumberId: string | null }[]) => {
      const out: { provider: string; providerCallId: string }[] = [];
      for (const row of rows) {
        if (!row.subjectType || !row.subjectId) continue;
        // Owner, 21 Dec 2026: a call to one of the record's extra numbers was dialled to that number, not the main phone.
        const dialled = row.extraNumberId
          ? (await this.prisma.extraContactNumber.findUnique({ where: { id: row.extraNumberId }, select: { phone: true } }))?.phone
          : (await this.loadSubject(row.subjectType, row.subjectId))?.phone;
        if (dialled && tenDigits(dialled) === digits) out.push({ provider: row.provider, providerCallId: row.providerCallId });
      }
      return out;
    };
    const applied = await toThisNumber(await this.prisma.callRecord.findMany({
      where: {
        provider: TELECMI_VENDOR,
        direction: 'outbound',
        staffId,
        providerStatus: { notIn: TELECMI_OPEN_STATUSES },
        startedAt: reportedAt,
      },
      take: 5,
      select,
    }));
    if (applied.length) return applied[0];
    const candidates = await toThisNumber(await this.prisma.callRecord.findMany({
      where: {
        provider: TELECMI_VENDOR,
        direction: 'outbound',
        staffId,
        providerStatus: { in: TELECMI_OPEN_STATUSES },
        createdAt: { gte: new Date(at - 2 * 60 * 60_000), lte: new Date(at + 10 * 60_000) },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select,
    }));
    if (candidates.length > 1) {
      this.logger.warn(`TeleCMI report ignored: ${candidates.length} open calls by the same agent to the same number (ambiguous)`);
      return null;
    }
    return candidates[0] ?? null;
  }

  /**
   * 4 Dec: an answered incoming TeleCMI call becomes an inbound call record:
   * the agent who answered (`user` → TELECMI_AGENTS → calling phone → staff)
   * and the caller when he is ours (job seeker, business, partner). Nothing
   * else moves (no attendance, retries or hits). Its recording is NOT copied
   * yet: incoming recordings are kept only with a recording consent signal
   * (RealTelephonyProvider, DPDP), which needs the owner's decision
   * (docs/testing/telecmi-research-4dec.md). A repeat is a no-op.
   */
  private async recordTeleCmiInbound(report: Extract<TeleCmiReport, { kind: 'status' }>) {
    const { event } = report;
    await settleRings(this.prisma, {
      callIds: [report.conversationId, event.providerCallId.replace(/^telecmi:/, '')],
      phone: report.otherPhone,
      at: event.startedAt ?? this.clock.now(),
      durationSec: event.durationSec,
      answered: event.answered,
      answeredBy: await this.staffForTeleCmiAgent(report.agentId),
    });
    const existing = await this.prisma.callRecord.findUnique({
      where: { provider_providerCallId: { provider: event.provider, providerCallId: event.providerCallId } },
      select: { id: true, code: true, recordingStoragePath: true },
    });
    if (existing) {
      // A repeated report (or one that brings the file name later) still gets its recording copied, once.
      if (!existing.recordingStoragePath) await this.copyIfCompleted(existing.id, event);
      return { id: existing.id, code: existing.code, unchanged: true };
    }
    const staffId = await this.staffForTeleCmiAgent(report.agentId);
    const caller = report.otherPhone && this.inboundRouter ? await this.inboundRouter.identify(report.otherPhone) : null;
    // Only a caller with no record: a known person's number stays on his record.
    const callerNumber = caller ? null : parseIndianMobile(report.otherPhone);
    try {
      const created = await this.prisma.callRecord.create({
        data: {
          code: await this.idService.generateCode('call'),
          provider: event.provider,
          providerCallId: event.providerCallId,
          direction: 'inbound',
          staffId,
          subjectType: caller?.type ?? null,
          subjectId: caller?.id ?? null,
          providerStatus: event.status,
          answered: event.answered,
          startedAt: event.startedAt,
          answeredAt: event.answeredAt,
          endedAt: event.endedAt,
          durationSec: event.durationSec,
          announcementPlayed: false,
          // 16 Dec 2026 (call log): the caller's number kept sealed (with its last 4 digits) so the agent can call him back from the log.
          dialledPhoneEncrypted: callerNumber ? encryptDialledNumber(callerNumber) : null,
          dialledPhoneLast4: callerNumber ? phoneLast4(callerNumber) : null,
          // 28 Dec 2026: a chat of a person whose call an agent took is that agent's, also for a number with no record yet.
          customerPhoneHash: noCodeProofOn() && parseIndianMobile(report.otherPhone) ? phoneProofHash(parseIndianMobile(report.otherPhone)!) : null,
        },
      });
      // 23 Dec 2026: incoming answered calls are recorded like outgoing ones: same copy, same storage, same retention.
      // (Before, only the outgoing path copied the file, so 0 of 29 incoming calls had a recording.)
      await this.copyIfCompleted(created.id, event);
      if (created.answered) await this.chatFollowsTheCall({ staffId, phones: [report.otherPhone], subject: { type: caller?.type, id: caller?.id } });
      return { id: created.id, code: created.code, unchanged: false };
    } catch (err) {
      if ((err as { code?: string })?.code !== 'P2002') throw err;
      const again = await this.prisma.callRecord.findUnique({
        where: { provider_providerCallId: { provider: event.provider, providerCallId: event.providerCallId } },
        select: { id: true, code: true },
      });
      return { id: again?.id ?? null, code: again?.code ?? null, unchanged: true };
    }
  }

  /**
   * Test mode only (call-test-mode.ts): the agent pretends what the phone system
   * would report for their own call, through applyStatus like a real report.
   * Outside test mode, or for someone else's call, the route does not exist (404).
   */
  async simulateForTest(actor: { id: string; role: string }, callRecordId: string, outcome: string | undefined) {
    if (!callTestModeEnabled()) throw new NotFoundException('Not found');
    const call = await this.prisma.callRecord.findUnique({ where: { id: callRecordId } });
    if (!call || call.staffId !== actor.id) throw new NotFoundException('Call not found');
    if (!outcome || !(CALL_TEST_OUTCOMES as readonly string[]).includes(outcome)) {
      throw new BadRequestException(`outcome must be one of ${CALL_TEST_OUTCOMES.join(', ')}`);
    }
    const now = this.clock.now();
    const base = { provider: call.provider, providerCallId: call.providerCallId, recordingUrl: null, direction: call.direction as CallStatusEvent['direction'] };
    let event: CallStatusEvent;
    switch (outcome as CallTestOutcome) {
      case 'answered':
        event = { ...base, status: 'answered', answered: true, startedAt: call.startedAt ?? now, answeredAt: now, endedAt: null, durationSec: null };
        break;
      case 'no_answer':
        event = { ...base, status: 'no_answer', answered: false, startedAt: call.startedAt ?? now, answeredAt: null, endedAt: now, durationSec: 0 };
        break;
      case 'ended': {
        if (!call.answered || !call.answeredAt) throw new BadRequestException('Pretend they answered first');
        const durationSec = Math.max(1, Math.round((now.getTime() - call.answeredAt.getTime()) / 1000));
        event = { ...base, status: 'completed', answered: true, startedAt: call.startedAt ?? call.answeredAt, answeredAt: call.answeredAt, endedAt: now, durationSec };
        break;
      }
    }
    this.logger.log(`[CALL TEST MODE] ${call.code}: pretend ${outcome}`);
    const applied = await this.applyStatus(event);
    if (outcome === 'ended') await this.storeTestRecording(call.id, actor.role);
    return applied;
  }

  /**
   * 29 Nov: test calls had nothing to listen to. When a pretend call ends, a
   * short dummy recording (test-recordings.ts) is stored exactly where a real
   * one is copied to, so "Listen to calls" plays it. A failure only logs.
   */
  private async storeTestRecording(callRecordId: string, role: string): Promise<void> {
    try {
      const current = await this.prisma.callRecord.findUnique({ where: { id: callRecordId }, select: { recordingStoragePath: true } });
      if (!current || current.recordingStoragePath) return;
      const path = `calls/${callRecordId}.audio`;
      await this.storage.put(path, testRecordingFor(role), 'audio/mpeg');
      await this.prisma.callRecord.update({ where: { id: callRecordId }, data: { recordingStoragePath: path } });
    } catch (err) {
      this.logger.warn(`[CALL TEST MODE] dummy recording not stored for ${callRecordId}: ${String(err)}`);
    }
  }

  /** The only writer of providerStatus, answered, times and duration. */
  async applyStatus(event: CallStatusEvent) {
    const existing = await this.prisma.callRecord.findUnique({
      where: {
        provider_providerCallId: {
          provider: event.provider,
          providerCallId: event.providerCallId,
        },
      },
    });

    if (!existing) {
      const created = await this.prisma.callRecord.create({
        data: {
          code: await this.idService.generateCode('call'),
          provider: event.provider,
          providerCallId: event.providerCallId,
          direction: event.direction,
          providerStatus: event.status,
          answered: event.answered,
          startedAt: event.startedAt,
          answeredAt: event.answeredAt,
          endedAt: event.endedAt,
          durationSec: event.durationSec,
        },
      });
      await this.copyIfCompleted(created.id, event);
      await this.recordContactAttemptIfFinal(created);
      await this.reflectOnAttendance(null, created);
      await this.followThrough.onStatusChanged(null, created);
      return { id: created.id, code: created.code, unchanged: false };
    }

    if (!canAdvanceCallStatus(existing.providerStatus, event.status)) {
      return { id: existing.id, code: existing.code, unchanged: true };
    }

    const updated = await this.prisma.callRecord.update({
      where: { id: existing.id },
      data: {
        providerStatus: event.status,
        answered: event.answered,
        startedAt: event.startedAt ?? existing.startedAt,
        answeredAt: event.answeredAt ?? existing.answeredAt,
        endedAt: event.endedAt ?? existing.endedAt,
        durationSec: event.durationSec ?? existing.durationSec,
        direction: event.direction ?? existing.direction,
      },
    });
    await this.copyIfCompleted(existing.id, event);
    await this.recordContactAttemptIfFinal(updated);
    await this.reflectOnAttendance(existing, updated);
    await this.followThrough.onStatusChanged(existing, updated);
    if (updated.answered && !existing.answered && updated.direction !== 'inbound') await this.chatFollowsOutboundCall(updated);
    return { id: existing.id, code: existing.code, unchanged: false };
  }

  /**
   * Owner, 25 Dec 2026: the agent who talks to a person keeps that person's WhatsApp chat (first speaker keeps). Never breaks
   * saving the call: a failure is only logged.
   */
  private async chatFollowsTheCall(input: { staffId: string | null | undefined; phones: (string | null | undefined)[]; subject?: { type: string | null | undefined; id: string | null | undefined } }): Promise<void> {
    try {
      await chatFollowsCall(this.prisma, input, this.clock.now(), this.live);
    } catch (error) {
      this.logger.warn(`Chat did not follow the call: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  /** An answered call the agent placed: the number is the record's (main or the extra number dialled), or the pad number sealed on the call. */
  private async chatFollowsOutboundCall(call: CallRecord): Promise<void> {
    try {
      if (!call.staffId) return;
      const phones: (string | null)[] = [];
      if (call.extraNumberId) {
        phones.push((await this.prisma.extraContactNumber.findUnique({ where: { id: call.extraNumberId }, select: { phone: true } }))?.phone ?? null);
      } else if (call.subjectType && call.subjectId) {
        phones.push((await this.loadSubject(call.subjectType, call.subjectId))?.phone ?? null);
      }
      if (call.dialledPhoneEncrypted) {
        try { phones.push(decryptDialledNumber(call.dialledPhoneEncrypted)); } catch { /* not readable: the record's number is enough */ }
      }
      await this.chatFollowsTheCall({ staffId: call.staffId, phones, subject: call.extraNumberId ? undefined : { type: call.subjectType, id: call.subjectId } });
    } catch (error) {
      this.logger.warn(`Chat did not follow the call: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  /**
   * answeredAt starts On call. endedAt after an answer starts After-call notes.
   * A repeat webhook does not reach here. A call that was never answered stays put.
   */
  private async reflectOnAttendance(
    before: { staffId: string | null; answeredAt: Date | null; endedAt: Date | null } | null,
    after: { staffId: string | null; answeredAt: Date | null; endedAt: Date | null; agentOutcomeAt?: Date | null },
  ): Promise<void> {
    if (!after.staffId) return;
    const answeredNow = after.answeredAt !== null && before?.answeredAt == null;
    const endedNow = after.endedAt !== null && before?.endedAt == null;
    if (endedNow && after.answeredAt) {
      await this.attendance.onCallEnded(after.staffId);
      // #222 review: the outcome was saved before the end event arrived, so the notes are already done.
      if (after.agentOutcomeAt) await this.endNotes(after.staffId);
      return;
    }
    if (answeredNow) {
      await this.attendance.onCallAnswered(after.staffId);
    }
  }

  private async recordContactAttemptIfFinal(call: CallRecord) {
    if (
      !FINAL_CALL_STATUSES.includes(
        call.providerStatus as (typeof FINAL_CALL_STATUSES)[number],
      )
    ) {
      return;
    }
    if (call.subjectType !== 'job_seeker' || !call.subjectId) {
      return;
    }
    const existing = await this.prisma.contactAttempt.findUnique({
      where: { callRecordId: call.id },
    });
    if (existing) {
      return;
    }
    const attemptedAt = call.startedAt ?? call.createdAt;
    const parts = getCalendarPartsInTimezone(attemptedAt, 'Asia/Kolkata');
    const timeOfDay = parts.hour < 12 ? 'am' : 'pm';
    try {
      await this.prisma.contactAttempt.create({
        data: {
          jobSeekerId: call.subjectId,
          channel: 'call',
          outcome: call.answered ? 'picked_up' : 'no_pickup',
          attemptedAt,
          timeOfDay,
          staffId: call.staffId,
          callRecordId: call.id,
        },
      });
    } catch (err: unknown) {
      if ((err as { code?: string })?.code !== 'P2002') {
        throw err;
      }
    }
  }

  async place(
    actor: CallActor,
    input: {
      subjectType?: string;
      subjectId?: string;
      purpose?: string;
      relatedType?: string;
      relatedId?: string;
      /** Owner, 21 Dec 2026: call one of this record's saved extra numbers instead of its main phone (never a typed number). */
      extraNumberId?: string;
    },
  ) {
    const subjectType = input.subjectType ?? '';
    const subjectId = input.subjectId ?? '';
    let purpose = input.purpose ?? '';
    let related = { relatedType: input.relatedType ?? null, relatedId: input.relatedId ?? null };
    if (subjectType !== 'job_seeker' && subjectType !== 'business' && subjectType !== 'referral') {
      throw new BadRequestException('subjectType must be job_seeker, business or referral');
    }
    if (!subjectId) {
      throw new BadRequestException('subjectId is required');
    }
    if (!isCallPurpose(purpose)) {
      throw new BadRequestException('purpose is not one of the allowed call purposes');
    }

    // Owner, 21 Dec 2026: a call agent places no new call until he has picked the outcome of his last answered call.
    await assertNoPendingOutcome(this.prisma, actor);

    const subject = await this.loadSubject(subjectType, subjectId);
    if (!subject) {
      throw new NotFoundException('The person or business to call was not found');
    }
    // 23 Dec 2026: a banned job seeker is called by nobody (he is in no list; this stops a call placed by id or code).
    if (subjectType === 'job_seeker' && (await this.prisma.jobSeeker.count({ where: { id: subject.id, status: BANNED_STATUS } })) > 0) {
      throw new NotFoundException('The person or business to call was not found');
    }
    // 21 Nov fixes: "do not call" blocks every call until a Team Lead lifts it.
    if (await callsBlocked(this.prisma, { subjectType, subjectId: subject.id })) {
      throw new ForbiddenException('This person asked not to be called (do not call). A Team Lead can lift it.');
    }

    if (subjectType === 'job_seeker' && purpose !== 'consent_explain') {
      const hasCallRecordingConsent = await this.consentService.hasConsent(
        'job_seeker',
        subject.id,
        'call_recording',
      );
      // Owner, 18 Dec 2026: calling back someone we spoke to who has not finished consent yet ("Call again" on the Call
      // page) must work. Before his consent, such a call IS the call that explains it: it is placed and recorded as
      // `consent_explain`. Owner, 29 Dec 2026 ("call was not going"): that holds for EVERY Call button, so a job or follow-up
      // call to him is no longer refused; it becomes that same consent call, and the job it was about is not sent along.
      // A person who gave it once and withdrew it is never called this way (review on #469): only someone who has not
      // answered the recording question yet (no consent row at all).
      const recordingAnswered = hasCallRecordingConsent
        ? true
        : (await this.prisma.consent.count({ where: { subjectType: 'job_seeker', subjectId: subject.id, purpose: 'call_recording' } })) > 0;
      if (!hasCallRecordingConsent && !recordingAnswered) {
        if (purpose !== 'general') related = { relatedType: null, relatedId: null };
        purpose = 'consent_explain';
      } else if (!hasCallRecordingConsent) {
        throw new ForbiddenException(
          'Consent for call_recording is required before calling a job seeker',
        );
      }
    }

    if (
      subjectType === 'job_seeker' &&
      ['offer', 'follow_up', 'interview_result', 'joining_confirmation', 'match_call'].includes(purpose)
    ) {
      const hasJobMatchingConsent = await this.consentService.hasConsent(
        'job_seeker',
        subject.id,
        'job_matching',
      );
      // He agreed to recorded calls but not to job matching (yet): an ordinary call, never a job call.
      if (!hasJobMatchingConsent) {
        purpose = 'general';
        related = { relatedType: null, relatedId: null };
      }
    }

    await this.assertCanCall(actor, subjectType, subject);

    // Owner, 21 Dec 2026: only a number saved on THIS record as an extra number (business or job seeker) can be dialled
    // instead of the main phone; anything else is refused before the calling system is asked.
    let dialledPhone = subject.phone;
    let extraNumberId: string | null = null;
    if (input.extraNumberId !== undefined && input.extraNumberId !== null && input.extraNumberId !== '') {
      if (typeof input.extraNumberId !== 'string' || (subjectType !== 'business' && subjectType !== 'job_seeker')) {
        throw new BadRequestException('extraNumberId is a saved extra number of this business or job seeker');
      }
      const extra = await this.prisma.extraContactNumber.findFirst({
        where: { id: input.extraNumberId, subjectType, subjectId: subject.id },
        select: { id: true, phone: true },
      });
      if (!extra) throw new NotFoundException('That extra number is not saved on this record');
      dialledPhone = extra.phone;
      extraNumberId = extra.id;
    }

    // Owner decision (5 Dec 2026): calls are placed at any time of day. There
    // is no company calling window and the person's own best time to call is
    // only shown to the agent — neither refuses a call.

    const caller = await this.prisma.staff.findUnique({
      where: { id: actor.id },
      select: { callRoutingPhone: true },
    });
    if (!caller?.callRoutingPhone) {
      // 1 Dec (browser test): only call agents have the Home card; say where each role sets it.
      const where: Record<string, string> = {
        field_agent: 'Laboura Field → Me → "Your calling phone" (your Team Lead can also set it)',
        call_agent: 'Home → "Your calling phone" (your Team Lead, a Manager or the CEO can also set it on Team & Access)',
        team_lead: 'ask your Manager or the CEO to set it on Team & Access → Access → "Set calling phone"',
        manager: 'ask the CEO to set it on Team & Access → Access → "Set calling phone"',
        // C2-15 (5 Dec): the CEO sets his own.
        ceo: 'Team & Access → Staff & roles → your own row → Access → "Set calling phone"',
      };
      throw new BadRequestException(
        `Set the phone the calling system rings before placing a call: ${where[actor.role] ?? 'Team & Access → Access → "Set calling phone" on your own row'}`,
      );
    }
    const agentPhone = normaliseIndianMobile(decryptCallRoutingPhone(caller.callRoutingPhone));
    if (!(await this.mayPlaceCallNow(actor))) {
      throw new BadRequestException(
        actor.role === 'field_agent'
          ? 'Calls are placed only while you are Available, On visit or Travelling'
          : 'Calls are placed only while you are Available',
      );
    }

    const provider = this.telephony.getCapacity().vendor;
    const code = await this.idService.generateCode('call');
    const created = await this.prisma.callRecord.create({
      data: {
        code,
        provider,
        providerCallId: `pending-${code}`,
        direction: 'outbound',
        staffId: actor.id,
        subjectType,
        subjectId: subject.id,
        purpose,
        relatedType: related.relatedType,
        relatedId: related.relatedId,
        providerStatus: 'initiated',
        answered: false,
        // 7 Dec: saved as played only when the calling system really plays the notice (see result.consentAnnounced below).
        announcementPlayed: false,
        // NO_CODE_PROOF: the number dialled, as a keyed hash, so this agent's answered call can prove it (null while the setting is off).
        customerPhoneHash: noCodeProofOn() ? phoneProofHash(dialledPhone) : null,
        extraNumberId,
        dialledPhoneLast4: extraNumberId ? phoneLast4(dialledPhone) : null,
      },
    });

    const result = await this.telephony.initiateOutboundCall({
      agentPhone,
      // Both legs dialled in the one stored format (+91 and 10 digits).
      customerPhone: normaliseIndianMobile(dialledPhone),
      recordCall: true,
      ringAgentFirst: true,
      // Office staff take the call in the browser; only field agents have their mobile rung first.
      ringMode: actor.role === 'field_agent' ? 'mobile' : 'browser',
      announcement: CALL_ANNOUNCEMENT,
      metadata: { callRecordId: created.id },
    });

    // 7 Dec: the calling system refused the call (e.g. TeleCMI "authentication failed"): say so at once. Before this the
    // screen stayed on "Calling..." for ever and the "call not made" flag was closed although no call was placed.
    if (result.status === 'failed') {
      await this.prisma.callRecord.update({ where: { id: created.id }, data: { providerStatus: 'failed' } });
      this.logger.warn(`Call ${created.code} was refused by the calling system: ${result.error ?? 'no reason given'}`);
      throw new ServiceUnavailableException('The call could not be placed: the calling system refused it. Nothing was dialled. Tell your Team Lead.');
    }

    // A call was really placed: the Team Lead's "app sign-up call not made" flag for him closes,
    // whatever the call's outcome turns out to be (21 Nov fixes).
    await this.closeNotAttemptedFlags(subjectType, subject.id, created.code);

    const newCallId = result.callId && result.callId !== created.providerCallId ? result.callId : undefined;
    if (newCallId !== undefined) {
      await this.prisma.callRecord.update({ where: { id: created.id }, data: { providerCallId: newCallId } });
    }
    if (result.consentAnnounced) {
      await this.prisma.callRecord.update({ where: { id: created.id }, data: { announcementPlayed: true } });
    }

    return { callRecordId: created.id };
  }

  /**
   * Who may place a call right now (21 Nov, B2): Available, and for a field
   * agent also On visit or Travelling, since at a shop the status is On visit
   * (calling candidates from the shop is the whole point of the visit).
   */
  private async mayPlaceCallNow(actor: CallActor): Promise<boolean> {
    // The CEO has no attendance day or status, so he is never "Available": he may call any time.
    if (actor.role === 'ceo') return true;
    if (await this.attendance.isAvailable(actor.id)) return true;
    if (actor.role !== 'field_agent') return false;
    const today = await this.attendance.today(actor.id);
    return Boolean(today.status && FIELD_CALLING_STATUSES.includes(today.status) && !today.logoutAt);
  }

  /**
   * Owner, 21 Dec 2026: the new outcome list (`outcome`, `reasons`, `note`, `followUpAt`, `month`; contact-outcomes.ts) or an
   * old value (`agentOutcome`, still accepted). Either way the existing call logic runs on the matching old value and the
   * result is also kept in the outcome history (ContactOutcome), for every answered call, with a record or not.
   */
  async recordOutcome(
    actor: CallActor,
    id: string,
    input: { agentOutcome?: string; reason?: string; callbackAt?: string; outcome?: string; reasons?: string[]; note?: string; followUpAt?: string; month?: string; days?: number },
  ) {
    const now = this.clock.now();
    let valid: ValidOutcome | null = null;
    let legacy: { agentOutcome?: string; reason?: string; callbackAt?: string } = input;
    if (input.outcome !== undefined && input.outcome !== null) {
      valid = validateOutcome(input, now);
      const text = [...valid.reasons, valid.note ? `${valid.reasons.length ? 'other: ' : ''}${valid.note}` : ''].filter(Boolean).join(', ');
      legacy = {
        agentOutcome: toLegacyCallOutcome(valid.outcome),
        reason: text || undefined,
        callbackAt: valid.outcome === 'call_back' && valid.followUpAt ? valid.followUpAt.toISOString() : undefined,
      };
    }
    if (this.contactOutcomes) {
      // An outcome is changed by its owner on the day he recorded it; after that only his Team Lead, Manager or the CEO (POST /contact-outcomes/:id/correct).
      const earlier = await this.prisma.contactOutcome.findUnique({ where: { callRecordId: id }, select: { createdAt: true, staffId: true } });
      if (earlier && earlier.staffId === actor.id && !sameIstDay(earlier.createdAt, now)) {
        throw new ForbiddenException('You can change your own outcome only on the day you recorded it. Ask your Team Lead.');
      }
    }
    const result = await this.recordOutcomeInner(actor, id, legacy);
    if (!this.contactOutcomes) return result;
    if (!valid) {
      const mapped = mapOldOutcome(input.agentOutcome);
      if (!mapped) return result; // an offer call's accepted / rejected offer: not in this list
      const at = input.callbackAt ? new Date(input.callbackAt) : null;
      valid = this.contactOutcomes.legacyValid(mapped, { followUpAt: at && !Number.isNaN(at.getTime()) ? at : null, note: input.reason ?? null });
    }
    const call = await this.prisma.callRecord.findUniqueOrThrow({ where: { id } });
    const { channel, callbackTaskId } = await this.contactOutcomes.channelOfCall(call);
    await this.contactOutcomes.write({
      channel,
      source: channel === 'missed_call' ? 'missed_call' : 'call',
      staffId: actor.id,
      valid,
      phone: await this.contactOutcomes.phoneOfCall(call),
      subjectType: call.subjectType,
      subjectId: call.subjectId,
      callRecordId: call.id,
      callbackTaskId,
      now,
    });
    return result;
  }

  private async recordOutcomeInner(
    actor: CallActor,
    id: string,
    input: { agentOutcome?: string; reason?: string; callbackAt?: string },
  ) {
    const row = await this.prisma.callRecord.findUnique({ where: { id } });
    if (!row) {
      throw new NotFoundException('Call not found');
    }
    if (row.staffId !== actor.id) {
      throw new ForbiddenException('Only the person who made the call can record the outcome');
    }
    const agentOutcome = input.agentOutcome ?? '';
    if (!isAgentOutcome(agentOutcome)) {
      throw new BadRequestException('agentOutcome is not one of the allowed outcomes');
    }
    const noAnswer = NO_ANSWER_OUTCOMES.includes(agentOutcome);
    // "Busy" and "switched off" may be told about a call nobody answered, once it has ended.
    const ended = (FINAL_CALL_STATUSES as readonly string[]).includes(row.providerStatus);
    if (!row.answered && !(noAnswer && ended)) {
      throw new BadRequestException(
        noAnswer ? 'Wait until the call has ended to mark it busy or switched off' : 'A call that was not answered cannot have an outcome',
      );
    }
    if (noAnswer && !row.answered) {
      // The phone system already treated it as no answer (retry, WhatsApp): only the label is kept.
      const at = this.clock.now();
      await this.prisma.callRecord.update({ where: { id: row.id }, data: { agentOutcome, agentOutcomeReason: input.reason?.trim() || null, agentOutcomeAt: at } });
      await this.auditService.log({
        actorId: actor.id,
        action: 'call.outcome_recorded',
        entityType: 'call_record',
        entityCode: row.code,
        after: { agentOutcome },
        changedFields: ['agentOutcome'],
      });
      await this.endNotes(actor.id);
      return { callRecordId: row.id, agentOutcome };
    }
    const reason = typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim() : null;
    const at = this.clock.now();
    if (agentOutcome === 'rejected_offer' && !reason) {
      throw new BadRequestException('A reason is required when he turns down the offer');
    }
    // "Call me back" needs a date and time, which puts the person back on the list then.
    let callbackAt: Date | null = null;
    if (agentOutcome === 'callback_requested') {
      callbackAt = await this.validCallbackTime(input.callbackAt, at);
    }
    await this.prisma.callRecord.update({
      where: { id: row.id },
      data: {
        agentOutcome,
        agentOutcomeReason: reason,
        agentOutcomeAt: at,
      },
    });
    await this.auditService.log({
      actorId: actor.id,
      action: 'call.outcome_recorded',
      entityType: 'call_record',
      entityCode: row.code,
      after: { agentOutcome },
      reason,
      changedFields: ['agentOutcome'],
    });
    if (row.subjectType && row.subjectId && noAnswer) {
      // Answered by a network message: treated as no answer (retry rules, 3-try limit).
      const updated = await this.prisma.callRecord.findUniqueOrThrow({ where: { id: row.id } });
      await this.followThrough.onAgentNoAnswer(updated);
      await this.endNotes(actor.id);
      return { callRecordId: row.id, agentOutcome };
    }
    if (row.subjectType && row.subjectId && STOP_OUTCOMES.includes(agentOutcome)) {
      await this.blockContact(actor, row, agentOutcome as ContactBlockKind, at);
    }
    if (row.subjectType && row.subjectId) {
      // Whatever he said, earlier callbacks and retries for him are done.
      await this.prisma.callTask.updateMany({
        where: {
          subjectType: row.subjectType,
          subjectId: row.subjectId,
          status: 'open',
          OR: [{ sourceCallRecordId: null }, { sourceCallRecordId: { not: row.id } }],
        },
        data: { status: 'done', doneAt: at, doneCallRecordId: row.id },
      });
      if (callbackAt) {
        await this.prisma.callTask.upsert({
          where: { sourceCallRecordId_kind: { sourceCallRecordId: row.id, kind: 'callback' } },
          create: {
            staffId: actor.id,
            subjectType: row.subjectType,
            subjectId: row.subjectId,
            kind: 'callback',
            dueAt: callbackAt,
            sourceCallRecordId: row.id,
          },
          update: { dueAt: callbackAt, status: 'open', doneAt: null, doneCallRecordId: null },
        });
      }
    }
    await this.endNotes(actor.id);
    return { callRecordId: row.id, agentOutcome, ...(callbackAt ? { callbackAt: callbackAt.toISOString() } : {}) };
  }

  /** Outcome saved = the notes are written: After-call work ends now (a failure only logs). */
  private async endNotes(staffId: string): Promise<void> {
    try {
      await this.attendance.endAfterCallNotes(staffId);
    } catch (err) {
      this.logger.warn(`After-call work not ended for ${staffId}: ${String(err)}`);
    }
  }

  /**
   * "Wrong number" / "do not call" (21 Nov fixes): a live block for the person
   * (no retries, no automatic messages; do not call also no calls), every open
   * call task and missed call for him closed, and a wrong number on a paid job
   * seeker goes to the Team Lead.
   */
  private async blockContact(actor: CallActor, row: CallRecord, kind: ContactBlockKind, at: Date): Promise<void> {
    const subject = { subjectType: row.subjectType!, subjectId: row.subjectId! };
    const loaded = await this.loadSubject(subject.subjectType, subject.subjectId);
    const liveKey = liveKeyOf(subject, kind);
    await this.prisma.contactBlock.upsert({
      where: { liveKey },
      create: {
        subjectType: subject.subjectType,
        subjectId: subject.subjectId,
        kind,
        phoneHash: phoneHash(loaded?.phone),
        callRecordId: row.id,
        byStaffId: actor.id,
        liveKey,
      },
      update: { phoneHash: phoneHash(loaded?.phone), callRecordId: row.id, byStaffId: actor.id },
    });
    // Sign-up help tasks too: nothing more is planned for him.
    await this.prisma.callTask.updateMany({
      where: { subjectType: subject.subjectType, subjectId: subject.subjectId, status: 'open' },
      data: { status: 'cancelled', doneAt: at, doneCallRecordId: row.id },
    });
    const digits = loaded?.phone ? loaded.phone.replace(/\D/g, '').slice(-10) : '';
    if (digits.length === 10) {
      await this.prisma.callbackTask.updateMany({
        where: { status: { in: ['pending', 'assigned'] }, phone: { endsWith: digits } },
        data: { status: 'completed', completedAt: at },
      });
    }
    await this.auditService.log({
      actorId: actor.id,
      action: 'call.contact_blocked',
      entityType: subject.subjectType,
      entityCode: subject.subjectId,
      after: { kind, callRecordId: row.id },
      changedFields: ['contactBlock'],
      reason: kind === 'do_not_call' ? 'Asked not to be called' : 'Wrong number',
    });
    if (kind === 'wrong_number' && subject.subjectType === 'job_seeker') {
      const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: subject.subjectId }, select: { paymentReceivedAt: true } });
      if (seeker?.paymentReceivedAt) {
        const open = await this.prisma.reviewFlag.findFirst({
          where: { kind: 'wrong_number_paid', subjectType: 'job_seeker', subjectId: subject.subjectId, status: 'open' },
          select: { id: true },
        });
        if (!open) {
          await this.reviewFlags.raise({
            kind: 'wrong_number_paid',
            subjectType: 'job_seeker',
            subjectId: subject.subjectId,
            raisedForStaffId: actor.id,
            details: { callRecordId: row.id, callCode: row.code },
          });
        }
      }
    }
  }

  /**
   * A Team Lead (own team's people), Manager or the CEO lifts a wrong number or
   * do not call, with a reason (audited).
   */
  async liftContactBlock(actor: CallActor, subjectType: string, subjectId: string, kind: string, reason: string | undefined) {
    if (!['team_lead', 'manager', 'ceo'].includes(actor.role)) {
      throw new ForbiddenException('Only a Team Lead, Manager or the CEO lifts a wrong number or do not call');
    }
    if (kind !== 'wrong_number' && kind !== 'do_not_call') throw new BadRequestException('kind is wrong_number or do_not_call');
    const why = typeof reason === 'string' ? reason.trim() : '';
    if (!why) throw new BadRequestException('A reason is needed');
    const live = await this.prisma.contactBlock.findUnique({ where: { liveKey: liveKeyOf({ subjectType, subjectId }, kind) } });
    if (!live) throw new NotFoundException('No live block of that kind for this person');
    if (actor.role === 'team_lead') {
      // Decided by who looks after the person (assigned, else registering agent; a business's
      // account agent, else lead creator); only a person nobody looks after falls back to who recorded it.
      const owners = await this.ownersOf(subjectType, subjectId);
      const candidates = owners.length ? owners : [live.byStaffId].filter((x): x is string => Boolean(x));
      let mine = false;
      for (const owner of candidates) if (await this.team.includes(actor.id, owner)) mine = true;
      if (!mine) throw new ForbiddenException("A Team Lead lifts a block only for their own team's people");
    }
    const lifted = await this.prisma.contactBlock.updateMany({
      where: { id: live.id, liftedAt: null },
      data: { liftedAt: this.clock.now(), liftedByStaffId: actor.id, liftReason: why.slice(0, 300), liveKey: null },
    });
    if (lifted.count !== 1) throw new NotFoundException('No live block of that kind for this person');
    await this.auditService.log({
      actorId: actor.id,
      action: 'call.contact_block_lifted',
      entityType: subjectType,
      entityCode: subjectId,
      before: { kind },
      after: { lifted: true },
      changedFields: ['contactBlock'],
      reason: why,
    });
    return { lifted: true, kind };
  }

  private async closeNotAttemptedFlags(subjectType: string, subjectId: string, callCode: string): Promise<void> {
    const open = await this.prisma.reviewFlag.findMany({
      where: { kind: 'signup_call_not_attempted', subjectType, subjectId, status: 'open' },
      select: { id: true },
    });
    for (const flag of open) {
      const done = await this.prisma.reviewFlag.updateMany({
        where: { id: flag.id, status: 'open' },
        data: { status: 'resolved', resolvedAt: this.clock.now(), resolution: `Call placed (${callCode})` },
      });
      if (done.count) await this.reviewFlags.refreshBell(flag.id).catch(() => undefined);
    }
  }

  private async ownersOf(subjectType: string, subjectId: string): Promise<string[]> {
    if (subjectType === 'job_seeker' || subjectType === 'referral') {
      const row =
        subjectType === 'job_seeker'
          ? await this.prisma.jobSeeker.findUnique({ where: { id: subjectId }, select: { assignedStaffId: true, registeredByStaffId: true } })
          : await this.prisma.referral.findUnique({ where: { id: subjectId }, select: { assignedStaffId: true, registeredByStaffId: true } });
      const owner = row?.assignedStaffId ?? row?.registeredByStaffId;
      return owner ? [owner] : [];
    }
    if (subjectType === 'business') {
      const b = await this.prisma.business.findUnique({ where: { id: subjectId }, select: { accountAgentId: true, leadCreatedByStaffId: true } });
      const owner = b?.accountAgentId ?? b?.leadCreatedByStaffId;
      return owner ? [owner] : [];
    }
    return [];
  }

  /** A callback must be in the future (any time of day: owner decision, 5 Dec 2026). */
  private async validCallbackTime(value: string | undefined, now: Date): Promise<Date> {
    const when = typeof value === 'string' ? new Date(value) : null;
    if (!when || Number.isNaN(when.getTime())) {
      throw new BadRequestException('"Call me back" needs a date and time');
    }
    if (when.getTime() <= now.getTime()) {
      throw new BadRequestException('The callback time must be in the future');
    }
    return when;
  }

  /**
   * 10 Dec 2026: a call to a number nobody knew has no person. After the agent registers the person from
   * the call, the call is linked to the new record. Own call only, only while it has no person, only a
   * record this agent registered (or captured as a lead) in the last 2 hours; audited. Owner, 31 Dec 2026: a call to
   * another number than the record's is joined only when the agent said it is the same person (`otherNumber`).
   */
  async linkSubject(actor: CallActor, id: string, input: { subjectType?: string; subjectId?: string; otherNumber?: boolean }) {
    const row = await this.prisma.callRecord.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Call not found');
    if (row.staffId !== actor.id) throw new ForbiddenException('Only the person who made the call can link it');
    if (row.subjectType || row.subjectId) throw new BadRequestException('This call already has a person');
    const subjectType = input?.subjectType ?? '';
    const subjectId = input?.subjectId ?? '';
    if (subjectType !== 'job_seeker' && subjectType !== 'business' && subjectType !== 'referral') {
      throw new BadRequestException('subjectType must be job_seeker, business or referral');
    }
    if (!subjectId.trim()) throw new BadRequestException('subjectId is required');
    const since = new Date(this.clock.now().getTime() - LINK_SUBJECT_WINDOW_MS);
    const mine = (staffField: string) => ({ [staffField]: actor.id, createdAt: { gte: since } });
    const code = subjectId.trim();
    let record: { id: string; code: string; phone: string | null; whatsappPhone?: string | null; contactWhatsAppPhone?: string | null } | null = null;
    if (subjectType === 'job_seeker') {
      record = await this.prisma.jobSeeker.findFirst({ where: { OR: [{ id: code }, { code }], ...mine('registeredByStaffId') }, select: { id: true, code: true, phone: true, whatsappPhone: true } });
    } else if (subjectType === 'business') {
      record = await this.prisma.business.findFirst({ where: { OR: [{ id: code }, { code }], ...mine('leadCreatedByStaffId') }, select: { id: true, code: true, phone: true, contactWhatsAppPhone: true } });
    } else {
      record = await this.prisma.referral.findFirst({ where: { OR: [{ id: code }, { code }], ...mine('registeredByStaffId') }, select: { id: true, code: true, phone: true } });
    }
    // The same answer for a record that does not exist and one that is not this agent's, so codes cannot be probed.
    if (!record) throw new NotFoundException('No record you registered in the last 2 hours matches');
    const numbers = [record.phone, record.whatsappPhone, record.contactWhatsAppPhone].filter((n): n is string => Boolean(n));
    const otherNumber = row.customerPhoneHash !== null && !numbers.some((n) => phoneProofHash(n) === row.customerPhoneHash);
    if (otherNumber && input.otherNumber !== true) {
      throw new ConflictException({ message: 'This call was to another number than the record has. Say it is the same person to join them.', reason: 'other_number' });
    }
    const updated = await this.prisma.callRecord.updateMany({
      where: { id: row.id, subjectType: null, subjectId: null },
      data: { subjectType, subjectId: record.id },
    });
    if (updated.count !== 1) throw new BadRequestException('This call already has a person');
    await this.auditService.log({
      actorId: actor.id,
      action: 'call.subject_linked',
      entityType: 'call_record',
      entityCode: row.code,
      after: { subjectType, subjectCode: record.code, ...(otherNumber ? { otherNumber: true } : {}) },
      changedFields: ['subjectType', 'subjectId'],
    });
    return { callRecordId: row.id, subjectType, subjectId: record.id, subjectCode: record.code };
  }

  async getOne(actor: CallActor, id: string) {
    const row = await this.prisma.callRecord.findUnique({ where: { id } });
    if (!row) {
      throw new NotFoundException('Call not found');
    }
    if (!(await this.canRead(actor, row))) {
      throw new ForbiddenException('You cannot view this call');
    }
    // 29 Nov: the field app shows its "Pretend they answered" buttons only when this is true.
    return { ...this.toPublic(row), testMode: callTestModeEnabled() };
  }

  async list(actor: CallActor, subjectType: string, subjectId: string) {
    const subject = await this.loadSubject(subjectType, subjectId);
    const resolvedSubjectId = subject ? subject.id : subjectId;
    const staffIds = await this.visibleStaffIds(actor);
    // A Manager: calls by his reporting tree and calls nobody made yet (AGENTS.md §7, rev 182).
    const managerWhere = actor.role === 'manager' ? managerCallWhere(await managerTreeIds(this.prisma, actor.id)) : null;
    const rows = await this.prisma.callRecord.findMany({
      where: {
        subjectType,
        subjectId: resolvedSubjectId,
        ...(staffIds ? { staffId: { in: staffIds } } : {}),
        ...(managerWhere ? { AND: [managerWhere] } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.toPublic(row));
  }

  async recordingLink(actor: CallActor, id: string) {
    const row = await this.prisma.callRecord.findUnique({ where: { id } });
    if (!row) {
      throw new NotFoundException('Call not found');
    }
    if (!(await this.canListen(actor, row))) {
      throw new ForbiddenException('You cannot listen to this recording');
    }
    // A recording past its keep time is never handed out, even if the file clean-up has not removed it yet.
    if (!row.recordingStoragePath || row.recordingDeletedAt) {
      throw new NotFoundException('Recording is not available');
    }
    const url = await this.storage.signedUrl(row.recordingStoragePath, RECORDING_LINK_TTL_SECONDS);
    await this.auditService.log({
      actorId: actor.id,
      action: 'call.recording.listened',
      entityType: 'call_record',
      entityCode: row.code,
      after: { callRecordId: row.id },
      changedFields: [],
    });
    return { url, expiresInSeconds: RECORDING_LINK_TTL_SECONDS };
  }

  private async copyIfCompleted(callRecordId: string, event: CallStatusEvent): Promise<void> {
    if (event.status !== 'completed' || !event.recordingUrl) {
      return;
    }
    try {
      await this.copyJob.run(callRecordId, event.recordingUrl);
    } catch (err) {
      this.logger.warn(`Recording copy failed for ${callRecordId}`);
      try {
        await this.copyJob.schedule(callRecordId, event.recordingUrl);
      } catch {
        this.logger.warn(`Recording copy retry was not queued for ${callRecordId}: ${String(err)}`);
      }
    }
  }

  private toPublic(row: CallRecord) {
    return {
      id: row.id,
      code: row.code,
      provider: row.provider,
      providerCallId: row.providerCallId,
      direction: row.direction,
      staffId: row.staffId,
      subjectType: row.subjectType,
      subjectId: row.subjectId,
      purpose: row.purpose,
      relatedType: row.relatedType,
      relatedId: row.relatedId,
      providerStatus: row.providerStatus,
      answered: row.answered,
      startedAt: row.startedAt,
      answeredAt: row.answeredAt,
      endedAt: row.endedAt,
      durationSec: row.durationSec,
      recordingStoragePath: row.recordingStoragePath,
      announcementPlayed: row.announcementPlayed,
      agentOutcome: row.agentOutcome,
      agentOutcomeReason: row.agentOutcomeReason,
      agentOutcomeAt: row.agentOutcomeAt,
    };
  }

  private async canRead(actor: CallActor, row: CallRecord): Promise<boolean> {
    if (actor.role === 'ceo') {
      return true;
    }
    if (actor.role === 'manager') {
      return this.managerOwnsCall(actor, row);
    }
    if (!row.staffId) {
      return false;
    }
    if (row.staffId === actor.id) {
      return actor.role === 'call_agent' || actor.role === 'field_agent' || actor.role === 'team_lead';
    }
    return actor.role === 'team_lead' && this.team.includes(actor.id, row.staffId);
  }

  private async canListen(actor: CallActor, row: CallRecord): Promise<boolean> {
    if (actor.role === 'ceo') {
      return true;
    }
    if (actor.role === 'manager') {
      return this.managerOwnsCall(actor, row);
    }
    // Quality Auditor (9 Dec 2026): the calls of the agents and Team Leads under his own Manager, only to audit them.
    if (actor.role === 'quality_auditor') {
      return Boolean(row.staffId) && (await qualityAuditorScopeIds(this.prisma, actor.id)).includes(row.staffId as string);
    }
    // Owner decision, 16 Dec 2026 (replaces 9 Dec "only after an audit"): every agent can play his own calls at any time,
    // to listen and learn what went right and wrong. Never anybody else's.
    if (actor.role === 'call_agent' || actor.role === 'field_agent') {
      return Boolean(row.staffId) && row.staffId === actor.id;
    }
    if (actor.role !== 'team_lead' || !row.staffId) {
      return false;
    }
    // A Team Lead listens to their team's calls (OwnTeam), and since 16 Dec 2026 to their own calls too.
    if (row.staffId === actor.id) return true;
    return this.team.includes(actor.id, row.staffId);
  }

  /** A Manager opens and listens to calls by his reporting tree, and calls nobody made (AGENTS.md §7, rev 182). */
  private async managerOwnsCall(actor: CallActor, row: CallRecord): Promise<boolean> {
    if (!row.staffId) return true;
    return (await managerTreeIds(this.prisma, actor.id)).includes(row.staffId);
  }

  private async loadSubject(subjectType: string, subjectId: string) {
    if (subjectType === 'job_seeker') {
      let row = await this.prisma.jobSeeker.findUnique({
        where: { id: subjectId },
        select: {
          id: true,
          phone: true,
          preferredCallWindowStart: true,
          preferredCallWindowEnd: true,
        },
      });
      if (!row) {
        row = await this.prisma.jobSeeker.findUnique({
          where: { code: subjectId },
          select: {
            id: true,
            phone: true,
            preferredCallWindowStart: true,
            preferredCallWindowEnd: true,
          },
        });
      }
      if (!row) {
        return null;
      }
      return {
        id: row.id,
        phone: row.phone,
        windowStart: row.preferredCallWindowStart,
        windowEnd: row.preferredCallWindowEnd,
        accountAgentId: null,
      };
    }
    if (subjectType === 'business') {
      let row = await this.prisma.business.findUnique({
        where: { id: subjectId },
        select: { id: true, phone: true, accountAgentId: true },
      });
      if (!row) {
        row = await this.prisma.business.findUnique({
          where: { code: subjectId },
          select: { id: true, phone: true, accountAgentId: true },
        });
      }
      if (!row) {
        return null;
      }
      return { id: row.id, phone: row.phone, accountAgentId: row.accountAgentId, windowStart: null, windowEnd: null };
    }
    let row = await this.prisma.referral.findUnique({
      where: { id: subjectId },
      select: { id: true, phone: true },
    });
    if (!row) {
      row = await this.prisma.referral.findUnique({
        where: { code: subjectId },
        select: { id: true, phone: true },
      });
    }
    if (!row) {
      return null;
    }
    return { id: row.id, phone: row.phone, accountAgentId: null, windowStart: null, windowEnd: null };
  }

  private async assertCanCall(
    actor: CallActor,
    subjectType: 'job_seeker' | 'business' | 'referral',
    subject: { id: string; accountAgentId: string | null },
  ) {
    const rule = RBAC_MATRIX[actor.role as Role]?.[subjectType]?.read;
    if (!rule?.allowed) {
      throw new ForbiddenException('You cannot call this record');
    }
    if (actor.role === 'field_agent' && subjectType === 'business') {
      if (subject.accountAgentId !== actor.id && !(await this.fieldAgentWorksOn(actor.id, subject.id))) {
        throw new ForbiddenException('Field agents may only call their account businesses');
      }
    }
  }

  /**
   * 21 Nov (Laboura Field): besides his account businesses a field agent may call the owner of
   * a business he has an open visit to (a verification visit's "Call owner"), a follow-up task
   * on, or open work of handed over to him on a teammate's leave.
   */
  private async fieldAgentWorksOn(staffId: string, businessId: string): Promise<boolean> {
    const [visit, task, cover] = await Promise.all([
      this.prisma.visitAssignment.findFirst({ where: { businessId, assignedStaffId: staffId, status: 'assigned' }, select: { id: true } }),
      this.prisma.followUpTask.findFirst({ where: { subjectType: 'business', subjectId: businessId, assignedStaffId: staffId, status: 'pending' }, select: { id: true } }),
      coversPieceAt(this.prisma, staffId, businessId, ['revisit', 'joining', 'interview', 'visit_assignment'], this.clock.now()),
    ]);
    return Boolean(visit || task || cover);
  }

  private async visibleStaffIds(actor: CallActor): Promise<string[] | null> {
    if (actor.role === 'ceo' || actor.role === 'manager') {
      return null;
    }
    if (actor.role === 'call_agent' || actor.role === 'field_agent') {
      return [actor.id];
    }
    if (actor.role === 'team_lead') {
      return this.team.memberIds(actor.id);
    }
    return [];
  }

  /**
   * 7 Dec: the browser phone's sign-in for the staff member asking (never for anyone else). Office staff (call agent, Team
   * Lead, Manager, CEO) take calls in the browser; field agents call from their mobile and get nothing here.
   * `{ enabled: false }` when the calling system is not TeleCMI's chub platform (the mock keeps working as before).
   */
  async browserPhoneLogin(actor: { id: string; role: string }): Promise<{ enabled: false } | ({ enabled: true } & TeleCmiBrowserLogin)> {
    if (actor.role === 'field_agent') return { enabled: false };
    if (this.telephony.getCapacity().vendor !== TELECMI_VENDOR || (process.env.TELECMI_PLATFORM ?? '').toLowerCase() !== 'chub') {
      return { enabled: false };
    }
    const caller = await this.prisma.staff.findUnique({ where: { id: actor.id }, select: { callRoutingPhone: true } });
    if (!caller?.callRoutingPhone) {
      throw new BadRequestException('Your calling phone is not set yet: ask your Team Lead, a Manager or the CEO to set it on Team & Access.');
    }
    const agentId = teleCmiAgentMap().get(tenDigits(decryptCallRoutingPhone(caller.callRoutingPhone)));
    if (!agentId) throw new BadRequestException('No TeleCMI user is set for your calling phone yet: tell your Team Lead.');
    const login = await fetchTeleCmiBrowserLogin(agentId);
    if (!login) throw new ServiceUnavailableException('The browser phone could not be started: the calling system did not answer. Tell your Team Lead.');
    return { enabled: true, ...login };
  }

  /**
   * The agent's TeleCMI status from his own console (17 Dec 2026): `online` makes calls to the company number ring his
   * browser phone, `break` and `offline` stop them. `online` is refused (sent as `break`) while his saved attendance status
   * is not Active (30 Dec 2026, TeleCmiStatusKeeper). Only his own TeleCMI user; a field agent or a setup without the
   * browser phone has nothing to change.
   */
  async browserPhoneStatus(actor: { id: string; role: string }, status: unknown): Promise<{ ok: boolean }> {
    if (status !== 'online' && status !== 'offline' && status !== 'break') throw new BadRequestException('status must be online, break or offline');
    if (actor.role === 'field_agent') return { ok: false };
    if (this.telephony.getCapacity().vendor !== TELECMI_VENDOR || (process.env.TELECMI_PLATFORM ?? '').toLowerCase() !== 'chub') return { ok: false };
    const caller = await this.prisma.staff.findUnique({ where: { id: actor.id }, select: { callRoutingPhone: true, workQueue: true } });
    if (!caller?.callRoutingPhone) return { ok: false };
    const agentId = teleCmiAgentMap().get(tenDigits(decryptCallRoutingPhone(caller.callRoutingPhone)));
    if (!agentId) return { ok: false };
    // Work queues (21 Dec 2026): a person whose queue takes no calls is held as `break`, whatever his screen asks
    // (only with WORK_QUEUE_TELECMI_ENFORCE=true; see work-queue.ts).
    const wanted = statusForQueue(status, actor.role, caller.workQueue);
    return { ok: this.statusKeeper ? await this.statusKeeper.say(actor.id, agentId, wanted) : await setTeleCmiUserStatus(agentId, wanted) };
  }

  /** The signed-in person's own TeleCMI user, for a hand-over on his own call. */
  private async ownTeleCmiUser(actor: { id: string; role: string }): Promise<string> {
    if (actor.role === 'field_agent' || this.telephony.getCapacity().vendor !== TELECMI_VENDOR || (process.env.TELECMI_PLATFORM ?? '').toLowerCase() !== 'chub') {
      throw new BadRequestException('Transfer works only with the browser phone');
    }
    const caller = await this.prisma.staff.findUnique({ where: { id: actor.id }, select: { callRoutingPhone: true } });
    const agentId = caller?.callRoutingPhone ? teleCmiAgentMap().get(tenDigits(decryptCallRoutingPhone(caller.callRoutingPhone))) : undefined;
    if (!agentId) throw new BadRequestException('No TeleCMI user is set for your calling phone yet: tell your Team Lead.');
    return agentId;
  }

  /** 28 Dec 2026: call a second person from the live call (telecmi-transfer.ts). A refusal comes back with TeleCMI's reason. */
  async transferCall(actor: { id: string; role: string }, body: { callId?: unknown; to?: unknown }): Promise<TransferAnswer> {
    if (!isTransferCallId(body?.callId)) throw new BadRequestException('There is no live call to transfer');
    if (!isTransferTarget(body?.to)) throw new BadRequestException('Type a 10-digit mobile number');
    const agentId = await this.ownTeleCmiUser(actor);
    if (body.to.startsWith('91') && body.to.length === 12) {
      // The same two rules as every other call we place: the test setup's safety list, and "do not call".
      if (heldBySafetyList(body.to)) return { ok: false, code: null, reason: 'this number is not on the test safety list' };
      if (await this.doNotCallOnNumber(body.to)) {
        throw codedError(HttpStatus.FORBIDDEN, 'DO_NOT_CALL', 'This number asked not to be called (do not call). A Team Lead can lift it.');
      }
    }
    const answer = await startTeleCmiTransfer(agentId, body.callId, body.to);
    await this.auditService.log({ actorId: actor.id, action: 'call.transfer_started', entityType: 'Staff', entityCode: actor.id, after: { toLast4: body.to.slice(-4), ok: answer.ok, code: answer.code } });
    return answer;
  }

  /** Any job seeker, business or partner on this number (phone, WhatsApp or saved extra number) with a live "do not call". */
  private async doNotCallOnNumber(to: string): Promise<boolean> {
    const values = mobileLookupValues(to);
    const select = { id: true } as const;
    const [seekers, businesses, partners, extra] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { OR: [{ phone: { in: values } }, { whatsappPhone: { in: values } }] }, select }),
      this.prisma.business.findMany({ where: { OR: [{ phone: { in: values } }, { contactWhatsAppPhone: { in: values } }] }, select }),
      this.prisma.referral.findMany({ where: { OR: [{ phone: { in: values } }, { whatsappPhone: { in: values } }] }, select }),
      extraNumberOwners(this.prisma, to),
    ]);
    const subjects = [
      ...seekers.map((r) => ({ subjectType: 'job_seeker' as const, subjectId: r.id })),
      ...businesses.map((r) => ({ subjectType: 'business' as const, subjectId: r.id })),
      ...partners.map((r) => ({ subjectType: 'referral' as const, subjectId: r.id })),
      ...extra.map((o) => ({ subjectType: o.subjectType, subjectId: o.subjectId })),
    ];
    for (const s of subjects) if (await callsBlocked(this.prisma, s)) return true;
    return false;
  }

  /** Join all three, or drop the second person and go back to the first. */
  async transferControl(actor: { id: string; role: string }, body: { callId?: unknown; action?: unknown }): Promise<TransferAnswer> {
    if (!isTransferCallId(body?.callId)) throw new BadRequestException('There is no live call to transfer');
    if (body.action !== 'merge' && body.action !== 'cancel') throw new BadRequestException('action must be merge or cancel');
    return controlTeleCmiTransfer(await this.ownTeleCmiUser(actor), body.callId, body.action);
  }

}

/** Field names plus the values that cannot identify anyone (a status word or a number of seconds). */
export function teleCmiReportShape(payload: Record<string, unknown>): string {
  return Object.entries(payload)
    .filter(([k]) => /^[A-Za-z0-9_]{1,40}$/.test(k))
    .slice(0, 40)
    .map(([k, v]) => {
      const harmless =
        /(sec|dur|time|wait|bill|ring|talk)/i.test(k) && typeof v === 'number' && Number.isFinite(v)
          ? String(v)
          : /^(type|direction|status|reason|cause|hangup\w*|leg|result|record|answered|missed\w*|call_?type)$/i.test(k) && typeof v === 'string' && /^[A-Za-z_ ]{1,30}$/.test(v)
            ? v
            : null;
      return harmless === null ? k : `${k}=${harmless}`;
    })
    .join(',');
}
