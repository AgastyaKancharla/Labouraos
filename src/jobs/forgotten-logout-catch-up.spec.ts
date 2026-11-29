import { ABSENT_CATCH_UP_DAYS, ForgottenLogoutJob } from './forgotten-logout.job';
import type { AttendanceService } from '../modules/attendance/attendance.service';
import type { AttendanceDaysService } from '../modules/attendance/attendance-days.service';
import type { LeaveService } from '../modules/attendance/leave.service';

/**
 * 29 Nov browser test: Fri 27 Nov had no row because the job queue was down
 * that night. The nightly run now re-checks the last week, so a missed night
 * is filled in the next time it runs.
 */
describe('Forgotten-logout job: absent marks catch up a missed night', () => {
  it('marks each of the last days (oldest first) and adds up what it marked', async () => {
    const dates = Array.from({ length: ABSENT_CATCH_UP_DAYS }, (_, i) => new Date(Date.UTC(2026, 10, 22 + i)));
    const markAbsentDays = jest.fn((date: Date) => Promise.resolve({ date: date.toISOString().slice(0, 10), marked: date.getUTCDate() === 27 ? 1 : 0 }));
    const days = { recentDays: jest.fn(() => dates), markAbsentDays } as unknown as AttendanceDaysService;
    const attendance = { closeForgottenDays: jest.fn(() => Promise.resolve({ closed: 0 })) } as unknown as AttendanceService;
    const leave = { accrueAll: jest.fn(() => Promise.resolve({ written: 0 })) } as unknown as LeaveService;

    const result = await new ForgottenLogoutJob(attendance, days, leave).process();

    expect(days.recentDays).toHaveBeenCalledWith(ABSENT_CATCH_UP_DAYS);
    expect(markAbsentDays.mock.calls.map(([d]) => d)).toEqual(dates);
    expect(result.absent).toBe(1);
  });
});
