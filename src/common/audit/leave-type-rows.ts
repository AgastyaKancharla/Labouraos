/**
 * Audit rows that would tell a Team Lead or a Manager which kind of leave a person took (menstrual leave is
 * seen by name only by her, the CEO and HR). The scoped audit read (Team Lead, Manager) leaves them out; the CEO
 * sees everything. Values in these rows still carry ids and field names only.
 */
export const LEAVE_TYPE_AUDIT_ACTIONS: readonly string[] = [
  'attendance.menstrual_declared',
  'attendance.menstrual_withdrawn',
  'attendance.leave_auto_approved',
  'hr.menstrual_leave_changed',
];

/** The HR route audit row's entityCode for the declaration route. */
export const LEAVE_TYPE_AUDIT_ROUTE_PART = 'menstrual-leave';
