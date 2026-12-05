import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '../i18n/I18nProvider';

/**
 * The navy message box at the bottom right from the designs
 * ("Approved. The person and their Team Lead got an SMS…").
 * `const toast = useToast(); toast.show('Saved')` — or toast.error(...) for
 * failures, which is announced assertively and stays longer (20 s, or until closed) — C2-14:
 * an error no longer stays pinned on every later page.
 */
type ToastKind = 'info' | 'success' | 'error';
interface ToastItem {
  id: number;
  kind: ToastKind;
  message: ReactNode;
}
interface ToastApi {
  show: (message: ReactNode) => void;
  success: (message: ReactNode) => void;
  error: (message: ReactNode) => void;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);
const AUTO_DISMISS_MS = 6000;
/** C2-14 (CEO check 5 Dec 2026): an error stays long enough to read, then goes. */
export const ERROR_DISMISS_MS = 20000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const t = useT();

  // Cancel pending auto-dismiss timers when the provider unmounts, so none fires on an unmounted tree.
  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach(clearTimeout);
      pending.clear();
    };
  }, []);

  const dismiss = useCallback((id: number) => setItems((list) => list.filter((i) => i.id !== id)), []);
  const push = useCallback(
    (kind: ToastKind, message: ReactNode) => {
      const id = nextId.current++;
      // The same words again replace the earlier note instead of stacking (wrong-portal notes, Manager test B16, 5 Dec).
      setItems((list) => [...list.filter((i) => typeof message !== 'string' || i.message !== message).slice(-2), { id, kind, message }]);
      const timer = setTimeout(() => {
        timers.current.delete(timer);
        dismiss(id);
      }, kind === 'error' ? ERROR_DISMISS_MS : AUTO_DISMISS_MS);
      timers.current.add(timer);
    },
    [dismiss],
  );
  const api = useMemo<ToastApi>(
    () => ({
      show: (m) => push('info', m),
      success: (m) => push('success', m),
      error: (m) => push('error', m),
      dismiss,
    }),
    [push, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="lb-toasts" role="status" aria-live="polite">
        {items
          .filter((i) => i.kind !== 'error')
          .map((item) => (
            <div key={item.id} className={`lb-toast lb-toast--${item.kind}`}>
              <span>{item.message}</span>
              <button type="button" onClick={() => dismiss(item.id)} aria-label={t('common.close')}>
                ×
              </button>
            </div>
          ))}
      </div>
      <div className="lb-toasts lb-toasts--errors" aria-live="assertive">
        {items
          .filter((i) => i.kind === 'error')
          .map((item) => (
            <div key={item.id} className="lb-toast lb-toast--error">
              <span>{item.message}</span>
              <button type="button" onClick={() => dismiss(item.id)} aria-label={t('common.close')}>
                ×
              </button>
            </div>
          ))}
      </div>
    </ToastContext.Provider>
  );
}

/** The toasts, or null outside a <ToastProvider> (shared components that also render bare in tests). */
export function useOptionalToast(): ToastApi | null {
  return useContext(ToastContext);
}

export function useToast(): ToastApi {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast must be used inside <ToastProvider>');
  return value;
}
