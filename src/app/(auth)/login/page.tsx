"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { useState, type FormEvent } from "react";
import { AuthCard, EMAIL_RE, Field, FormError, PasswordField, SubmitButton } from "../ui";

type Values = { organizationSlug: string; email: string; password: string };
type Errors = Partial<Record<keyof Values, string>>;

function validate(v: Values): Errors {
  const e: Errors = {};
  if (!v.organizationSlug.trim()) e.organizationSlug = "Enter your organization ID.";
  if (!v.email.trim()) e.email = "Enter your email.";
  else if (!EMAIL_RE.test(v.email.trim())) e.email = "Enter a valid email address.";
  if (!v.password) e.password = "Enter your password.";
  return e;
}

export default function LoginPage() {
  const router = useRouter();
  const [values, setValues] = useState<Values>({ organizationSlug: "", email: "", password: "" });
  const [touched, setTouched] = useState<Partial<Record<keyof Values, boolean>>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const errors = validate(values);
  const show = (k: keyof Values) => (touched[k] ? errors[k] : undefined);
  const bind = (k: keyof Values) => ({
    name: k,
    value: values[k],
    error: show(k),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [k]: e.target.value })),
    onBlur: () => setTouched((t) => ({ ...t, [k]: true })),
  });

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTouched({ organizationSlug: true, email: true, password: true });
    if (Object.keys(errors).length) return;
    setError(null);
    setPending(true);
    const res = await signIn("credentials", {
      organizationSlug: values.organizationSlug.trim().toLowerCase(),
      email: values.email.trim(),
      password: values.password,
      redirect: false,
    });
    if (!res || res.error) {
      setPending(false);
      setError("Incorrect organization, email or password.");
      return;
    }
    router.push("/dashboard");
    router.refresh();
  }

  return (
    <AuthCard
      title="Sign in"
      subtitle="Use your organization ID and account details."
      footer={
        <>
          New here?{" "}
          <Link href="/register" className="font-medium text-accent hover:underline">
            Create an organization
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Field label="Organization ID" autoComplete="organization" placeholder="acme" autoCapitalize="none" spellCheck={false} {...bind("organizationSlug")} />
        <Field label="Email" type="email" autoComplete="email" placeholder="you@company.com" {...bind("email")} />
        <PasswordField label="Password" autoComplete="current-password" {...bind("password")} />
        <FormError message={error} />
        <SubmitButton pending={pending} pendingLabel="Signing in…">
          Sign in
        </SubmitButton>
      </form>
    </AuthCard>
  );
}
