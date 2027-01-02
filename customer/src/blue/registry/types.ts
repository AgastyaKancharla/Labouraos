import type { ComponentType } from 'react';
import type { ScreenName } from '../names';

/** Screen name → its file, read only when it is opened: `'J20-Pay499': () => import('../screens/seeker/J20Pay499'),` */
export type Registry = Partial<Record<ScreenName, () => Promise<{ default: ComponentType }>>>;
