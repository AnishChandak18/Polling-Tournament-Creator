/**
 * Local development mode: a local Postgres with seeded data and a "sign in as"
 * picker instead of Supabase Auth. See README → "Local development without Supabase".
 *
 * It is on only when ALL of these hold, so it can never switch on in a deployed app
 * or against the real (Supabase) database:
 *   - NODE_ENV is not "production" (`next build` / `next start` / Vercel are production)
 *   - LOCAL_DEV_MODE=1
 *   - DATABASE_URL points at this machine (localhost / 127.0.0.1 / ::1)
 *
 * No Node-only imports here: middleware uses this too.
 */

/** Cookie holding the seeded user id the browser is "signed in" as. */
export const LOCAL_DEV_USER_COOKIE = "sp_local_user";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function isLocalDatabaseUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return LOCAL_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function isLocalDevMode(env: Record<string, string | undefined> = process.env): boolean {
  if (env.NODE_ENV === "production") return false;
  if (env.LOCAL_DEV_MODE !== "1") return false;
  return isLocalDatabaseUrl(env.DATABASE_URL);
}
