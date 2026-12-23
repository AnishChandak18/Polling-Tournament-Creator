"use client";

import { useEffect, useMemo, useState } from "react";
import {
  formatInnings,
  inningsForTeam,
  parseCommentary,
  parseInnings,
  parseMiniscore,
  parseStatusLine,
} from "@/lib/live-score";

function feedVariant(text) {
  const u = text.toUpperCase();
  if (u.includes("WICKET") || u.includes("OUT")) return "wicket";
  if (u.includes("FOUR") || u.includes("SIX") || u.includes("BOUNDARY")) return "big";
  return "default";
}

function BatterRow({ batter, label, highlight = false }) {
  if (!batter) return null;
  const boundaries = [
    batter.fours ? `${batter.fours}×4` : null,
    batter.sixes ? `${batter.sixes}×6` : null,
  ].filter(Boolean);
  return (
    <div className="flex items-end justify-between border-b border-zinc-800/50 pb-3 last:border-b-0 last:pb-0">
      <div>
        <div className={`text-sm font-bold ${highlight ? "text-on-surface" : "text-zinc-400"}`}>{batter.name}</div>
        <div className="text-[10px] uppercase text-zinc-500">
          {label}
          {boundaries.length ? ` · ${boundaries.join(" ")}` : ""}
        </div>
      </div>
      <div className={`text-right font-headline text-xl font-black ${highlight ? "text-primary" : "text-zinc-300"}`}>
        {batter.runs ?? "—"}
        {batter.balls !== null && <span className="ml-1 text-xs font-normal text-zinc-500">({batter.balls})</span>}
      </div>
    </div>
  );
}

function PaceStat({ label, value, accent = false }) {
  return (
    <div>
      <dt className="text-[9px] font-bold uppercase tracking-widest text-zinc-500">{label}</dt>
      <dd className={`font-headline text-lg font-black ${accent ? "text-primary" : "text-on-surface"}`}>{value}</dd>
    </div>
  );
}

/**
 * Live Arena: score header, crease, bowler and pace panels (shown only when the feed has
 * that data; CricAPI matches have none) and the commentary feed.
 */
export default function LiveArenaClient({ matchId, team1, team2 }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [payload, setPayload] = useState(null);

  useEffect(() => {
    let active = true;
    let timer = null;
    const run = async () => {
      try {
        const path = `/api/matches/${matchId}/live`;
        const res = await fetch(path, { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
          console.log("[api response]", { method: "GET", path, status: res.status, ok: res.ok, body: json });
        }
        if (!res.ok) throw new Error(json?.error || "Failed to fetch live match data");
        if (!active) return;
        setPayload(json);
        setError(null);
      } catch (e) {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Failed to fetch live match data");
      } finally {
        if (active) setLoading(false);
      }
    };
    run();
    timer = setInterval(run, 30000);
    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
  }, [matchId]);

  const scoreboard = payload?.live?.scoreboard ?? null;
  const statusLine = useMemo(() => parseStatusLine(scoreboard), [scoreboard]);
  const innings = useMemo(() => parseInnings(scoreboard), [scoreboard]);
  const commentaryItems = useMemo(() => parseCommentary(payload?.live?.commentary), [payload]);

  const mini = useMemo(
    () => parseMiniscore(payload?.live?.commentary, scoreboard),
    [payload, scoreboard]
  );
  const pace = mini.pace;
  const hasPace =
    pace.currentRunRate !== null ||
    pace.requiredRunRate !== null ||
    pace.target !== null ||
    pace.partnership !== null ||
    !!pace.recentOvers ||
    !!pace.lastWicket;
  const hasSidePanels = !!(mini.striker || mini.nonStriker || mini.bowler || hasPace);

  const inn1 = team1 ? inningsForTeam(innings, team1) : null;
  const inn2 = team2 ? inningsForTeam(innings, team2) : null;
  const t1 = team1?.slice(0, 18) ?? "Team A";
  const t2 = team2?.slice(0, 18) ?? "Team B";

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 pb-24 pt-20 hud-grid-pattern">
      <section className="relative mb-6 overflow-hidden rounded-xl border border-zinc-800 bg-surface-container-low p-6 pt-12 md:pt-6">
        <div className="scanning-line" />
        <div className="absolute right-0 top-0 p-3">
          <span className="flex items-center gap-2 rounded border border-error/20 bg-error/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-error">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-error" />
            {innings.length ? `LIVE: INNINGS ${innings.length}` : "LIVE"}
          </span>
        </div>
        <div className="relative z-10 flex flex-col items-center justify-between gap-4 md:flex-row md:gap-8">
          <div className="flex-1 text-center">
            <div className="mb-1 font-headline text-xs uppercase tracking-widest text-zinc-500">{t1}</div>
            <div className="font-headline text-4xl font-black italic text-on-surface md:text-5xl">{formatInnings(inn1)}</div>
            <div className="mt-1 text-[10px] uppercase text-zinc-500">{inn1?.overs ? `${inn1.overs} overs` : "\u00a0"}</div>
          </div>
          <div className="flex flex-col items-center">
            <div className="hidden h-12 w-px bg-gradient md:block-to-b from-transparent via-primary/30 to-transparent" />
            <div className="my-2 font-headline text-xl font-black italic text-primary">VS</div>
            <div className="hidden h-12 w-px bg-gradient md:block-to-b from-primary/30 via-primary/30 to-transparent" />
          </div>
          <div className="flex-1 text-center">
            <div className="mb-1 font-headline text-xs uppercase tracking-widest text-zinc-500">{t2}</div>
            <div className="font-headline text-4xl font-black italic text-primary md:text-5xl">{formatInnings(inn2)}</div>
            <div className="mt-1 text-[10px] uppercase text-zinc-500">{inn2?.overs ? `${inn2.overs} overs` : "\u00a0"}</div>
          </div>
        </div>
        {statusLine && (
          <p className="relative z-10 mt-6 text-center text-xs font-bold uppercase tracking-widest text-primary/80">
            {statusLine}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {hasSidePanels && (
          <div className="space-y-6 lg:col-span-1">
            {(mini.striker || mini.nonStriker) && (
              <div className="relative overflow-hidden rounded-xl border border-zinc-800 bg-surface-container p-5">
                <div className="mb-4 flex items-center justify-between">
                  <h3 className="font-headline text-xs font-black uppercase tracking-widest text-zinc-400">On the Crease</h3>
                  <span className="material-symbols-outlined text-lg text-primary">sports_cricket</span>
                </div>
                <div className="space-y-4">
                  <BatterRow batter={mini.striker} label="Striker" highlight />
                  <BatterRow batter={mini.nonStriker} label="Non-striker" />
                </div>
              </div>
            )}

            {mini.bowler && (
              <div className="rounded-xl border border-zinc-800 border-l-4 border-l-primary bg-surface-container-high p-5">
                <div className="mb-4 flex items-center justify-between">
                  <h3 className="font-headline text-xs font-black uppercase tracking-widest text-zinc-400">Current Bowler</h3>
                  <span className="material-symbols-outlined text-lg text-primary">sports_baseball</span>
                </div>
                <div className="text-sm font-bold text-on-surface">{mini.bowler.name}</div>
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {[
                    ["O", mini.bowler.overs],
                    ["M", mini.bowler.maidens],
                    ["R", mini.bowler.runs],
                    ["W", mini.bowler.wickets],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <div className="text-[9px] uppercase text-zinc-500">{k}</div>
                      <div className="text-xs font-bold">{v ?? "—"}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {hasPace && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-5">
                <div className="mb-4 flex items-center justify-between">
                  <h3 className="font-headline text-xs font-black uppercase tracking-widest text-zinc-400">Match Pace</h3>
                  <span className="material-symbols-outlined text-lg text-primary">speed</span>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                  {pace.currentRunRate !== null && <PaceStat label="Run rate" value={pace.currentRunRate.toFixed(2)} />}
                  {pace.requiredRunRate !== null && (
                    <PaceStat label="Required" value={pace.requiredRunRate.toFixed(2)} accent />
                  )}
                  {pace.target !== null && <PaceStat label="Target" value={pace.target} />}
                  {pace.partnership && (
                    <PaceStat
                      label="Partnership"
                      value={`${pace.partnership.runs}${pace.partnership.balls !== null ? ` (${pace.partnership.balls})` : ""}`}
                    />
                  )}
                </dl>
                {pace.recentOvers && (
                  <p className="mt-4 font-mono text-xs tracking-wide text-zinc-400">
                    <span className="mr-2 text-[9px] font-bold uppercase tracking-widest text-zinc-500">Recent</span>
                    {pace.recentOvers}
                  </p>
                )}
                {pace.lastWicket && (
                  <p className="mt-3 text-[11px] leading-snug text-zinc-500">
                    <span className="font-bold uppercase tracking-widest text-error/80">Last wicket </span>
                    {pace.lastWicket}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        <div
          className={`flex h-full flex-col overflow-hidden rounded-xl border border-zinc-800 bg-surface-container ${
            hasSidePanels ? "lg:col-span-2" : "lg:col-span-3"
          }`}
        >
          <div className="flex items-center justify-between border-b border-zinc-800 bg-surface-container-high p-4">
            <div className="flex items-center gap-2">
              <div className="h-2 w-2 rounded-full bg-primary" />
              <h3 className="font-headline text-xs font-black uppercase tracking-widest text-primary">Technical Feed</h3>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[10px] font-bold uppercase text-zinc-300 transition-colors hover:bg-zinc-700"
              >
                Filter
              </button>
              <button
                type="button"
                className="rounded bg-primary px-2 py-1 text-[10px] font-bold uppercase text-on-primary-container"
              >
                Auto-Refresh
              </button>
            </div>
          </div>
          <div className="max-h-[600px] flex-1 space-y-4 overflow-y-auto p-4">
            {loading ? (
              <p className="text-sm text-zinc-500">Syncing live feed…</p>
            ) : error ? (
              <p className="text-sm text-error">{error}</p>
            ) : commentaryItems.length === 0 ? (
              <p className="text-sm text-zinc-500">
                {payload?.live?.scoreboard && !payload?.live?.commentary
                  ? "Ball-by-ball commentary isn't available for this match."
                  : "No commentary updates yet."}
              </p>
            ) : (
              commentaryItems.map((item, idx) => {
                const v = feedVariant(item.text);
                const border =
                  v === "wicket"
                    ? "border-l-2 border-error bg-error/5"
                    : v === "big"
                      ? "border-l-2 border-primary bg-primary/5"
                      : "border-l-2 border-zinc-800 hover:border-zinc-700";
                return (
                  <div key={`${idx}-${item.over ?? "x"}`} className={`flex gap-4 rounded-r-lg p-3 ${border}`}>
                    <div className="pt-1 font-headline text-xs font-bold text-zinc-500">{item.over ?? "—"}</div>
                    <div className="flex-1">
                      <p className="text-sm leading-relaxed text-zinc-400">{item.text}</p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
