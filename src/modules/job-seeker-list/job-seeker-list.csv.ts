import { stripMoney } from '../../common/rbac/money-visibility';
import { formatDateTime12IST } from '../../common/time/clock12';
import { CsvValue, rupees, toCsv } from '../finance/finance-csv';
import { attentionOf, nowLine, Person, stepOf, STATUS_LABEL } from './job-seeker-list.rules';

/**
 * The download (CSV with a BOM so Excel opens it). Money paid and refunded is in the CEO's file only; the salary a
 * person wants is job salary, which a Manager may see (money-visibility.ts).
 */
export const BOM = '\uFEFF';

const when = (d: Date | null | undefined) => (d ? formatDateTime12IST(d) : '');
const yes = (b: boolean) => (b ? 'Yes' : 'No');
/** One line per person: a typed line break never splits a row in two. */
const oneLine = (v: CsvValue) => (typeof v === 'string' ? v.replace(/[\r\n]+/g, ' ') : v);

type Column = [header: string, cell: (p: Person) => CsvValue, ceoOnly?: true];

export function csvOf(people: readonly Person[], role: string, chatLines: ReadonlyMap<string, string>): string {
  const money = role === 'ceo';
  const columns: Column[] = [
    ['Code', (p) => p.code],
    ['Name', (p) => p.name],
    ['Phone', (p) => p.phone],
    ['WhatsApp number', (p) => p.whatsappPhone],
    ['Status', (p) => STATUS_LABEL[p.status] ?? p.status],
    ['Where they are', (p) => nowLine(p, stepOf(p), money)],
    ['Needs', (p) => attentionOf(p, stepOf(p)).replace('_', ' ')],
    ['Registered', (p) => when(p.createdAt)],
    ['Registered by', (p) => p.registeredBy],
    ['Active since', (p) => when(p.activeSince)],
    ['Handled by', (p) => p.handledBy?.name ?? 'Nobody yet'],
    ['Trades', (p) => p.trades.join('; ')],
    ['Salary wanted from (Rs)', (p) => rupees(p.salaryMinPaise)],
    ['Salary wanted to (Rs)', (p) => rupees(p.salaryMaxPaise)],
    ['Salary period', (p) => p.salaryPeriod],
    ['Area', (p) => p.area],
    ['Preferred work areas', (p) => p.preferredAreas.join('; ')],
    ['PIN code', (p) => p.pincode],
    ['Will travel (km)', (p) => p.travelKm],
    ['Languages', (p) => p.languages.join('; ')],
    ['Gender', (p) => p.gender],
    ['Age', (p) => p.age],
    ['Heard from', (p) => p.heardFrom],
    ['Has the app', (p) => yes(p.hasApp)],
    ['Do not call', (p) => yes(p.doNotCall)],
    ['Has CV', (p) => yes(p.hasCv)],
    ['Consent link sent', (p) => when(p.consentLink?.sentAt)],
    ['Consent link opened', (p) => when(p.consentLink?.openedAt)],
    ['Consent finished', (p) => when(p.consentDoneAt)],
    ['Payment link sent', (p) => when(p.paymentLink?.sentAt)],
    ['Payment link opened', (p) => when(p.paymentLink?.openedAt)],
    ['Paid on', (p) => when(p.paid?.at)],
    ['Paid', (p) => (p.paid ? (p.paid.kind === 'first_part' ? 'First part' : 'Full') : 'No')],
    ['Amount paid (Rs)', (p) => rupees(p.paid?.amountPaise), true],
    ['Balance paid (Rs)', (p) => rupees(p.paid?.balancePaise), true],
    ['Refunded (Rs)', (p) => rupees(p.refunds.filter((r) => r.paidOut).reduce((s, r) => s + r.amountPaise, 0)), true],
    ['Refunds asked', (p) => p.refunds.length],
    ['Calls made', (p) => p.outCalls],
    ['Last call by us', (p) => when(p.lastOutCall?.at)],
    ['Last call answered', (p) => (p.lastOutCall ? yes(p.lastOutCall.answered) : '')],
    ['Last call by them', (p) => when(p.lastInCall?.at)],
    ['We last wrote', (p) => when(p.lastWeWrote)],
    ['They last wrote', (p) => when(p.lastWroteUs)],
    ['Waiting for our reply since', (p) => when(p.waitingSince)],
    ['Last chat line', (p) => chatLines.get(p.id) ?? ''],
    ['Hits', (p) => p.hits],
    ['Interviews', (p) => p.interviews.length],
    ['Latest interview', (p) => (p.interviews[0] ? `${when(p.interviews[0].at)} · ${p.interviews[0].business} · ${p.interviews[0].status}` : '')],
    ['Joining date', (p) => when(p.placement?.joiningDate)],
    ['Joined on', (p) => when(p.placement?.joinedAt)],
    ['Days left of 30', (p) => p.daysLeft],
  ];
  const shown = columns.filter((c) => money || !c[2]);
  const rows = people.map((p) =>
    shown.map(([, cell]) => {
      const value = oneLine(cell(p));
      // A Manager never reads a rupee amount written inside a chat line or a name.
      return role === 'manager' && typeof value === 'string' ? stripMoney(value) : value;
    }),
  );
  return BOM + toCsv(shown.map((c) => c[0]), rows, role);
}
