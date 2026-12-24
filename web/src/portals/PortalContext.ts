import { createContext, useContext } from 'react';
import type { PortalDef } from './index';
import { screenPath } from './index';

export const PortalContext = createContext<PortalDef | null>(null);

/** The portal the current screen belongs to. */
export function usePortal(): PortalDef {
  const portal = useContext(PortalContext);
  if (!portal) throw new Error('usePortal must be used inside a portal layout');
  return portal;
}

/** The portal the current screen belongs to, or null outside a portal layout. */
export function useOptionalPortal(): PortalDef | null {
  return useContext(PortalContext);
}

/** The front page of the portal in use: "Back to home" on a screen the seniors share with the agents (their portals have no CA03-Home). */
export function usePortalHome(): string {
  return usePortal().root;
}

/** Link to another screen of the same portal by design id: `const to = useScreenPath(); to('C-Refunds')`. */
export function useScreenPath() {
  const portal = usePortal();
  return (screenId: string, params?: Record<string, string>) => screenPath(portal, screenId, params);
}
