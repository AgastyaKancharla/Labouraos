import { ComplaintsBoard } from '../../../complaints/ComplaintsBoard';

/** CA-Complaints (10 Dec 2026): the shared complaints board; the server decides what this role sees and may do. */
export default function CAComplaints() {
  return <ComplaintsBoard eyebrow="Call agent" subtitle="The complaints you logged and where they are now. Your Team Lead works them." />;
}
