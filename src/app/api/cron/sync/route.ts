import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { SYNC_JOBS, runScheduledSync, type SyncJob } from "@/services/server/api/sync";

/**
 * Scheduled fixture + result sync. Called by GitHub Actions every 10 minutes during match
 * hours and by Vercel Cron once a day (see .github/workflows/sync.yml and vercel.json).
 *
 * Requires `Authorization: Bearer <CRON_SECRET>`. Vercel Cron sends this header
 * automatically when the CRON_SECRET environment variable is set on the project.
 *
 *   ?job=results   statuses + results only (cheap; no API call unless a match is pending)
 *   ?job=matchday  results, then "picks lock soon" push reminders
 *   ?job=fixtures  refresh the schedule only
 *   (default)      all of it
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // not configured → endpoint disabled
  const header = request.headers.get("authorization") ?? "";
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function parseJob(value: string | null): SyncJob | null {
  if (value === null || value === "") return "all";
  return (SYNC_JOBS as readonly string[]).includes(value) ? (value as SyncJob) : null;
}

async function handle(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const job = parseJob(new URL(request.url).searchParams.get("job"));
  if (!job) {
    return NextResponse.json({ error: `job must be one of: ${SYNC_JOBS.join(", ")}` }, { status: 400 });
  }

  try {
    const result = await runScheduledSync(job);
    console.log("[cron/sync]", JSON.stringify(result));
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron/sync] failed", error);
    return NextResponse.json({ ok: false, error: "Sync failed; see server logs" }, { status: 500 });
  }
}

// Vercel Cron uses GET; the GitHub Actions schedule uses POST.
export const GET = handle;
export const POST = handle;
