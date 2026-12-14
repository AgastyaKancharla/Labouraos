import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CHECKLIST_ROLES, HR_PEOPLE_ROLES } from '../hr/joining-checklist';
import { HrClock } from './hr-clock';
import { HrActor, findHrPerson } from './hr-person';
import { MAX_SCAN_BYTES, SCAN_CONTENT_TYPES, STAFF_LETTER_STORAGE, ScanUpload, StaffLetterStorage, scanMatchesType } from './letter.storage';

export const ACCEPTANCE_METHODS = ['signed_paper', 'on_screen'] as const;
const KEY = /^[a-z][a-z0-9_]{2,59}$/;

interface PolicyRow {
  key: string;
  version: number;
  title: string;
  summary: string;
  appliesTo: string[];
  optionalFor: string[];
  status: string;
  approvedAt: Date | null;
}

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

function parseRoles(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.some((r) => typeof r !== 'string' || !(CHECKLIST_ROLES as readonly string[]).includes(r))) {
    throw new BadRequestException(`${label} must be a list of roles from: ${CHECKLIST_ROLES.join(', ')}`);
  }
  return [...new Set(value as string[])];
}

/**
 * Staff policies and their sign-off (HR wave 3, plan PR 12). A policy is data with versions: a version starts as a
 * draft and only the CEO can approve it (after the lawyer). Nothing can be signed against a draft. HR records the
 * acknowledgement on the joining day (signed paper, with the scan kept in the private store, or on screen), once
 * per person, policy and version. There is no blocking gate on the live consoles: `pendingCount` is what a
 * staff-facing sign-in gate would read.
 */
@Injectable()
export class HrPoliciesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: HrClock,
    @Inject(STAFF_LETTER_STORAGE) private readonly files: StaffLetterStorage,
  ) {}

  private view(p: PolicyRow) {
    return { key: p.key, version: p.version, title: p.title, summary: p.summary, appliesTo: p.appliesTo, optionalFor: p.optionalFor, status: p.status, approvedAt: iso(p.approvedAt) };
  }

  /** All policies with every version, newest first, for the HR and CEO screens. */
  async list() {
    const rows = await this.prisma.hrPolicy.findMany({ orderBy: [{ key: 'asc' }, { version: 'desc' }] });
    const approvers = await this.prisma.staff.findMany({ where: { id: { in: rows.flatMap((r) => (r.approvedByStaffId ? [r.approvedByStaffId] : [])) } }, select: { id: true, name: true } });
    const nameOf = new Map(approvers.map((s) => [s.id, s.name]));
    const byKey = new Map<string, typeof rows>();
    for (const r of rows) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);
    return {
      policies: [...byKey.entries()].map(([key, versions]) => {
        const approved = versions.find((v) => v.status === 'approved');
        return {
          key,
          title: versions[0].title,
          latestApprovedVersion: approved?.version ?? null,
          versions: versions.map((v) => ({ ...this.view(v), approvedByName: v.approvedByStaffId ? (nameOf.get(v.approvedByStaffId) ?? null) : null })),
        };
      }),
    };
  }

  /** The highest approved version of every policy. */
  async latestApproved(): Promise<PolicyRow[]> {
    const rows = await this.prisma.hrPolicy.findMany({ where: { status: 'approved' }, orderBy: [{ key: 'asc' }, { version: 'desc' }] });
    const seen = new Set<string>();
    return rows.filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true)));
  }

  /** Titles and versions of the approved policies one role must sign, for the appointment letter and the acknowledgement form. */
  async requiredTextFor(role: string): Promise<string | undefined> {
    const required = (await this.latestApproved()).filter((p) => p.appliesTo.includes(role));
    if (!required.length) return undefined;
    return required.map((p) => `${p.title} (version ${p.version})`).join('; ');
  }

  async createVersion(key: string, body: Record<string, unknown>, actor: HrActor) {
    if (!KEY.test(key)) throw new BadRequestException('Policy key must be lower case letters, digits and underscores');
    const input = body ?? {};
    const unknown = Object.keys(input).filter((k) => !['title', 'summary', 'appliesTo', 'optionalFor'].includes(k));
    if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
    const latest = await this.prisma.hrPolicy.findFirst({ where: { key }, orderBy: { version: 'desc' } });
    const title = typeof input.title === 'string' ? input.title.trim() : latest?.title;
    const summary = typeof input.summary === 'string' ? input.summary.trim() : latest?.summary;
    if (!title || title.length < 3 || title.length > 120) throw new BadRequestException('Title must be 3 to 120 characters');
    if (!summary || summary.length < 10 || summary.length > 4000) throw new BadRequestException('Summary must be 10 to 4000 characters');
    const appliesTo = input.appliesTo === undefined ? (latest?.appliesTo ?? []) : parseRoles(input.appliesTo, 'Applies to');
    const optionalFor = input.optionalFor === undefined ? (latest?.optionalFor ?? []) : parseRoles(input.optionalFor, 'Optional for');
    if (!latest && input.appliesTo === undefined) throw new BadRequestException('Say which roles it applies to');
    const version = (latest?.version ?? 0) + 1;
    try {
      await this.prisma.hrPolicy.create({ data: { key, version, title, summary, appliesTo, optionalFor, status: 'draft', createdByStaffId: actor.id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Someone else just saved a new version. Reload and try again');
      throw error;
    }
    await this.audit.log({ actorId: actor.id, action: 'hr.policy_drafted', entityType: 'HrPolicy', entityCode: key, changedFields: ['title', 'summary', 'appliesTo', 'optionalFor'] });
    return this.list();
  }

  /** CEO only: marks one version approved. It stays approved for good; a later wording is a new version. */
  async approve(key: string, version: unknown, actor: HrActor) {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO can approve a policy');
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new BadRequestException('Send the version number to approve');
    const row = await this.prisma.hrPolicy.findUnique({ where: { key_version: { key, version } } });
    if (!row) throw new NotFoundException('Policy version not found');
    if (row.status !== 'approved') {
      const done = await this.prisma.hrPolicy.updateMany({ where: { key, version, status: 'draft' }, data: { status: 'approved', approvedByStaffId: actor.id, approvedAt: this.clock.now() } });
      if (done.count > 0) await this.audit.log({ actorId: actor.id, action: 'hr.policy_approved', entityType: 'HrPolicy', entityCode: key, changedFields: [`version ${version}`, 'status'] });
    }
    return this.list();
  }

  /** One person's policies: which they must sign (by role), which are signed at the latest approved version. */
  async forPerson(staffId: string) {
    const staff = await findHrPerson(this.prisma, staffId);
    const [approved, drafts, accepted] = await Promise.all([
      this.latestApproved(),
      this.prisma.hrPolicy.findMany({ where: { status: 'draft' }, orderBy: [{ key: 'asc' }, { version: 'desc' }] }),
      this.prisma.staffPolicyAcceptance.findMany({ where: { staffId }, orderBy: { acceptedAt: 'desc' } }),
    ]);
    const approvedKeys = new Set(approved.map((p) => p.key));
    const draftOnly = drafts.filter((d, i, all) => !approvedKeys.has(d.key) && all.findIndex((x) => x.key === d.key) === i);
    const names = await this.prisma.staff.findMany({ where: { id: { in: [...new Set(accepted.map((a) => a.recordedByStaffId))] } }, select: { id: true, name: true } });
    const nameOf = new Map(names.map((s) => [s.id, s.name]));
    const rowFor = (p: PolicyRow, required: boolean) => {
      const mine = accepted.filter((a) => a.policyKey === p.key);
      const current = mine.find((a) => a.policyVersion === p.version);
      const older = mine[0];
      const state = current ? 'signed' : older ? 'older_version' : 'missing';
      return {
        key: p.key,
        title: p.title,
        summary: p.summary,
        version: p.version,
        required,
        state: required ? state : current ? 'signed' : 'optional',
        signedVersion: current?.policyVersion ?? older?.policyVersion ?? null,
        acceptedAt: iso(current?.acceptedAt ?? older?.acceptedAt ?? null),
        method: current?.method ?? older?.method ?? null,
        recordedByName: (current ?? older) ? (nameOf.get((current ?? older)!.recordedByStaffId) ?? null) : null,
        acceptanceId: current?.id ?? older?.id ?? null,
        hasScan: Boolean((current ?? older)?.scanFileKey),
      };
    };
    const policies = [
      ...approved.filter((p) => p.appliesTo.includes(staff.role)).map((p) => rowFor(p, true)),
      ...approved.filter((p) => !p.appliesTo.includes(staff.role) && p.optionalFor.includes(staff.role)).map((p) => rowFor(p, false)),
    ];
    const required = policies.filter((p) => p.required);
    return {
      staffId,
      policies,
      requiredCount: required.length,
      signedCount: required.filter((p) => p.state === 'signed').length,
      notApprovedYet: draftOnly.filter((d) => d.appliesTo.includes(staff.role)).map((d) => ({ key: d.key, title: d.title })),
    };
  }

  /** Integration point for the onboarding checklist: how many required policies each person has signed. */
  async signOffSummary(staffIds: string[]): Promise<Map<string, { required: number; signed: number }>> {
    const [staff, approved, accepted] = await Promise.all([
      this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, role: true } }),
      this.latestApproved(),
      this.prisma.staffPolicyAcceptance.findMany({ where: { staffId: { in: staffIds } }, select: { staffId: true, policyKey: true, policyVersion: true } }),
    ]);
    const signedBy = new Set(accepted.map((a) => `${a.staffId}|${a.policyKey}|${a.policyVersion}`));
    return new Map(
      staff.map((s) => {
        const required = approved.filter((p) => p.appliesTo.includes(s.role));
        return [s.id, { required: required.length, signed: required.filter((p) => signedBy.has(`${s.id}|${p.key}|${p.version}`)).length }] as const;
      }),
    );
  }

  /**
   * Counts for a future staff sign-in gate and for HR-Home: how many people still owe a signature. Every HR-managed
   * role is counted (BUG-HR-04), not only one with a joining-file column: a role no policy applies to simply has
   * `required: 0` from `signOffSummary` and so is never counted as missing one.
   */
  async pendingCount() {
    const staff = await this.prisma.staff.findMany({ where: { role: { in: [...HR_PEOPLE_ROLES] }, status: { not: 'deactivated' } }, select: { id: true, role: true } });
    const summary = await this.signOffSummary(staff.map((s) => s.id));
    const approved = await this.latestApproved();
    let people = 0;
    let missing = 0;
    const byRole: Record<string, number> = {};
    for (const s of staff) {
      const row = summary.get(s.id);
      const gap = row ? row.required - row.signed : 0;
      if (gap > 0) {
        people += 1;
        missing += gap;
        byRole[s.role] = (byRole[s.role] ?? 0) + gap;
      }
    }
    return { people, missing, approvedPolicies: approved.length, byRole };
  }

  private parseKeys(value: unknown): string[] {
    let keys: unknown = value;
    if (typeof keys === 'string') {
      const text = keys.trim();
      if (text.startsWith('[')) {
        try {
          keys = JSON.parse(text) as unknown;
        } catch {
          throw new BadRequestException('Policy keys are not a list');
        }
      } else keys = text.split(',').map((k) => k.trim()).filter(Boolean);
    }
    if (!Array.isArray(keys) || !keys.length || keys.some((k) => typeof k !== 'string' || !KEY.test(k))) throw new BadRequestException('Send the policy keys to record');
    return [...new Set(keys as string[])];
  }

  private async storeScan(staffId: string, file: ScanUpload | undefined): Promise<{ key: string; contentType: string } | null> {
    if (!file) return null;
    if (!file.buffer?.length) throw new BadRequestException('Choose the file to keep');
    const ext = SCAN_CONTENT_TYPES[file.mimetype];
    if (!ext) throw new BadRequestException('The scan must be a photo (JPG, PNG, WEBP, HEIC) or a PDF');
    if ((file.size ?? file.buffer.length) > MAX_SCAN_BYTES) throw new BadRequestException('The file must be 10 MB or smaller');
    if (!scanMatchesType(file.mimetype, file.buffer)) throw new BadRequestException(`The file does not look like a real ${ext.toUpperCase()} file`);
    const key = `staff-policy-scans/${staffId}/${randomUUID()}.${ext}`;
    await this.files.put(key, file.buffer, file.mimetype);
    return { key, contentType: file.mimetype };
  }

  /** HR records that one person acknowledged one or more policies (at their latest approved version). Once per version. */
  async record(staffId: string, body: Record<string, unknown>, file: ScanUpload | undefined, actor: HrActor) {
    const staff = await findHrPerson(this.prisma, staffId);
    const input = body ?? {};
    const unknown = Object.keys(input).filter((k) => !['policyKeys', 'method'].includes(k));
    if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
    const keys = this.parseKeys(input.policyKeys);
    const method = input.method;
    if (typeof method !== 'string' || !(ACCEPTANCE_METHODS as readonly string[]).includes(method)) throw new BadRequestException(`Method must be one of ${ACCEPTANCE_METHODS.join(', ')}`);
    if (file && method !== 'signed_paper') throw new BadRequestException('A scan goes with a signed paper');
    const approved = new Map((await this.latestApproved()).map((p) => [p.key, p]));
    const chosen = keys.map((key) => {
      const policy = approved.get(key);
      if (!policy) throw new ConflictException(`"${key}" has no approved version yet: a draft cannot be signed`);
      if (!policy.appliesTo.includes(staff.role) && !policy.optionalFor.includes(staff.role)) throw new BadRequestException(`"${policy.title}" does not apply to this role`);
      return policy;
    });
    const already = await this.prisma.staffPolicyAcceptance.findMany({
      where: { staffId, OR: chosen.map((p) => ({ policyKey: p.key, policyVersion: p.version })) },
      select: { policyKey: true, policyVersion: true },
    });
    if (already.length) throw new ConflictException(`Already recorded for this version: ${already.map((a) => `${a.policyKey} v${a.policyVersion}`).join(', ')}`);
    const stored = await this.storeScan(staffId, file);
    const acceptedAt = this.clock.now();
    try {
      await this.prisma.$transaction(async (tx) => {
        for (const p of chosen) {
          await tx.staffPolicyAcceptance.create({
            data: { staffId, policyKey: p.key, policyVersion: p.version, acceptedAt, recordedByStaffId: actor.id, method, scanFileKey: stored?.key ?? null, scanContentType: stored?.contentType ?? null },
          });
        }
      });
    } catch (error) {
      if (stored) await this.files.delete(stored.key).catch(() => undefined);
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Already recorded for this version');
      throw error;
    }
    await this.audit.log({ actorId: actor.id, action: 'hr.policy_accepted', entityType: 'StaffPolicyAcceptance', entityCode: staff.code, changedFields: [...chosen.map((p) => `${p.key} v${p.version}`), method] });
    return this.forPerson(staffId);
  }

  /** Adds the signed scan later, to acknowledgements recorded on paper that have none yet. */
  async attachScan(staffId: string, body: Record<string, unknown>, file: ScanUpload | undefined, actor: HrActor) {
    const staff = await findHrPerson(this.prisma, staffId);
    const input = body ?? {};
    const unknown = Object.keys(input).filter((k) => k !== 'policyKeys');
    if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
    if (!file) throw new BadRequestException('Choose the scan to keep');
    const keys = input.policyKeys === undefined || input.policyKeys === '' ? undefined : this.parseKeys(input.policyKeys);
    const rows = await this.prisma.staffPolicyAcceptance.findMany({
      where: { staffId, method: 'signed_paper', scanFileKey: null, policyKey: keys ? { in: keys } : undefined },
      select: { id: true, policyKey: true, policyVersion: true },
    });
    if (!rows.length) throw new ConflictException('No signed-paper acknowledgement is waiting for a scan');
    const stored = await this.storeScan(staffId, file);
    await this.prisma.staffPolicyAcceptance.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { scanFileKey: stored!.key, scanContentType: stored!.contentType } });
    await this.audit.log({ actorId: actor.id, action: 'hr.policy_scan_added', entityType: 'StaffPolicyAcceptance', entityCode: staff.code, changedFields: rows.map((r) => `${r.policyKey} v${r.policyVersion}`) });
    return this.forPerson(staffId);
  }

  /** The kept scan, for HR or the CEO. Every opening is an audit row (who, whose file by code; never the contents). */
  async scanFile(staffId: string, acceptanceId: string, actor: HrActor) {
    const staff = await findHrPerson(this.prisma, staffId);
    const row = await this.prisma.staffPolicyAcceptance.findFirst({ where: { id: acceptanceId, staffId } });
    if (!row?.scanFileKey) throw new NotFoundException('No scan is kept for this acknowledgement');
    const body = await this.files.get(row.scanFileKey);
    if (!body) throw new NotFoundException('The file could not be found');
    await this.audit.log({ actorId: actor.id, action: 'hr.policy_scan_viewed', entityType: 'StaffPolicyAcceptance', entityCode: staff.code, changedFields: [`${row.policyKey} v${row.policyVersion}`] });
    return { body, contentType: row.scanContentType ?? 'application/octet-stream', fileName: `${staff.code}-${row.policyKey}-v${row.policyVersion}` };
  }
}
