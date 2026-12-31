/*
 * Kannada for the public link pages (owner, 18 Dec 2026): "I want a button where you can just click on it so that the
 * English will change to Kannada … so that they can read, they understand every single thing." Only the link pages
 * (/p/…) offer it, through the "English | Kannada" switch (LinkLanguage.tsx); a key with no Kannada shows English.
 * Everything recorded, signed or sent stays English. Kannada words live only in kn*.ts (i18n.test.tsx checks that).
 */
import type { MessageKey } from './en';
import { knBusiness } from './knBusiness';
import { knAgentScripts } from './knAgentScripts';
import { knConsentShort } from './knConsentShort';
import { knJobSeeker } from './knJobSeeker';
import { knPayLinks } from './knPayLinks';

/** The switch's own label for Kannada, written in Kannada. */
export const KANNADA_NAME = 'ಕನ್ನಡ';

export const kn: Partial<Record<MessageKey, string>> = {
  ...knJobSeeker,
  ...knConsentShort,
  ...knPayLinks,
  ...knBusiness,
  ...knAgentScripts,
};
