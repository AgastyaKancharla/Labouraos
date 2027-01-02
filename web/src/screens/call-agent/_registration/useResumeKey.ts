import { useLocation } from 'react-router-dom';

/** Resume on the form that is already open: the new key mounts it afresh with that draft. */
export function useResumeKey(): string {
  return (useLocation().state as { resume?: string } | null)?.resume ?? '';
}
