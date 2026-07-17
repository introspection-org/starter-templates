"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function UserMenu({ email }: { email: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return <div className="account-menu"><span title={email}>{email}</span><button disabled={busy} onClick={async () => {
    setBusy(true);
    await createClient().auth.signOut();
    router.replace("/auth");
    router.refresh();
  }}>Sign out</button></div>;
}
