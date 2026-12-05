import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { decryptPayoutValue, encryptPayoutValue, maskPayoutValue, normalizePayoutValue } from '../payout-account/payout-account-key';

const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export interface SalaryAccountInput {
  method?: unknown;
  upiId?: unknown;
  accountNumber?: unknown;
  ifsc?: unknown;
  holderName?: unknown;
  reason?: unknown;
}

type Account = { method: string; maskedValue: string; ifsc: string | null; holderName: string; setAt: Date; setByStaffId: string };

function masked(a: Account | null | undefined) {
  return a ? { method: a.method as 'upi' | 'bank', masked: a.maskedValue, ifsc: a.ifsc, holderName: a.holderName, setAt: a.setAt.toISOString() } : null;
}

/**
 * M-2 (5 Dec 2026): where each staff member's salary goes — a UPI ID or a bank account + IFSC —
 * so Finance does not pay 20–40 people from a paper list. Stored encrypted like payout accounts
 * (AES-256-GCM under PAYOUT_ACCOUNT_KEY; only the masked value in clear). Finance and the CEO set
 * and read it; the full value is shown only on "Show full details" (audited each time); the person
 * sees their own, masked. Finance never sets their own (the CEO does), so no one can point their
 * own salary somewhere and pay it. Audit rows carry only masked values.
 */
@Injectable()
export class StaffSalaryAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actorId: string) {
    await this.actor(actorId);
    const [staff, accounts] = await Promise.all([
      this.prisma.staff.findMany({
        where: { role: { not: 'ceo' } },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true, role: true, status: true },
        take: 1000,
      }),
      this.prisma.staffSalaryAccount.findMany({ take: 2000 }),
    ]);
    const byStaff = new Map(accounts.map((a) => [a.staffId, a]));
    return {
      rows: staff
        .filter((s) => s.status !== 'deactivated' || byStaff.has(s.id))
        .map((s) => ({ staffId: s.id, code: s.code, name: s.name, role: s.role, active: s.status !== 'deactivated', account: masked(byStaff.get(s.id)) })),
    };
  }

  async set(staffId: string, input: SalaryAccountInput, actorId: string, now = new Date()) {
    const actor = await this.actor(actorId);
    if (actor.role !== 'ceo' && actor.id === staffId) {
      throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'own_salary_account', message: 'Your own salary account is set by the CEO' });
    }
    const person = await this.prisma.staff.findUnique({ where: { id: staffId }, select: { id: true, code: true, role: true } });
    if (!person) throw new NotFoundException('Staff member not found');
    const holderName = typeof input.holderName === 'string' ? input.holderName.trim().slice(0, 100) : '';
    if (holderName.length < 2) throw new BadRequestException('Type the account holder’s name as the bank or UPI app shows it');
    let method: 'upi' | 'bank';
    let maskedValue: string;
    let upiIdEncrypted: string | null = null;
    let bankAccountEncrypted: string | null = null;
    let ifsc: string | null = null;
    if (input.method === 'upi') {
      const upi = typeof input.upiId === 'string' ? input.upiId.trim() : '';
      if (!/^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$/.test(upi)) throw new BadRequestException('Type a valid UPI ID (for example name@okaxis)');
      method = 'upi';
      maskedValue = maskPayoutValue('upi', normalizePayoutValue('upi', upi));
      upiIdEncrypted = encryptPayoutValue(upi);
    } else if (input.method === 'bank') {
      const digits = typeof input.accountNumber === 'string' ? input.accountNumber.replace(/\s+/g, '') : '';
      if (!/^\d{6,20}$/.test(digits)) throw new BadRequestException('A bank account number is 6 to 20 digits');
      const code = typeof input.ifsc === 'string' ? input.ifsc.trim().toUpperCase() : '';
      if (!IFSC.test(code)) throw new BadRequestException('An IFSC is 11 characters: 4 letters, 0, then 6 letters or numbers (for example HDFC0001234)');
      method = 'bank';
      maskedValue = maskPayoutValue('bank', digits);
      bankAccountEncrypted = encryptPayoutValue(digits);
      ifsc = code;
    } else {
      throw new BadRequestException("Choose how the salary is paid: 'upi' or 'bank'");
    }
    const before = await this.prisma.staffSalaryAccount.findUnique({ where: { staffId } });
    const saved = await this.prisma.staffSalaryAccount.upsert({
      where: { staffId },
      create: { staffId, method, maskedValue, upiIdEncrypted, bankAccountEncrypted, ifsc, holderName, setByStaffId: actor.id, setAt: now },
      update: { method, maskedValue, upiIdEncrypted, bankAccountEncrypted, ifsc, holderName, setByStaffId: actor.id, setAt: now },
    });
    await this.audit.log({
      actorId: actor.id,
      action: before ? 'staff_salary_account.changed' : 'staff_salary_account.set',
      entityType: 'StaffSalaryAccount',
      entityCode: person.code,
      // Masked values only: never the full UPI ID or account number.
      before: before ? { method: before.method, masked: before.maskedValue, ifsc: before.ifsc } : null,
      after: { method, masked: maskedValue, ifsc },
      changedFields: ['method', 'maskedValue', 'ifsc', 'holderName'],
      reason: typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim().slice(0, 300) : null,
    });
    return { staffId, account: masked(saved) };
  }

  /** The full UPI ID or account number, for paying the salary (Finance and the CEO; every look is audited). */
  async reveal(staffId: string, actorId: string) {
    const actor = await this.actor(actorId);
    const account = await this.prisma.staffSalaryAccount.findUnique({ where: { staffId } });
    if (!account) throw new NotFoundException('No salary account is saved for this person yet');
    const person = await this.prisma.staff.findUnique({ where: { id: staffId }, select: { code: true } });
    const value = account.method === 'upi' ? (account.upiIdEncrypted ? decryptPayoutValue(account.upiIdEncrypted) : null) : account.bankAccountEncrypted ? decryptPayoutValue(account.bankAccountEncrypted) : null;
    if (!value) throw new NotFoundException('The saved salary account could not be read; save it again');
    await this.audit.log({
      actorId: actor.id,
      action: 'staff_salary_account.revealed',
      entityType: 'StaffSalaryAccount',
      entityCode: person?.code ?? staffId,
      after: { method: account.method, masked: account.maskedValue, revealedByRole: actor.role },
      reason: 'Salary account shown to pay the salary',
    });
    return account.method === 'upi'
      ? { method: 'upi' as const, upiId: value, holderName: account.holderName }
      : { method: 'bank' as const, accountNumber: value, ifsc: account.ifsc, holderName: account.holderName };
  }

  /** The signed-in person's own salary account, masked (never the full value). */
  async mine(staffId: string) {
    const account = await this.prisma.staffSalaryAccount.findUnique({ where: { staffId } });
    return { account: masked(account) };
  }

  private async actor(actorId: string) {
    const staff = await this.prisma.staff.findUnique({ where: { id: actorId }, select: { id: true, role: true } });
    if (!staff || !['ceo', 'finance'].includes(staff.role)) throw new ForbiddenException('Only Finance or the CEO sees salary accounts');
    return staff;
  }
}
