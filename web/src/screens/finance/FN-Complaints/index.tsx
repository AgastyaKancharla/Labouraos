import { ComplaintsBoard } from '../../../complaints/ComplaintsBoard';

/** FN-Complaints (10 Dec 2026): the shared complaints board; the server decides what this role sees and may do. */
export default function FNComplaints() {
  return <ComplaintsBoard eyebrow="Finance" subtitle="Money complaints sent to Finance: invoices, partner payouts and fees." />;
}
