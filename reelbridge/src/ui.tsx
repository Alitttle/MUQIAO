import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { X, AlertCircle, Check, LoaderCircle } from "lucide-react";
import { detail, states } from "./api";

export type Notify = (text: string) => void;
export type Navigate = (route: string) => void;
export type Run = (
  work: () => Promise<unknown>,
  success?: string,
) => Promise<boolean>;
export function useAction(refresh: () => Promise<void>, notify: Notify) {
  const [pending, set] = useState(false);
  const lock = useRef(false);
  const run: Run = async (work, success) => {
    if (lock.current) return false;
    lock.current = true;
    set(true);
    try {
      await work();
      await refresh();
      if (success) notify(success);
      return true;
    } catch (e) {
      notify(detail(e));
      return false;
    } finally {
      lock.current = false;
      set(false);
    }
  };
  return { run, pending };
}
export function Badge({ value }: { value: string }) {
  const kind = ["approved", "succeeded", "published", "成片已通过"].includes(
    value,
  )
    ? "good"
    : ["failed", "rejected", "changes", "成片待返工"].includes(value)
      ? "bad"
      : ["pending", "待成片审核", "running", "manual"].includes(value)
        ? "warm"
        : "plain";
  return (
    <span className={"badge " + kind}>
      {kind === "good" && <Check size={12} />} {states[value] ?? value}
    </span>
  );
}
export function Modal({
  title,
  onClose,
  closeLabel,
  children,
}: {
  title: string;
  onClose: () => void;
  closeLabel?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current!;
    // React's autoFocus runs while a native dialog is still hidden.
    const initial = d.querySelector<HTMLElement>("[data-initial-focus]");
    if (initial) initial.autofocus = true;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-labelledby="dialog-title"
    >
      <div className="modal-head">
        <h2 id="dialog-title">{title}</h2>
        <button
          type="button"
          className={closeLabel ? "modal-finish" : "icon"}
          onClick={onClose}
          aria-label={closeLabel || "关闭"}
        >
          {closeLabel || <X size={19} />}
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
export function Problem({ text }: { text: string }) {
  return text ? (
    <div className="problem" role="alert">
      <AlertCircle size={16} />
      {text}
    </div>
  ) : null;
}
export function Loading() {
  return (
    <p className="loading" role="status">
      <LoaderCircle size={18} /> 正在读取工作区…
    </p>
  );
}
export function Title({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="title-row">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
