/**
 * One-off reset for the owner's own final manual test pass (owner, 14 Dec 2026): deletes every
 * staff login except the one kept, and every job seeker, business, referral, call, payment,
 * interview, placement, complaint, HR/payroll/attendance/quality record, customer-app account
 * and everything else that points at them — so the CEO can create HR from an empty room, HR can
 * create employees, and the whole onboarding chain can be walked through from scratch.
 *
 * Kept as-is (the app needs these to keep running): PricingPolicy, CompanyStatutory,
 * SettlementSetting, LegalDocumentText (the legal text itself), GroupInsurancePolicy (the
 * company policy, not who is enrolled in it), Trade, Area, Holiday, StatutoryRate,
 * HrLetterTemplate, HrPolicy, HrLetterCounter, HrTrainingCourse, TeleCmiAgent, ExpenseBudget,
 * BankOpeningBalance, JobRun, JobAlertState, and the audit log (never deleted; it holds no
 * personal data, per AGENTS.md).
 *
 * Run from the Render shell of the web service (needs the built app, dist/):
 *
 *   1. Check only — finds the kept staff member by their staff code and shows what would go.
 *      Nothing changes: the whole delete runs inside a transaction that is then rolled back, so
 *      the counts are exact.
 *
 *        npm run reset:to-ceo -- --keep-staff CEO-00001
 *
 *   2. Delete — with --delete. Cannot be undone.
 *
 *        npm run reset:to-ceo -- --keep-staff CEO-00001 --delete
 *
 * Refuses to run unless the kept staff member's role is "ceo" (safety check, in case the wrong
 * code was typed). To keep someone else on purpose, add --keep-any-role.
 */
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaModule } from '../common/prisma/prisma.module';
import { PrismaService } from '../common/prisma/prisma.service';
import { clearTestData } from './clear-test-data';

type Tx = Prisma.TransactionClient;

class RolledBack extends Error {
  constructor(readonly counts: Record<string, number>) {
    super('check only: rolled back');
  }
}

function valueOf(argv: string[], flag: string): string | null {
  const i = argv.indexOf(flag);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null;
}

export interface ResetArgs {
  keepStaffCode: string | null;
  delete: boolean;
  allowAnyRole: boolean;
}

export function parseResetArgs(argv: string[]): ResetArgs {
  return {
    keepStaffCode: valueOf(argv, '--keep-staff'),
    delete: argv.includes('--delete'),
    allowAnyRole: argv.includes('--keep-any-role'),
  };
}

/** Deletes everything except the kept staff member's own Staff row and the core config tables. */
export async function resetToCeoOnly(tx: Tx, keptStaffId: string): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const note = (table: string, result: { count: number }) => {
    counts[table] = (counts[table] ?? 0) + result.count;
  };

  // ---- 1. Every job seeker, business, referral and everything that points at them.
  //         Nothing is kept (empty keepIds): every business goes, not just the "test" ones.
  const activityCounts = await clearTestData(tx, []);
  for (const [table, n] of Object.entries(activityCounts)) {
    counts[table] = (counts[table] ?? 0) + n;
  }

  // ---- 2. Things the pre-launch clean-up above doesn't reach
  note('TestOutboxMessage', await tx.testOutboxMessage.deleteMany({}));
  note('NoWhatsAppPhone', await tx.noWhatsAppPhone.deleteMany({}));
  note('RegistrationDraft', await tx.registrationDraft.deleteMany({}));
  note('CallbackLead', await tx.callbackLead.deleteMany({}));
  note('FieldDialpadCall', await tx.fieldDialpadCall.deleteMany({}));
  note('TradeSuggestion', await tx.tradeSuggestion.deleteMany({}));
  note('ShortageTask', await tx.shortageTask.deleteMany({}));
  note('DataBreach', await tx.dataBreach.deleteMany({}));
  note('OtpSession', await tx.otpSession.deleteMany({}));
  note('PublicOtpSend', await tx.publicOtpSend.deleteMany({}));
  note('ComplaintEvent', await tx.complaintEvent.deleteMany({}));
  note('Complaint', await tx.complaint.deleteMany({}));
  note('HrInterviewRound', await tx.hrInterviewRound.deleteMany({}));
  note('HrCandidate', await tx.hrCandidate.deleteMany({}));

  // ---- 3. Customer-app accounts: job seeker / business / referral sign-ins (phone+OTP or Google)
  note('CustomerOtpAttempt', await tx.customerOtpAttempt.deleteMany({}));
  note('CustomerPendingDetailChange', await tx.customerPendingDetailChange.deleteMany({}));
  note('SignupTrackerEvent', await tx.signupTrackerEvent.deleteMany({}));
  note('SignupTracker', await tx.signupTracker.deleteMany({}));
  // Cascades: CustomerIdentity, CustomerProfile, CustomerSession, CustomerDevice,
  // CustomerInboxMessage, CustomerNotificationSetting, CustomerDeletionRequest, CustomerCallbackRequest.
  note('CustomerAccount', await tx.customerAccount.deleteMany({}));

  // ---- 4. Staff rows that would block deleting a staff member (Restrict relations) — clear first
  note('StaffCoachingNote', await tx.staffCoachingNote.deleteMany({}));
  note('Target', await tx.target.deleteMany({}));
  note('CompanyPlan', await tx.companyPlan.deleteMany({}));
  note('TeamPlan', await tx.teamPlan.deleteMany({}));

  // ---- 5. Every other staff-personal table (HR, payroll, attendance extras, quality, handovers)
  note('StaffSalary', await tx.staffSalary.deleteMany({}));
  note('StaffAllowance', await tx.staffAllowance.deleteMany({}));
  note('StaffSalaryAccount', await tx.staffSalaryAccount.deleteMany({}));
  note('StaffAwayPeriod', await tx.staffAwayPeriod.deleteMany({}));
  note('PayrollLine', await tx.payrollLine.deleteMany({}));
  note('PayrollCorrection', await tx.payrollCorrection.deleteMany({}));
  note('PayrollRun', await tx.payrollRun.deleteMany({}));
  note('MonthClose', await tx.monthClose.deleteMany({}));
  note('MonthReviewMark', await tx.monthReviewMark.deleteMany({}));
  note('StaffRequest', await tx.staffRequest.deleteMany({}));
  note('TeamLeadCheck', await tx.teamLeadCheck.deleteMany({}));
  // Cascades: CallQualityRevision, CallQualityReview, CallQualityAuditMessage, CallQualityThreadRead.
  note('CallQualityScore', await tx.callQualityScore.deleteMany({}));
  note('StaffProfile', await tx.staffProfile.deleteMany({}));
  note('StaffInsuranceMember', await tx.staffInsuranceMember.deleteMany({}));
  note('Expense', await tx.expense.deleteMany({}));
  note('BankDayClose', await tx.bankDayClose.deleteMany({}));
  note('WorkHandover', await tx.workHandover.deleteMany({}));
  note('WorkHandoverPlan', await tx.workHandoverPlan.deleteMany({}));
  note('FollowUpHandover', await tx.followUpHandover.deleteMany({}));
  note('FieldHandover', await tx.fieldHandover.deleteMany({}));
  // Cascades: StaffSettlement.
  note('StaffExit', await tx.staffExit.deleteMany({}));
  note('StaffChecklistItem', await tx.staffChecklistItem.deleteMany({}));
  note('StaffDocument', await tx.staffDocument.deleteMany({}));
  note('StaffLetter', await tx.staffLetter.deleteMany({}));
  note('StaffPolicyAcceptance', await tx.staffPolicyAcceptance.deleteMany({}));
  note('HrTrainingRecord', await tx.hrTrainingRecord.deleteMany({}));
  note('StaffReview', await tx.staffReview.deleteMany({}));
  note('StaffPip', await tx.staffPip.deleteMany({}));
  note('StaffDisciplinaryCase', await tx.staffDisciplinaryCase.deleteMany({}));
  note('StaffGrievance', await tx.staffGrievance.deleteMany({}));
  note('PoshCase', await tx.poshCase.deleteMany({}));
  note('HrOpening', await tx.hrOpening.deleteMany({}));
  note('HrJoinerRequest', await tx.hrJoinerRequest.deleteMany({}));
  note('HrCertification', await tx.hrCertification.deleteMany({}));
  note('DataRequest', await tx.dataRequest.deleteMany({}));

  // ---- 6. Every staff login except the one kept.
  //         Cascades clean up StaffDevice, LoginCodeRequest, StaffSession, StaffPasswordReset,
  //         PasswordResetRequest, Notification, LeaveAccrual, LeaveRequest, AttendanceCorrection,
  //         AttendanceDay (+ AttendanceSegment), FieldCheckIn and WeeklyReport automatically.
  note('Staff', await tx.staff.deleteMany({ where: { id: { not: keptStaffId } } }));

  return counts;
}

@Module({ imports: [PrismaModule] })
class ResetModule {}

async function main(): Promise<void> {
  const { keepStaffCode, delete: reallyDelete, allowAnyRole } = parseResetArgs(process.argv);

  if (!keepStaffCode) {
    process.stdout.write('Say which staff code to keep: --keep-staff CEO-00001\n');
    process.exitCode = 1;
    return;
  }

  const app = await NestFactory.createApplicationContext(ResetModule, { logger: ['error'] });
  const prisma = app.get(PrismaService);
  try {
    const kept = await prisma.staff.findUnique({
      where: { code: keepStaffCode },
      select: { id: true, code: true, name: true, role: true },
    });
    if (!kept) {
      process.stdout.write(`No staff member has the code ${keepStaffCode}. Nothing changed.\n`);
      process.exitCode = 1;
      return;
    }
    if (kept.role !== 'ceo' && !allowAnyRole) {
      process.stdout.write(
        `${kept.code} (${kept.name}) has the role "${kept.role}", not "ceo". Refusing, in case ` +
          `this is the wrong code.\nIf this is really who you want to keep, add --keep-any-role.\n` +
          `Nothing changed.\n`,
      );
      process.exitCode = 1;
      return;
    }
    process.stdout.write(`Keeping: ${kept.code}  ${kept.name}  (role: ${kept.role})\n`);

    let counts: Record<string, number>;
    try {
      counts = await prisma.$transaction(
        async (tx) => {
          const done = await resetToCeoOnly(tx, kept.id);
          if (!reallyDelete) throw new RolledBack(done);
          return done;
        },
        { timeout: 10 * 60_000, maxWait: 30_000 },
      );
    } catch (error: unknown) {
      if (!(error instanceof RolledBack)) throw error;
      counts = error.counts;
    }
    const lines = Object.entries(counts)
      .filter(([, n]) => n > 0)
      .map(([table, n]) => `  ${String(n).padStart(6)}  ${table}`);
    process.stdout.write(
      `\n${reallyDelete ? 'DELETED' : 'Would delete (check only, nothing changed)'}:\n${lines.join('\n') || '  nothing'}\n`,
    );
    if (!reallyDelete) {
      process.stdout.write(`\nTo delete for real (cannot be undone):\n  npm run reset:to-ceo -- --keep-staff ${kept.code} --delete\n`);
    } else {
      process.stdout.write(
        `\nKept staff: ${kept.code}. Everyone else's login is gone. Core settings (pricing, legal ` +
          `text, HR policy, insurance policy) were left untouched.\n`,
      );
    }
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    process.stderr.write(`Failed, nothing changed: ${(error as Error).message}\n`);
    process.exitCode = 1;
  });
}
