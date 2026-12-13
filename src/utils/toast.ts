/**
 * Lightweight feedback system (Phase 2 polish): replaces blocking native dialogs
 * with stacked toasts and window.confirm() with an async dialog.
 * Usage: showToast('msg', 'error' | 'success' | 'info'); await confirmDialog('...?')
 */

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastDetail {
  id: number;
  message: string;
  kind: ToastKind;
}

let toastSeq = 0;

export function showToast(message: string, kind: ToastKind = 'error'): void {
  if (typeof window === 'undefined') return;
  const detail: ToastDetail = { id: ++toastSeq, message, kind };
  window.dispatchEvent(new CustomEvent<ToastDetail>('mae-toast', { detail }));
}

/** Promise-based confirm dialog (rendered by FeedbackHost). Resolves false on cancel/backdrop. */
export function confirmDialog(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') { resolve(false); return; }
    const requestId = ++toastSeq;
    const onResponse = (e: Event) => {
      const d = (e as CustomEvent<{ requestId: number; ok: boolean }>).detail;
      if (d && d.requestId === requestId) {
        window.removeEventListener('mae-confirm-response', onResponse as EventListener);
        resolve(Boolean(d.ok));
      }
    };
    window.addEventListener('mae-confirm-response', onResponse as EventListener);
    window.dispatchEvent(new CustomEvent('mae-confirm-request', { detail: { requestId, message } }));
  });
}
