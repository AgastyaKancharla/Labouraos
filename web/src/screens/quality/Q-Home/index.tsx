import { CallQualityConsole } from '../../team-lead/T-Quality';

/**
 * Q-Home (9 Dec 2026): the Quality Auditor's board. The Team Lead's call-quality console on the auditor's own routes
 * (`/quality/board`): every call agent, field agent and Team Lead under his one Manager, calls per person, his audits
 * this week against the target of 3 per person, and any call for a spot check. Phone numbers show the last four digits
 * only; no money anywhere. A critical fail is flagged to his Manager.
 */
export default function QualityHome() {
  return <CallQualityConsole base="/quality" title="Call quality" subtitle="Everyone under your Manager. Pick a person, pick a call, listen and audit it." flagGoesTo="your Manager" />;
}
