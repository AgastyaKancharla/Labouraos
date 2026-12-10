import { ComplaintsBoard } from '../../../complaints/ComplaintsBoard';

/** C-Complaints (10 Dec 2026): the shared complaints board; the server decides what this role sees and may do. */
export default function CComplaints() {
  return <ComplaintsBoard eyebrow="CEO" subtitle="Every complaint, the month's report, and the ones that reached you late or were reopened twice." showReport />;
}
