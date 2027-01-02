import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { AppLegalKey, AppLegalText } from '@/api/blue';
import { queryKeys } from '@/api/queryClient';
import type { LegalDocumentView, OtpProof } from '@/api/types';
import { useI18n } from '@/i18n';
import { htmlToText } from '@/lib/html';
import { useStepsApi } from '@/verify/StepsApiProvider';
import type { LegalTick } from '@/verify/types';
import { t } from '../i18n';
import { toLoad, useAct, type Act, type Load } from './core';
import { useFlags } from './useFlags';

export type LegalKey = 'job_seeker_terms' | 'business_agreement' | 'referral_terms' | 'data_notice';
/** The app's own texts, once the server has them switched on (`appTerms`). */
const OWN: Readonly<Partial<Record<LegalKey, AppLegalKey>>> = { job_seeker_terms: 'app_job_seeker_terms', business_agreement: 'app_business_agreement', data_notice: 'app_data_notice' };

export interface LegalText {
  key: LegalKey;
  version: string;
  title: string;
  /** "In short", one plain sentence each, in the person's language when every one of them has its words; else English. */
  summary: string[];
  /** The whole text as the server sent it. */
  html: string;
  /** What is sent back with the yes: the server refuses a text that changed meanwhile. */
  hash: string;
  /** What is asked with it, in the server's own words (English). Show `t(tick.title)`. */
  ticks: LegalTick[];
  /** The sign-up's own permissions of a business. */
  signupTicks: LegalTick[];
  /** The text itself is in English: say so to a person who reads another language. */
  english: boolean;
  /** Not approved by a lawyer yet: say so on the page. */
  draft: boolean;
}

/** The lines in the person's language only when all of them are known: half a summary in two languages helps nobody. */
function inMyWords(lines: string[], language: string): string[] {
  if (language === 'en') return lines;
  const mine = lines.map((text) => t(text));
  return mine.every((text, i) => text !== lines[i]) ? mine : lines;
}

export const legalKey = (key: LegalKey, language: string) => ['verify', 'legal', key, language] as const;

const ownText = (key: LegalKey, d: AppLegalText, language: string): LegalText => ({
  key, version: d.version, title: d.title, summary: inMyWords(d.summary.map(htmlToText), language), html: d.sections.map((part) => `<h3>${part.number}. ${part.title}</h3>${part.html}`).join(''), hash: d.hash, ticks: [], signupTicks: [],
  english: d.language === 'en' && language !== 'en', draft: d.draft,
});

/**
 * One legal text as people agree to it today (L02, L03, H07, J20e). Every number in it is the server's. `page`: the text of the
 * person's link page also when the app has its own one, because a step on the link keeps that one. `data_notice` (L01) exists only
 * as an app text: `available: false` until the server has it.
 */
export function useLegal(key: LegalKey, { wanted = true, page = false }: { wanted?: boolean; page?: boolean } = {}): Load<LegalText> {
  const steps = useStepsApi();
  const api = useCustomerApi();
  const { language } = useI18n();
  const { flags, ready, error } = useFlags();
  const own = flags.appTerms && !page ? OWN[key] : undefined;
  const nothing = key === 'data_notice' && !own;
  const settled = page || ready || error !== null;
  const query = useQuery({
    queryKey: [...legalKey(key, language), own ?? 'page'],
    queryFn: async (): Promise<LegalText> => {
      if (own) return ownText(key, await api.appLegalText(own), language);
      if (key === 'data_notice') throw new Error('only an app text');
      const doc = await steps.legalDocument(key, language);
      const items = doc.summary.length > 0 ? doc.summary.map(htmlToText) : [...doc.summaryHtml.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => htmlToText(m[1] ?? ''));
      return { key, version: doc.version, title: doc.title, summary: inMyWords(items, language), html: doc.bodyHtml, hash: doc.hash, ticks: doc.consents, signupTicks: doc.signupPermissions ?? [], english: (doc.language ?? 'en') === 'en' && language !== 'en', draft: false };
    },
    staleTime: 10 * 60_000,
    enabled: wanted && settled && !nothing,
  });
  return toLoad<LegalText>(query, (text) => text, { ready: wanted && !nothing, on: nothing && settled ? false : true });
}

/**
 * "Terms have changed" (X06): the terms this profile has to agree to again, and the yes. It comes before anything else on that
 * profile. A business signs its agreement on its own page instead (`useAgreement`): then `accept` is refused.
 */
export function useNewTerms(profileId: string, needed: boolean): { document: Load<LegalDocumentView>; accept: Act<[purposes: string[], proof: OtpProof], { version: string }> } {
  const api = useCustomerApi();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['blue', 'new-terms', profileId], queryFn: () => api.legalDocument(profileId, 'en'), enabled: needed && profileId !== '' });
  const accept = useAct((purposes: string[], proof: OtpProof) => api.acceptTerms(profileId, { purposes, language: 'en', otp: proof, ...(query.data?.hash ? { textHash: query.data.hash } : {}) }), {
    after: () => void client.invalidateQueries({ queryKey: queryKeys.home(profileId) }),
  });
  return { document: toLoad(query, (d) => ({ ...d, summary: d.summary.map(htmlToText) }), { ready: needed && profileId !== '' }), accept };
}
