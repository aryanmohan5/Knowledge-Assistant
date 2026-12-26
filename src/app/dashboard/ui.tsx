"use client";

import { useEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";

export type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "violet";

const TONE_PILL: Record<Tone, string> = {
  neutral: "border-border bg-surface-2 text-muted",
  accent: "border-accent/25 bg-accent/10 text-accent",
  success: "border-success/25 bg-success/10 text-success",
  warning: "border-warning/25 bg-warning/10 text-warning",
  danger: "border-danger/25 bg-danger/10 text-danger",
  violet: "border-accent-2/25 bg-accent-2/10 text-accent-2",
};

export function Badge({ tone = "neutral", className = "", children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_PILL[tone]} ${className}`}>
      {children}
    </span>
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

type Variant = "primary" | "secondary" | "ghost" | "danger";
const VARIANT: Record<Variant, string> = {
  primary: "bg-accent text-accent-foreground shadow-sm hover:brightness-110",
  secondary: "border border-border bg-surface text-foreground shadow-xs hover:bg-surface-2 hover:border-border-strong",
  ghost: "text-muted hover:bg-surface-2 hover:text-foreground",
  danger: "border border-danger/30 bg-danger/10 text-danger hover:bg-danger/15",
};

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  className = "",
  children,
  disabled,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md"; loading?: boolean }) {
  const sz = size === "sm" ? "h-8 px-2.5 text-xs gap-1.5" : "h-9 px-3.5 text-sm gap-2";
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center rounded-lg font-medium whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-55 ${sz} ${VARIANT[variant]} ${className}`}
      {...props}
    >
      {loading && <Spinner className={size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4"} />}
      {children}
    </button>
  );
}

export function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return <section className={`rounded-xl border border-border bg-surface shadow-[0_1px_2px_rgb(0_0_0/0.04)] ${className}`}>{children}</section>;
}

export function SectionHeader({ title, description, action }: { title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}

const BANNER: Record<"error" | "success" | "info" | "warning", { cls: string; icon: ReactNode }> = {
  error: {
    cls: "border-danger/30 bg-danger/8 text-danger",
    icon: <path d="M8 1.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM7.25 4.75h1.5v4.5h-1.5v-4.5zm0 5.75h1.5V12h-1.5v-1.5z" />,
  },
  warning: {
    cls: "border-warning/30 bg-warning/8 text-warning",
    icon: <path d="M8 1.5L.75 14h14.5L8 1.5zM7.25 6h1.5v4h-1.5V6zm0 5.25h1.5v1.5h-1.5v-1.5z" />,
  },
  success: {
    cls: "border-success/30 bg-success/8 text-success",
    icon: <path d="M8 1.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13zm-1 9.6L4.2 8.3l1-1L7 9.1l3.8-3.8 1 1L7 11.1z" />,
  },
  info: {
    cls: "border-accent/25 bg-accent/8 text-foreground",
    icon: <path d="M8 1.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM7.25 7h1.5v4.5h-1.5V7zm0-2.75h1.5v1.5h-1.5v-1.5z" />,
  },
};

export function Banner({
  kind,
  title,
  children,
  onDismiss,
  className = "",
}: {
  kind: keyof typeof BANNER;
  title?: ReactNode;
  children?: ReactNode;
  onDismiss?: () => void;
  className?: string;
}) {
  const b = BANNER[kind];
  return (
    <div role={kind === "error" ? "alert" : "status"} className={`flex gap-2.5 rounded-lg border px-3.5 py-3 text-sm ${b.cls} ${className}`}>
      <svg viewBox="0 0 16 16" className={`mt-0.5 h-4 w-4 shrink-0 ${kind === "info" ? "text-accent" : ""}`} fill="currentColor" aria-hidden>
        {b.icon}
      </svg>
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={title ? "mt-0.5 opacity-90" : ""}>{children}</div>}
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="-m-1 h-6 w-6 shrink-0 rounded-md opacity-70 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10">
          ×
        </button>
      )}
    </div>
  );
}

/** Copies text to the clipboard and briefly confirms. */
export function CopyButton({ value, label = "Copy", size = "sm" }: { value: string; label?: string; size?: "sm" | "md" }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <Button
      size={size}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
        } catch {
          /* clipboard blocked; the value stays visible for manual copy */
        }
      }}
    >
      {copied ? (
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-success" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
          <path d="M10.5 5.5V3.75A1.25 1.25 0 009.25 2.5h-5.5A1.25 1.25 0 002.5 3.75v5.5a1.25 1.25 0 001.25 1.25H5.5" />
        </svg>
      )}
      {copied ? "Copied" : label}
    </Button>
  );
}

/**
 * Two-step inline confirmation instead of window.confirm(): the first click
 * arms it, the second runs `onConfirm`. Disarms itself after a few seconds.
 */
export function ConfirmButton({
  label,
  confirmLabel,
  prompt,
  onConfirm,
  variant = "ghost",
  tone = "danger",
  disabled,
}: {
  label: string;
  confirmLabel: string;
  prompt?: string;
  onConfirm: () => Promise<void> | void;
  variant?: Variant;
  tone?: "danger" | "accent";
  disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 6000);
    return () => clearTimeout(t);
  }, [armed]);

  if (!armed) {
    return (
      <Button size="sm" variant={variant} disabled={disabled} onClick={() => setArmed(true)} className={tone === "danger" && variant === "ghost" ? "hover:!text-danger" : ""}>
        {label}
      </Button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      {prompt && <span className="text-xs text-muted">{prompt}</span>}
      <Button
        size="sm"
        variant={tone === "danger" ? "danger" : "primary"}
        loading={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onConfirm();
          } finally {
            setBusy(false);
            setArmed(false);
          }
        }}
      >
        {confirmLabel}
      </Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setArmed(false)}>
        Cancel
      </Button>
    </span>
  );
}

export type TabDef<K extends string> = { key: K; label: string; icon?: ReactNode; count?: number };

/** Accessible tab list (roving focus with arrow keys). Panels are rendered by the caller with matching ids. */
export function Tabs<K extends string>({ tabs, active, onChange }: { tabs: TabDef<K>[]; active: K; onChange: (k: K) => void }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  function onKeyDown(e: KeyboardEvent, i: number) {
    const delta = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!delta && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + delta + tabs.length) % tabs.length;
    onChange(tabs[next].key);
    refs.current[tabs[next].key]?.focus();
  }
  return (
    <div role="tablist" aria-label="Workspace sections" className="-mb-px flex gap-1 overflow-x-auto">
      {tabs.map((t, i) => {
        const selected = t.key === active;
        return (
          <button
            key={t.key}
            ref={(el) => {
              refs.current[t.key] = el;
            }}
            role="tab"
            id={`tab-${t.key}`}
            aria-selected={selected}
            aria-controls={`panel-${t.key}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(t.key)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={`flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
              selected ? "border-accent text-foreground" : "border-transparent text-muted hover:border-border-strong hover:text-foreground"
            }`}
          >
            {t.icon && <span className={selected ? "text-accent" : ""}>{t.icon}</span>}
            {t.label}
            {t.count !== undefined && (
              <span className={`rounded-full px-1.5 text-xs tabular-nums ${selected ? "bg-accent/12 text-accent" : "bg-surface-2 text-muted"}`}>{t.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-border-strong bg-surface-2/50 px-6 py-12 text-center">
      {icon && <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-surface text-muted shadow-xs">{icon}</div>}
      <p className="text-sm font-medium">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-muted">{children}</div>}
    </div>
  );
}

/** Shared API error message extraction for dashboard fetches. */
export async function apiError(res: Response): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { message?: string; issues?: Array<{ message: string }>; stage?: string };
  if (res.status === 401) return "Your session has expired. Sign in again.";
  if (res.status === 403) return body.message ?? "You don't have permission to do that.";
  return body.issues?.[0]?.message ?? body.message ?? `Request failed (${res.status}).`;
}

export function formatDate(iso: string | undefined | null, withTime = false): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return withTime
    ? d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** "3 min ago"-style relative time; only call it in client-rendered data (never during SSR). */
export function timeAgo(iso: string | undefined | null): string {
  if (!iso) return "never";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} d ago` : formatDate(iso);
}
