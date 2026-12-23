import { clock12 } from '../../common/time/clock12';
/** "15 Nov 2026, 2:05 PM IST" — timestamps are stored in UTC and shown in IST (UTC+05:30). */
export function formatIstDateTime(at: Date): string {
  const ist = new Date(at.getTime() + 330 * 60 * 1000);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${ist.getUTCDate()} ${months[ist.getUTCMonth()]} ${ist.getUTCFullYear()}, ${clock12(ist.getUTCHours(), ist.getUTCMinutes())} IST`;
}
