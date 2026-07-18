"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

export function AuthForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(searchParams.get("error") ?? "");
  const nextPath = (() => {
    const value = searchParams.get("next");
    return value?.startsWith("/") && !value.startsWith("//") && !value.includes("\\") ? value : "/";
  })();
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    try {
      const supabase = createClient();
      const result = mode === "sign-in"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password, options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
        } });
      if (result.error) return setMessage(result.error.message);
      if (mode === "sign-up" && !result.data.session) return setMessage("Check your email to confirm your account.");
      router.replace(nextPath);
      router.refresh();
    } catch {
      setMessage("Could not reach Supabase. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="auth-card">
      <div className="auth-brand">Introspection</div>
      <h1>{mode === "sign-in" ? "Welcome back" : "Create an account"}</h1>
      <p>Sign in to access your agent conversations.</p>
      <form onSubmit={submit}>
        {/* suppressHydrationWarning: password managers inject attributes before React loads */}
        <label>Email<input autoComplete="email" name="email" required suppressHydrationWarning type="email" /></label>
        <label>Password<input autoComplete={mode === "sign-in" ? "current-password" : "new-password"} minLength={6} name="password" required suppressHydrationWarning type="password" /></label>
        {message ? <div className="auth-message" role="status">{message}</div> : null}
        <button className="button primary" disabled={busy} type="submit">
          {busy ? "Please wait…" : mode === "sign-in" ? "Sign in" : "Sign up"}
        </button>
      </form>
      <button className="auth-switch" onClick={() => {
        setMode((value) => value === "sign-in" ? "sign-up" : "sign-in");
        setMessage("");
      }} type="button">
        {mode === "sign-in" ? "Need an account? Sign up" : "Already have an account? Sign in"}
      </button>
    </div>
  );
}
