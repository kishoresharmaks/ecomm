import { AlertTriangle, X } from "lucide-react";
import { useEffect, useRef } from "react";

export interface ConfirmState {
  title: string;
  description: string;
  actionLabel?: string;
  target?: string;
  confirmLabel: string;
  tone?: "danger" | "warning" | "primary";
  onConfirm: () => Promise<void> | void;
}

export function ConfirmModal({
  state,
  busy,
  onClose,
  onExecute,
}: {
  state: ConfirmState | null;
  busy: boolean;
  onClose: () => void;
  onExecute: () => void;
}) {
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!state) return;
    cancelBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [state, busy, onClose]);

  if (!state) return null;

  const toneBtn =
    state.tone === "danger"
      ? "bg-rose-600 hover:bg-rose-500 text-white"
      : state.tone === "warning"
        ? "bg-amber-600 hover:bg-amber-500 text-white"
        : "bg-sky-600 hover:bg-sky-500 text-white";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      aria-describedby="confirm-modal-desc"
      onClick={() => !busy && onClose()}
    >
      <div
        className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-[#111114]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <h3
              id="confirm-modal-title"
              className="text-sm font-semibold text-zinc-900 dark:text-zinc-100"
            >
              {state.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-40 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            aria-label="Close confirmation dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {(state.actionLabel || state.target) && (
          <div className="mt-3 space-y-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-[11px] dark:border-zinc-800 dark:bg-zinc-900/70">
            {state.actionLabel && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">Action</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {state.actionLabel}
                </span>
              </div>
            )}
            {state.target && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">Target</span>
                <span className="truncate font-semibold text-sky-600 dark:text-sky-400">
                  {state.target}
                </span>
              </div>
            )}
          </div>
        )}

        <p
          id="confirm-modal-desc"
          className="mt-3 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400"
        >
          {state.description}
        </p>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onExecute}
            disabled={busy}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 ${toneBtn}`}
          >
            {busy ? "Executing..." : state.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
