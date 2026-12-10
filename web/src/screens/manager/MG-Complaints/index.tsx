import { ComplaintsBoard } from '../../../complaints/ComplaintsBoard';

/** MG-Complaints (10 Dec 2026): the shared complaints board; the server decides what this role sees and may do. */
export default function MGComplaints() {
  return <ComplaintsBoard eyebrow="Manager" subtitle="Complaints in your teams. They reach you when one has been open 48 hours." />;
}
