/**
 * IPL seasons are calendar years (matches run roughly March to early June). A circle
 * follows one season: it shows the shared matches whose `season` equals its own.
 */

/** The season a new circle should default to: this year until June, next year after. */
export function defaultSeason(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  return String(now.getUTCMonth() >= 6 ? year + 1 : year); // getUTCMonth: 6 = July
}

/**
 * Reads a season from user input ("2027", "IPL 2027", " 2027 "). Returns null when there
 * is no plausible IPL year in it (the IPL started in 2008; allow up to two years ahead).
 */
export function parseSeason(input: string | null | undefined, now: Date = new Date()): string | null {
  const match = String(input ?? "").match(/\b(\d{4})\b/);
  if (!match) return null;
  const year = Number(match[1]);
  if (year < 2008 || year > now.getUTCFullYear() + 2) return null;
  return String(year);
}
