import { createContext, useContext } from 'react';

/** The record a registration form just saved (code like "JS-0012" / "BZ-0012"). */
export interface SavedRegistration {
  kind: 'job_seeker' | 'business';
  id: string;
  code: string;
}

/**
 * 21 Dec 2026: the job seeker and business registration screens can sit inside another screen (the WhatsApp chat's
 * side panel). Inside a host they do not navigate away after saving: they tell the host what they saved, and they drop
 * the page's own back button. Outside a host (`useRegistrationHost()` is null) nothing changes.
 */
export interface RegistrationHost {
  embedded: true;
  onSaved: (record: SavedRegistration) => void;
  /** The chat's own number (10 digits): a different one is asked about before saving (owner, 31 Dec 2026). */
  chatMobile?: string;
}

const HostContext = createContext<RegistrationHost | null>(null);

export const RegistrationHostProvider = HostContext.Provider;

export function useRegistrationHost(): RegistrationHost | null {
  return useContext(HostContext);
}
