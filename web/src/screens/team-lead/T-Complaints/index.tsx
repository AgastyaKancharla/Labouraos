import { ComplaintsBoard } from '../../../complaints/ComplaintsBoard';

/** T-Complaints (10 Dec 2026): the shared complaints board; the server decides what this role sees and may do. */
export default function TComplaints() {
  return <ComplaintsBoard eyebrow="Team Lead" subtitle="Complaints sent to you and your team. Acknowledge within 24 hours, resolve within 7 days." />;
}
