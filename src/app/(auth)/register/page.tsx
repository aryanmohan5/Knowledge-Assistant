"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { useState, type FormEvent } from "react";
import { AuthCard, EMAIL_RE, Field, FormError, PasswordField, SLUG_RE, SubmitButton } from "../ui";

type Values = { organizationName: string; organizationSlug: string; ownerName: string; ownerEmail: string; password: string };
type Key = keyof Values;
type Errors = Partial<Record<Key, string>>;
type ApiError = { message?: string; issues?: Array<{ path: Array<string | number>; message: string }> };

const KEYS: Key[] = ["organizationName", "organizationSlug", "ownerName", "ownerEmail", "password"];

/** Mirrors registerOrganizationInput (src/lib/services/registration.ts); the server stays authoritative. */
function validate(v: Values): Errors {
  const e: Errors = {};
  const name = v.organizationName.trim();
  if (!name) e.organizationName = "Enter your organization's name.";
  else if (name.length < 2) e.organizationName = "Use at least 2 characters.";
  if (!v.organizationSlug) e.organizationSlug = "Choose an organization ID.";
  else if (!SLUG_RE.test(v.organizationSlug)) e.organizationSlug = "3–48 characters: lowercase letters, numbers and hyphens, not starting or ending with a hyphen.";
  if (!v.ownerEmail.trim()) e.ownerEmail = "Enter your email.";
  else if (!EMAIL_RE.test(v.ownerEmail.trim())) e.ownerEmail = "Enter a valid email address.";
  if (!v.password) e.password = "Choose a password.";
  else if (v.password.length < 10) e.password = "Use at least 10 characters.";
  return e;
}

export default function RegisterPage() {
  const router = useRouter();
  const [values, setValues] = useState<Values>({ organizationName: "", organizationSlug: "", ownerName: "", ownerEmail: "", password: "" });
  const [touched, setTouched] = useState<Partial<Record<Key, boolean>>>({});
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const errors = validate(values);
  const fieldError = (k: Key) => serverErrors[k] ?? (touched[k] ? errors[k] : undefined);
  const bind = (k: Key, transform: (s: string) => string = (s) => s) => ({
    name: k,
    value: values[k],
    error: fieldError(k),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const next = transform(e.target.value);
      setValues((v) => ({ ...v, [k]: next }));
      setServerErrors((s) => ({ ...s, [k]: undefined }));
    },
    onBlur: () => setTouched((t) => ({ ...t, [k]: true })),
  });

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTouched(Object.fromEntries(KEYS.map((k) => [k, true])));
    if (Object.keys(errors).length) return;
    setError(null);
    setServerErrors({});
    setPending(true);

    const body = { ...values, ownerName: values.ownerName.trim() || undefined };
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      setPending(false);
      const err = (await res.json().catch(() => ({}))) as ApiError;
      if (res.status === 409) return setServerErrors({ organizationSlug: "That organization ID is taken. Choose another." });
      const mapped: Errors = {};
      for (const issue of err.issues ?? []) {
        const k = String(issue.path[0]) as Key;
        if (KEYS.includes(k) && !mapped[k]) mapped[k] = issue.message;
      }
      if (Object.keys(mapped).length) return setServerErrors(mapped);
      return setError(err.message ?? "Something went wrong. Try again.");
    }

    const login = await signIn("credentials", {
      organizationSlug: values.organizationSlug,
      email: values.ownerEmail.trim(),
      password: values.password,
      redirect: false,
    });
    router.push(login?.error ? "/login" : "/dashboard");
    router.refresh();
  }

  return (
    <AuthCard
      title="Create an organization"
      subtitle="You'll be its owner. Upload documents and create embed tokens right after."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-accent hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Field label="Organization name" placeholder="Acme Inc." autoComplete="organization" {...bind("organizationName")} />
        <Field
          label="Organization ID"
          placeholder="acme"
          autoCapitalize="none"
          spellCheck={false}
          hint="Used to sign in. Lowercase letters, numbers and hyphens."
          className="[&_input]:font-mono"
          {...bind("organizationSlug", (s) => s.toLowerCase().replace(/\s+/g, "-"))}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Your name" placeholder="Optional" autoComplete="name" {...bind("ownerName")} />
          <Field label="Email" type="email" placeholder="you@company.com" autoComplete="email" {...bind("ownerEmail")} />
        </div>
        <PasswordField label="Password" autoComplete="new-password" hint="At least 10 characters." {...bind("password")} />
        <FormError message={error} />
        <SubmitButton pending={pending} pendingLabel="Creating organization…">
          Create organization
        </SubmitButton>
      </form>
    </AuthCard>
  );
}
