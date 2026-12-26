"use client";

import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";

export function AuthCard({
  title,
  subtitle,
  footer,
  children,
}: {
  title: string;
  subtitle: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="w-full max-w-[400px]">
      <div className="rounded-2xl border border-border bg-surface p-7 shadow-[0_1px_2px_rgb(0_0_0/0.04),0_8px_24px_-12px_rgb(0_0_0/0.12)] sm:p-8">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1.5 text-sm text-muted">{subtitle}</p>
        <div className="mt-7">{children}</div>
      </div>
      {footer && <p className="mt-6 text-center text-sm text-muted">{footer}</p>}
    </div>
  );
}

type FieldProps = {
  label: string;
  hint?: string;
  error?: string | null;
  trailing?: ReactNode;
} & InputHTMLAttributes<HTMLInputElement>;

const inputClass = (invalid: boolean, extra = "") =>
  [
    "block w-full rounded-lg border bg-background px-3 py-2 text-sm shadow-xs outline-none transition-colors",
    "placeholder:text-muted/70 disabled:opacity-60",
    invalid
      ? "border-danger/70 focus:border-danger focus:ring-3 focus:ring-danger/20"
      : "border-border hover:border-border-strong focus:border-accent focus:ring-3 focus:ring-ring",
    extra,
  ].join(" ");

/** Labelled input with hint, inline error (aria-invalid + aria-describedby) and an optional trailing control. */
export function Field({ label, hint, error, trailing, id, className, ...props }: FieldProps) {
  const auto = useId();
  const inputId = id ?? auto;
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;
  return (
    <div className={className}>
      <label htmlFor={inputId} className="text-sm font-medium">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          {...props}
          className={inputClass(!!error, trailing ? "pr-10" : "")}
        />
        {trailing && <div className="absolute inset-y-0 right-0 flex items-center pr-1.5">{trailing}</div>}
      </div>
      {error ? (
        <p id={`${inputId}-error`} className="mt-1.5 flex items-center gap-1 text-xs text-danger">
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="currentColor" aria-hidden>
            <path d="M8 1.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM7.25 4.75h1.5v4.5h-1.5v-4.5zm0 5.75h1.5V12h-1.5v-1.5z" />
          </svg>
          {error}
        </p>
      ) : hint ? (
        <p id={`${inputId}-hint`} className="mt-1.5 text-xs text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Password input with a show/hide toggle. */
export function PasswordField(props: Omit<FieldProps, "type" | "trailing">) {
  const [visible, setVisible] = useState(false);
  return (
    <Field
      {...props}
      type={visible ? "text" : "password"}
      trailing={
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-foreground"
        >
          {visible ? (
            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
              <path d="M3 3l14 14M8.6 8.6a2 2 0 002.8 2.8M6.2 6.3C4.4 7.4 3 9 2.5 10c1.2 2.4 4 5 7.5 5 1.4 0 2.7-.4 3.8-1.1M9 5.1c.3 0 .7-.1 1-.1 3.5 0 6.3 2.6 7.5 5-.4.8-1 1.7-1.8 2.5" strokeLinecap="round" />
            </svg>
          ) : (
            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
              <path d="M2.5 10C3.7 7.6 6.5 5 10 5s6.3 2.6 7.5 5c-1.2 2.4-4 5-7.5 5s-6.3-2.6-7.5-5z" />
              <circle cx="10" cy="10" r="2.25" />
            </svg>
          )}
        </button>
      }
    />
  );
}

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`animate-spin ${className}`} fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 00-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function SubmitButton({ pending, pendingLabel, children }: { pending: boolean; pendingLabel: string; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2.5 text-sm font-medium text-accent-foreground shadow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-70"
    >
      {pending && <Spinner />}
      {pending ? pendingLabel : children}
    </button>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex gap-2 rounded-lg border border-danger/30 bg-danger/8 px-3 py-2.5 text-sm text-danger">
      <svg viewBox="0 0 16 16" className="mt-0.5 h-4 w-4 shrink-0" fill="currentColor" aria-hidden>
        <path d="M8 1.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM7.25 4.75h1.5v4.5h-1.5v-4.5zm0 5.75h1.5V12h-1.5v-1.5z" />
      </svg>
      <span>{message}</span>
    </div>
  );
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Mirrors ORG_SLUG_REGEX in src/models/Organization.ts (kept local: models are server-only). */
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/;
