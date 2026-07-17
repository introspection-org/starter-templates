"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function UserMenu({ email }: { email: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return <div className="account-menu"><span title={email}>{email}</span><button disabled={busy} title={error ?? undefined} onClick={async () => {
    setBusy(true);
    setError(null);
    const result = await createClient().auth.signOut().catch(() => ({ error: new Error("Could not reach Supabase") }));
    if (result.error) {
      setError("Sign out failed. Try again.");
      setBusy(false);
      return;
    }
    router.replace("/auth");
    router.refresh();
  }}>{error ? "Retry sign out" : "Sign out"}</button></div>;
}
