"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  deleteCircle,
  leaveCircle,
  regenerateJoinCode,
  removeCircleMember,
  transferCircleOwnership,
} from "@/services/api";
import { Alert } from "@/components/ui/Alert";

type Member = {
  userId: string;
  displayName: string;
  handle: string | null;
  score: number;
  isOwner: boolean;
};

const sectionClass = "space-y-3 border border-zinc-800 bg-zinc-900/50 p-5";
const headingClass = "font-headline text-sm font-black uppercase tracking-widest text-on-surface-variant";
const smallBtn =
  "border border-zinc-700 px-3 py-1.5 font-headline text-[10px] font-bold uppercase tracking-widest text-zinc-300 transition-colors hover:border-primary hover:text-primary disabled:opacity-50";
const dangerBtn =
  "border border-red-500/50 px-4 py-2 font-headline text-xs font-bold uppercase tracking-widest text-red-400 transition-colors hover:bg-red-500/10 disabled:opacity-50";

export default function CircleSettingsClient({
  circle,
  members,
  currentUserId,
}: {
  circle: { id: string; name: string; isOwner: boolean; joinCode: string | null };
  members: Member[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState(circle.joinCode);
  const [newOwnerId, setNewOwnerId] = useState("");
  const [confirmName, setConfirmName] = useState("");

  const others = members.filter((m) => m.userId !== currentUserId);

  async function run(key: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(null);
    }
  }

  const onNewCode = () =>
    run("code", async () => {
      if (!window.confirm("Make a new join code? The current code will stop working straight away.")) return;
      const r = await regenerateJoinCode(circle.id);
      setJoinCode(r.joinCode);
      setNotice("New join code ready. The old one no longer works.");
    });

  const onRemove = (m: Member) =>
    run(`remove:${m.userId}`, async () => {
      if (!window.confirm(`Remove ${m.displayName}? Their picks in this circle will be deleted.`)) return;
      await removeCircleMember(circle.id, m.userId);
      setNotice(
        `${m.displayName} was removed. They can rejoin with the join code or invite link unless you replace them.`
      );
      router.refresh();
    });

  const onTransfer = () =>
    run("transfer", async () => {
      const target = others.find((m) => m.userId === newOwnerId);
      if (!target) return;
      if (!window.confirm(`Make ${target.displayName} the owner? You'll stay in the circle as a member.`)) return;
      await transferCircleOwnership(circle.id, target.userId);
      router.refresh();
    });

  const onLeave = () =>
    run("leave", async () => {
      if (!window.confirm(`Leave ${circle.name}? Your picks and points in this circle will be deleted.`)) return;
      await leaveCircle(circle.id);
      router.push("/tournaments");
    });

  const onDelete = () =>
    run("delete", async () => {
      await deleteCircle(circle.id, confirmName);
      router.push("/tournaments");
    });

  return (
    <div className="space-y-6">
      {error ? <Alert>{error}</Alert> : null}
      {notice ? <Alert variant="info">{notice}</Alert> : null}

      {circle.isOwner ? (
        <section className={sectionClass}>
          <h2 className={headingClass}>Join code</h2>
          <div className="flex flex-wrap items-center gap-3">
            <span className="border border-primary/30 bg-zinc-950 px-4 py-2 font-mono text-lg tracking-[0.28em] text-primary">
              {joinCode}
            </span>
            <button type="button" className={smallBtn} disabled={!!busy} onClick={onNewCode}>
              {busy === "code" ? "Making…" : "New code"}
            </button>
          </div>
          <p className="text-xs text-zinc-500">
            If the code has been shared too widely, make a new one; the old code stops working. Refresh the invite
            link from the circle page as well.
          </p>
        </section>
      ) : null}

      <section className={sectionClass}>
        <h2 className={headingClass}>Members ({members.length})</h2>
        <ul className="divide-y divide-zinc-800/80">
          {members.map((m) => (
            <li key={m.userId} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="truncate font-headline text-sm font-bold uppercase tracking-tight">
                  {m.displayName}
                  {m.userId === currentUserId ? <span className="ml-2 text-[10px] text-primary">You</span> : null}
                  {m.isOwner ? <span className="ml-2 text-[10px] text-zinc-500">Owner</span> : null}
                </div>
                {m.handle ? <div className="truncate text-[10px] text-zinc-500">{m.handle}</div> : null}
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="font-headline text-xs tabular-nums text-zinc-400">{m.score} pts</span>
                {circle.isOwner && !m.isOwner ? (
                  <button
                    type="button"
                    className={smallBtn}
                    disabled={!!busy}
                    onClick={() => onRemove(m)}
                    aria-label={`Remove ${m.displayName}`}
                  >
                    {busy === `remove:${m.userId}` ? "Removing…" : "Remove"}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {circle.isOwner ? (
        <>
          <section className={sectionClass}>
            <h2 className={headingClass}>Hand over the circle</h2>
            {others.length === 0 ? (
              <p className="text-xs text-zinc-500">Nobody else is in the circle yet.</p>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <label className="sr-only" htmlFor="new-owner">
                  New owner
                </label>
                <select
                  id="new-owner"
                  value={newOwnerId}
                  onChange={(e) => setNewOwnerId(e.target.value)}
                  className="min-w-[12rem] border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
                >
                  <option value="">Choose a member…</option>
                  {others.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
                <button type="button" className={smallBtn} disabled={!!busy || !newOwnerId} onClick={onTransfer}>
                  {busy === "transfer" ? "Handing over…" : "Make owner"}
                </button>
              </div>
            )}
            <p className="text-xs text-zinc-500">You stay in the circle as a member and can leave afterwards.</p>
          </section>

          <section className={`${sectionClass} border-red-500/30`}>
            <h2 className={headingClass}>Delete circle</h2>
            <p className="text-xs text-zinc-500">
              Deletes the circle, its leaderboard and everyone&apos;s picks in it. This can&apos;t be undone. Type{" "}
              <span className="font-bold text-zinc-300">{circle.name}</span> to confirm.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="sr-only" htmlFor="confirm-name">
                Circle name
              </label>
              <input
                id="confirm-name"
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                placeholder={circle.name}
                className="min-w-[12rem] border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
              />
              <button
                type="button"
                className={dangerBtn}
                disabled={!!busy || confirmName.trim() !== circle.name.trim()}
                onClick={onDelete}
              >
                {busy === "delete" ? "Deleting…" : "Delete circle"}
              </button>
            </div>
          </section>
        </>
      ) : (
        <section className={`${sectionClass} border-red-500/30`}>
          <h2 className={headingClass}>Leave circle</h2>
          <p className="text-xs text-zinc-500">Your picks and points in this circle will be deleted.</p>
          <button type="button" className={dangerBtn} disabled={!!busy} onClick={onLeave}>
            {busy === "leave" ? "Leaving…" : "Leave circle"}
          </button>
        </section>
      )}
    </div>
  );
}
