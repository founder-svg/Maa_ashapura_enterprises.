import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import type { ToastDetail } from '../utils/toast';

/**
 * Renders showToast() toasts and confirmDialog() prompts.
 * Mount once per app branch (auth / salesman / main).
 */
export const FeedbackHost: React.FC = () => {
  const [toasts, setToasts] = useState<ToastDetail[]>([]);
  const [confirmState, setConfirmState] = useState<{ requestId: number; message: string } | null>(null);

  useEffect(() => {
    const onToast = (e: Event) => {
      const raw = (e as CustomEvent<any>).detail || {};
      // Accept both shapes: {message,kind} (showToast) and legacy {text} (success).
      const message: string = raw.message || raw.text || '';
      if (!message) return;
      const d: ToastDetail = {
        id: raw.id || Date.now() + Math.random(),
        message,
        kind: raw.kind || (raw.text ? 'success' : 'error')
      };
      setToasts(prev => [...prev.slice(-3), d]);
      window.setTimeout(() => {
        setToasts(prev => prev.filter(t => t.id !== d.id));
      }, 4500);
    };
    const onConfirm = (e: Event) => {
      const d = (e as CustomEvent<{ requestId: number; message: string }>).detail;
      if (d) setConfirmState(d);
    };
    window.addEventListener('mae-toast', onToast);
    window.addEventListener('mae-confirm-request', onConfirm);
    return () => {
      window.removeEventListener('mae-toast', onToast);
      window.removeEventListener('mae-confirm-request', onConfirm);
    };
  }, []);

  const answerConfirm = (ok: boolean) => {
    if (!confirmState) return;
    window.dispatchEvent(new CustomEvent('mae-confirm-response', { detail: { requestId: confirmState.requestId, ok } }));
    setConfirmState(null);
  };

  const kindStyles: Record<ToastDetail['kind'], { cls: string; Icon: React.FC<{ className?: string }> }> = {
    success: { cls: 'bg-emerald-50 border-emerald-300 text-emerald-800', Icon: CheckCircle2 },
    error: { cls: 'bg-rose-50 border-rose-300 text-rose-800', Icon: AlertCircle },
    info: { cls: 'bg-blue-50 border-blue-300 text-blue-800', Icon: Info }
  };

  return (
    <>
      {/* Toasts (top-right stack) */}
      <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none">
        {toasts.map(t => {
          const { cls, Icon } = kindStyles[t.kind] || kindStyles.info;
          return (
            <div key={t.id} className={`pointer-events-auto flex items-start gap-2 border rounded-xl px-3.5 py-2.5 shadow-lg text-xs font-semibold ${cls}`}>
              <Icon className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1 whitespace-pre-line">{t.message}</span>
              <button type="button" onClick={() => setToasts(prev => prev.filter(x => x.id !== t.id))} className="shrink-0 opacity-60 hover:opacity-100 cursor-pointer" aria-label="Dismiss">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Confirm dialog */}
      {confirmState && (
        <div
          className="fixed inset-0 z-[110] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => { if (e.target === e.currentTarget) answerConfirm(false); }}
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <p className="text-sm font-semibold text-slate-800 whitespace-pre-line">{confirmState.message}</p>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <button type="button" onClick={() => answerConfirm(false)} className="min-h-9 px-4 py-2 rounded-xl border text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">Cancel</button>
              <button type="button" onClick={() => answerConfirm(true)} className="min-h-9 px-4 py-2 rounded-xl bg-[#061A48] hover:bg-blue-900 text-white text-xs font-bold cursor-pointer">Yes, Continue</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
