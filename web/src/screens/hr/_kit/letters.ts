/** The shapes of the HR letters and policy sign-off routes (HR wave 3). HR never receives an amount: letters that carry pay come with `text: null`. */
export interface LetterPlaceholder {
  key: string;
  label: string;
  kind: 'text' | 'date' | 'int' | 'enum' | 'flag';
  options: string[] | null;
}

export interface TemplateVersion {
  version: number;
  title: string;
  status: 'draft' | 'approved';
  body: string;
  reviewNotes: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
  createdAt: string;
}

export interface LetterTemplate {
  key: string;
  title: string;
  kind: string;
  refPrefix: string;
  needsMoney: boolean;
  /** The version a letter would be made from; null while every version is a draft. */
  issuableVersion: number | null;
  versions: TemplateVersion[];
}

export interface TemplatesResponse {
  templates: LetterTemplate[];
  placeholders: LetterPlaceholder[];
}

export interface IssuedLetter {
  id: string;
  refNo: string;
  templateKey: string;
  templateVersion: number;
  title: string;
  kind: string;
  needsMoney: boolean;
  sha256: string;
  issuedAt: string;
  issuedByName: string | null;
  acknowledgedAt: string | null;
  canDownload: boolean;
  text: string | null;
}

export interface MissingValue {
  key: string;
  label: string;
  hint: string | null;
}

export interface LetterPreview {
  ok: boolean;
  text: string | null;
  missing: MissingValue[];
}

export interface PolicyVersion {
  key: string;
  version: number;
  title: string;
  summary: string;
  appliesTo: string[];
  optionalFor: string[];
  status: 'draft' | 'approved';
  approvedAt: string | null;
  approvedByName: string | null;
}

export interface PolicyRow {
  key: string;
  title: string;
  latestApprovedVersion: number | null;
  versions: PolicyVersion[];
}

export interface PoliciesResponse {
  policies: PolicyRow[];
}

export interface PersonPolicy {
  key: string;
  title: string;
  summary: string;
  version: number;
  required: boolean;
  state: 'signed' | 'older_version' | 'missing' | 'optional';
  signedVersion: number | null;
  acceptedAt: string | null;
  method: string | null;
  recordedByName: string | null;
  acceptanceId: string | null;
  hasScan: boolean;
}

export interface PersonPolicies {
  staffId: string;
  policies: PersonPolicy[];
  requiredCount: number;
  signedCount: number;
  notApprovedYet: { key: string; title: string }[];
}

export interface PendingCount {
  people: number;
  missing: number;
  approvedPolicies: number;
  byRole: Record<string, number>;
}

/** Pay as the money-letter route takes it: integer paise only. */
export interface PayPhase {
  basicPaise: number | null;
  hraPaise: number | null;
  otherPaise: number | null;
}

export const TEMPLATE_STATUS_NAME: Record<string, string> = { draft: 'Draft', approved: 'Approved' };

export const POLICY_STATE_NAME: Record<PersonPolicy['state'], string> = {
  signed: 'Signed',
  older_version: 'Signed an older version',
  missing: 'Missing',
  optional: 'If it applies',
};

/** The typed placeholder names a template body uses (names the records do not fill in). */
export function typedNamesIn(body: string, catalogue: LetterPlaceholder[]): LetterPlaceholder[] {
  const known = new Map(catalogue.map((p) => [p.key, p]));
  const seen = new Set<string>();
  const out: LetterPlaceholder[] = [];
  for (const m of body.matchAll(/\{\{\s*[#^]?\s*([a-z0-9_]+)\s*\}\}/g)) {
    const spec = known.get(m[1]);
    if (spec && !seen.has(spec.key)) {
      seen.add(spec.key);
      out.push(spec);
    }
  }
  return out;
}
