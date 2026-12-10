import { ComplaintsBoard } from '../../../complaints/ComplaintsBoard';

/** HR-Complaints (10 Dec 2026): the shared complaints board; the server decides what this role sees and may do. */
export default function HRComplaints() {
  return <ComplaintsBoard eyebrow="HR" subtitle="Staff grievances. Never routed to the person's own Team Lead." />;
}
