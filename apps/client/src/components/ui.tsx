import { useAtom } from "jotai";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { t } from "../i18n/index.ts";
import { actionErrorAtom } from "../state.ts";

const buttonBase =
  "min-h-control rounded-md px-4 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";

const variants = {
  primary: "bg-own text-card hover:bg-own/90",
  secondary: "border border-border bg-card text-text hover:bg-bg",
  shared: "bg-shared text-card hover:bg-shared/90",
} as const;

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants }) {
  return <button type="button" className={`${buttonBase} ${variants[variant]} ${className}`} {...props} />;
}

export function Field({
  label,
  hint,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode }) {
  // The hint stays outside the label, so the field's accessible name is just the label.
  return (
    <div className="flex flex-col gap-1">
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">{label}</span>
        <input
          className="min-h-control rounded-md border border-border bg-card px-3 text-text focus:border-text focus:outline-none"
          {...props}
        />
      </label>
      {hint && <span className="text-xs text-text-muted">{hint}</span>}
    </div>
  );
}

/** The last action's error from the server, in Czech, until dismissed. Shown above every panel tab. */
export function ActionError() {
  const [error, setError] = useAtom(actionErrorAtom);
  if (!error) return null;
  return (
    <p role="alert" className="flex items-center justify-between gap-2 rounded-md bg-danger/10 px-3 py-2 text-danger">
      {t(error)}
      <button type="button" className="min-h-control px-2" onClick={() => setError(null)} aria-label="×">
        ×
      </button>
    </p>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`flex flex-col gap-3 rounded-lg border border-border bg-card p-4 ${className}`}>{children}</section>;
}
