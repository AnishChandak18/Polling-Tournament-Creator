"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { safeNextPath } from "@/lib/auth-redirect";

type LocalDevLoginUser = {
  id: string;
  label: string;
  detail: string;
};

/** Local dev mode replacement for the Supabase login form: pick a seeded user. */
export default function LocalDevLogin({
  users,
  currentUserId,
}: {
  users: LocalDevLoginUser[];
  currentUserId: string | null;
}) {
  const searchParams = useSearchParams();
  const next = safeNextPath(searchParams.get("next") ?? "/dashboard");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function signInAs(userId: string) {
    setPending(userId);
    setError(null);
    const res = await fetch("/api/dev/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(body?.error ?? "Could not sign in");
      setPending(null);
      return;
    }
    // Full navigation so every server component re-reads the new user.
    window.location.assign(next);
  }

  async function signOut() {
    await fetch("/api/dev/session", { method: "DELETE" });
    window.location.assign("/login");
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-lg flex-col justify-center gap-6 p-6">
      <div>
        <p className="inline-block border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-widest text-amber-300">
          Local data
        </p>
        <h1 className="mt-3 font-display text-3xl font-black uppercase tracking-tight">Sign in as…</h1>
        <p className="mt-2 text-sm text-on-surface-variant">
          You&apos;re running against the local database with seeded test users. No password needed; come
          back here any time to switch user.
        </p>
      </div>

      {error ? <p className="border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">{error}</p> : null}

      {users.length === 0 ? (
        <p className="border border-zinc-700 p-4 text-sm text-on-surface-variant">
          No users in the local database. Run <code>npm run db:local:reset</code> to seed it.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-800 border border-zinc-800">
          {users.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                onClick={() => signInAs(u.id)}
                disabled={pending !== null}
                className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left hover:bg-zinc-900 disabled:opacity-60"
              >
                <span>
                  <span className="block font-bold">
                    {u.label}
                    {u.id === currentUserId ? (
                      <span className="ml-2 text-[10px] uppercase tracking-widest text-primary">current</span>
                    ) : null}
                  </span>
                  <span className="block text-xs text-on-surface-variant">{u.detail}</span>
                </span>
                <span className="text-xs font-bold uppercase tracking-widest text-primary">
                  {pending === u.id ? "…" : "Use"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {currentUserId ? (
        <button
          type="button"
          onClick={signOut}
          className="self-start text-xs font-bold uppercase tracking-widest text-on-surface-variant hover:underline"
        >
          Sign out
        </button>
      ) : null}
    </main>
  );
}
