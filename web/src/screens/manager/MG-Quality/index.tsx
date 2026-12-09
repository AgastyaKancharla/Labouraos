import { CallQualityConsole } from '../../team-lead/T-Quality';

/**
 * MG-Quality (9 Dec 2026): the Manager's call audits. The Team Lead's console over his whole reporting tree
 * (`/manager/quality`): every agent and Team Lead under him, any call in it for a spot check. His own calls are
 * refused by the server; only the CEO audits a Manager's calls. An audit someone else made is read-only.
 */
export default function ManagerQuality() {
  return <CallQualityConsole base="/manager" homeScreen="MG-Home" homeLabel="Command center" title="Call quality" subtitle="Spot-check any call in your teams. Pick a person, pick a call, listen and audit it." flagGoesTo="the CEO" />;
}
