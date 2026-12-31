"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { submitVote } from "@/services/api";
import {
  displayTeamName,
  formatMatchTopLine,
} from "@/lib/circle-match-card-format";
import type { MatchDisplayMeta } from "@/lib/match-display";
import { getTeamLogoByName } from "@/lib/team-logos";
import { isUnderdogPick, type PickSplit } from "@/lib/scoring";

const matchDateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

function venueLine(
  meta: MatchDisplayMeta | null | undefined,
  ground: string | null | undefined,
) {
  const parts: string[] = [];
  if (ground) parts.push(ground);
  const city = meta?.venueCity;
  const country = meta?.venueCountry;
  if (city && country) parts.push(`${city}, ${country}`);
  else if (city) parts.push(city);
  else if (country) parts.push(country);
  return parts.length ? parts.join(" · ") : null;
}

/** How the circle picked, shown once voting has locked. */
function PickSplitBar({
  split,
  team1,
  label1,
  label2,
}: {
  split: PickSplit;
  team1: string;
  label1: string;
  label2: string;
}) {
  const n1 = split.byTeam[team1] ?? 0;
  const pct1 = Math.round((n1 / split.total) * 100);
  const pct2 = 100 - pct1;
  return (
    <div className="mb-4" aria-label={`Circle picks: ${label1} ${pct1}%, ${label2} ${pct2}%`}>
      <div className="mb-1 flex justify-between font-headline text-[10px] font-bold uppercase tracking-widest text-zinc-400">
        <span>
          {label1} {pct1}%
        </span>
        <span className="text-zinc-600">
          {split.total} {split.total === 1 ? "pick" : "picks"}
        </span>
        <span>
          {pct2}% {label2}
        </span>
      </div>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-zinc-800">
        <div className="bg-primary" style={{ width: `${pct1}%` }} />
        <div className="bg-zinc-500" style={{ width: `${pct2}%` }} />
      </div>
    </div>
  );
}

const chip = "ml-2 rounded-sm px-2 py-0.5 text-[10px] font-black uppercase";

export default function MatchVoteCard({
  tournamentId,
  match,
  existingVoteTeam,
  existingDoubled = false,
  pickSplit = null,
  canVote,
}: {
  /** The circle this pick is for (picks are per circle). */
  tournamentId: string;
  match: {
    id: string;
    team1: string;
    team2: string;
    matchDate: string;
    venue?: string | null;
    status: string;
    winnerTeam?: string | null;
    displayMeta?: MatchDisplayMeta | null;
  };
  existingVoteTeam?: string | null;
  /** This pick is the player's double-up for the week. */
  existingDoubled?: boolean;
  /** The circle's picks per team; only sent once voting has locked. */
  pickSplit?: PickSplit | null;
  canVote: boolean;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const meta = match.displayMeta ?? null;
  const kickoffPast = new Date(match.matchDate).getTime() < Date.now();
  const isFinished =
    match.status === "COMPLETED" ||
    match.status === "NO_RESULT" ||
    (match.status === "UPCOMING" && kickoffPast);
  const isLive = match.status === "LIVE";
  const topLine = formatMatchTopLine(match, meta, { kickoffPast });

  const t1 = displayTeamName(match.team1, meta?.team1Short);
  const t2 = displayTeamName(match.team2, meta?.team2Short);
  const team1Logo = getTeamLogoByName(match.team1);
  const team2Logo = getTeamLogoByName(match.team2);

  const voted = Boolean(existingVoteTeam);
  const formattedWhen = matchDateFormatter.format(new Date(match.matchDate));
  const venue = venueLine(meta, match.venue ?? null);

  const winnerLabel = match.winnerTeam?.trim() || null;

  const underdog =
    Boolean(existingVoteTeam && pickSplit && pickSplit.total > 0) &&
    isUnderdogPick(pickSplit!, existingVoteTeam!);
  const split =
    pickSplit && pickSplit.total > 0 ? (
      <PickSplitBar split={pickSplit} team1={match.team1} label1={t1} label2={t2} />
    ) : null;

  async function vote(teamVoted: string, doubled?: boolean) {
    if (loading || !canVote) return;
    setLoading(true);
    setError(null);

    try {
      await submitVote({ tournamentId, matchId: match.id, teamVoted, doubled });
      await router.refresh();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setLoading(false);
    }
  }

  const voteBtnClass =
    "flex flex-col items-center gap-1 border border-zinc-700 bg-zinc-800 py-3 px-4 font-headline text-xs font-bold uppercase tracking-widest transition-all hover:bg-primary hover:text-on-primary disabled:opacity-50";
  const voteBtnClassSimple =
    "border border-zinc-700 bg-zinc-800 py-3 px-4 font-headline text-xs font-bold uppercase tracking-widest transition-all hover:bg-primary hover:text-on-primary disabled:opacity-50";

  return (
    <div className="group relative border border-zinc-800 bg-zinc-900/50 p-1 transition-all hover:border-primary/50">
      <div className="absolute right-0 top-0 p-2">
        <span className="material-symbols-outlined text-zinc-700 group-hover:text-primary/50">
          radar
        </span>
      </div>
      <div className="border border-zinc-800/50 p-4">
        <div className="mb-4 flex items-center justify-between">
          <div className="text-[10px] font-headline font-bold uppercase tracking-widest text-zinc-500">
            {topLine}
          </div>
          {isFinished ? (
            <div className="font-headline text-[10px] font-bold uppercase tracking-widest text-zinc-500">
              Final
            </div>
          ) : isLive ? (
            <div className="bg-primary/10 px-2 py-0.5 font-headline text-[10px] font-bold uppercase tracking-widest text-primary">
              LIVE
            </div>
          ) : (
            <div className="font-headline text-[10px] font-bold uppercase tracking-widest text-zinc-500">
              {existingDoubled ? "+2 pts if correct" : "+1 pt if correct"}
            </div>
          )}
        </div>

        <div
          className={
            isLive
              ? "mb-6 flex items-center justify-between gap-4"
              : [
                  "mb-6 flex items-center justify-between gap-4 transition-all",
                  isFinished ? "opacity-75" : "opacity-100",
                ].join(" ")
          }
        >
          <div className="flex-1 text-center">
            <div className="relative mx-auto mb-2 h-16 w-16 border border-zinc-700 bg-zinc-800 p-2">
              {team1Logo ? (
                <Image
                  src={team1Logo}
                  alt=""
                  fill
                  sizes="64px"
                  className="object-contain p-1"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center font-headline text-[10px] font-bold text-zinc-500">
                  {t1.slice(0, 3).toUpperCase()}
                </span>
              )}
            </div>
            <span className="font-headline text-sm font-bold uppercase tracking-tighter">
              {t1}
            </span>
          </div>
          <div className="flex flex-col items-center">
            <span className="font-headline text-2xl font-black italic text-zinc-700">
              VS
            </span>
          </div>
          <div className="flex-1 text-center">
            <div className="relative mx-auto mb-2 h-16 w-16 border border-zinc-700 bg-zinc-800 p-2">
              {team2Logo ? (
                <Image
                  src={team2Logo}
                  alt=""
                  fill
                  sizes="64px"
                  className="object-contain p-1"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center font-headline text-[10px] font-bold text-zinc-500">
                  {t2.slice(0, 3).toUpperCase()}
                </span>
              )}
            </div>
            <span className="font-headline text-sm font-bold uppercase tracking-tighter">
              {t2}
            </span>
          </div>
        </div>

        <p className="mb-4 text-center font-headline text-[10px] font-bold uppercase tracking-widest text-zinc-500">
          {formattedWhen}
          {venue ? ` · ${venue}` : ""}
        </p>

        {!canVote ? split : null}

        {isFinished ? (
          <div className="space-y-3 border-t border-zinc-800/80 pt-4">
            <div className="rounded-sm border border-primary/30 bg-primary/10 px-3 py-2 text-center">
              <p className="font-headline text-[10px] font-bold uppercase tracking-widest text-zinc-500">
                Result
              </p>
              <p className="mt-1 font-headline text-sm font-black uppercase tracking-tight text-primary">
                {winnerLabel
                  ? `${winnerLabel} won`
                  : match.status === "NO_RESULT"
                    ? "No result"
                    : "Result pending"}
              </p>
            </div>
            {existingVoteTeam ? (
              <p className="text-center font-headline text-xs text-zinc-400">
                Your pick:{" "}
                <span className="font-bold text-on-background">
                  {existingVoteTeam}
                </span>
                {winnerLabel &&
                existingVoteTeam.trim().toLowerCase() ===
                  winnerLabel.trim().toLowerCase() ? (
                  <>
                    <span className={`${chip} bg-primary/20 text-primary`}>Correct</span>
                    {underdog ? <span className={`${chip} bg-amber-400/20 text-amber-300`}>Underdog +1</span> : null}
                    {existingDoubled ? <span className={`${chip} bg-sky-400/20 text-sky-300`}>Double +1</span> : null}
                  </>
                ) : winnerLabel ? (
                  <span className={`${chip} bg-zinc-800 text-zinc-500`}>Miss</span>
                ) : existingDoubled ? (
                  <span className={`${chip} bg-sky-400/20 text-sky-300`}>Doubled</span>
                ) : null}
              </p>
            ) : (
              <p className="text-center font-headline text-xs text-zinc-500">
                You did not vote on this match.
              </p>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {isLive ? (
              <>
                <button
                  type="button"
                  disabled={loading || !canVote}
                  onClick={() => vote(match.team1)}
                  className={voteBtnClass}
                >
                  <span>Vote {t1}</span>
                  <span className="text-[9px] opacity-70">— Pool</span>
                </button>
                <button
                  type="button"
                  disabled={loading || !canVote}
                  onClick={() => vote(match.team2)}
                  className={voteBtnClass}
                >
                  <span>Vote {t2}</span>
                  <span className="text-[9px] opacity-70">— Pool</span>
                </button>
              </>
            ) : canVote ? (
              <div className="col-span-2 grid grid-cols-2 gap-3">
                {voted ? (
                  <p className="col-span-2 mb-1 text-center font-headline text-[10px] text-zinc-500">
                    Your pick — tap the other team to change until 30 min before
                    start.
                  </p>
                ) : null}
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => vote(match.team1)}
                  className={voteBtnClassSimple}
                >
                  Vote {t1}
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => vote(match.team2)}
                  className={voteBtnClassSimple}
                >
                  Vote {t2}
                </button>
                {voted ? (
                  <button
                    type="button"
                    disabled={loading}
                    aria-pressed={existingDoubled}
                    onClick={() => vote(existingVoteTeam!, !existingDoubled)}
                    className={[
                      "col-span-2 border px-4 py-2 font-headline text-[10px] font-bold uppercase tracking-widest transition-all disabled:opacity-50",
                      existingDoubled
                        ? "border-sky-400/60 bg-sky-400/10 text-sky-300"
                        : "border-zinc-700 bg-transparent text-zinc-400 hover:border-sky-400/60 hover:text-sky-300",
                    ].join(" ")}
                  >
                    {existingDoubled
                      ? "Doubled: +2 if right · tap to undo"
                      : "Double this pick (1 per week)"}
                  </button>
                ) : null}
              </div>
            ) : match.status === "UPCOMING" ? (
              <div className="col-span-2 border border-zinc-800 bg-zinc-950/50 px-3 py-3 text-center font-headline text-xs text-zinc-500">
                {voted ? (
                  <>
                    Your vote:{" "}
                    <span className="font-bold text-primary">
                      {existingVoteTeam}
                    </span>
                    {existingDoubled ? <span className={`${chip} bg-sky-400/20 text-sky-300`}>Doubled</span> : null}
                    <span className="mt-1 block text-[10px] uppercase tracking-widest">
                      Locked — voting closed 30 minutes before kickoff.
                    </span>
                  </>
                ) : (
                  "Voting locked — window closed 30 minutes before this match starts."
                )}
              </div>
            ) : (
              <div className="col-span-2 border border-zinc-800 bg-zinc-950/50 px-3 py-3 text-center font-headline text-xs text-zinc-500">
                Match in progress — voting closed. Open the circle&apos;s live
                arena for updates.
              </div>
            )}
          </div>
        )}

        {error ? (
          <p className="mt-2 text-center font-headline text-xs text-error">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
