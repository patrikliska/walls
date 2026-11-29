import { useAtom } from "jotai";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { t } from "../i18n/index.ts";
import { actionErrorAtom } from "../state.ts";

// Game buttons (M10): a raised face with a darker lip under it that sinks when pressed.
const buttonBase =
  "inline-flex min-h-control items-center justify-center gap-2 rounded-[10px] px-4 font-semibold transition active:translate-y-[2px] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:translate-y-0 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-gold";

const variants = {
  primary:
    "bg-gradient-to-b from-[#d44a2f] to-own text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_3px_0_var(--color-own-dark)] hover:brightness-105",
  secondary: "bg-paper text-text shadow-[inset_0_0_0_1.5px_var(--color-border),0_3px_0_var(--color-border)] hover:bg-white",
  shared:
    "bg-gradient-to-b from-[#3d6290] to-shared text-white shadow-[inset_0_0_0_1.5px_var(--color-gold),0_3px_0_var(--color-shared-dark)] hover:brightness-105",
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
          className="min-h-control rounded-md border-[1.5px] border-border bg-paper px-3 text-text focus:border-wood focus:outline-none"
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
  return (
    <section className={`flex flex-col gap-3 rounded-lg border-[1.5px] border-border bg-paper/70 p-4 ${className}`}>{children}</section>
  );
}
