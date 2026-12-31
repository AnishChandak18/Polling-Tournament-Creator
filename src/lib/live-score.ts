/**
 * Reads the Cricbuzz live payload into what the Live Arena shows:
 * innings scores, the status line and recent commentary. Pure, so it is unit-tested.
 *
 * Scorecard shapes handled:
 * - Cricbuzz `scard`: `scoreCard[] { batTeamDetails { batTeamName, batTeamShortName }, scoreDetails { runs, wickets, overs } }`
 * - Cricbuzz `scard` (newer, lower-case): `scorecard[] { batteamname, batteamsname, score, wickets, overs }`
 */

export type InningsScore = {
  team: string | null;
  teamShort: string | null;
  runs: number;
  wickets: number | null;
  overs: string | null;
};

type Json = Record<string, unknown>;

function obj(v: unknown): Json | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null;
}

function str(v: unknown): string | null {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

function unwrap(payload: unknown): Json | null {
  const root = obj(payload);
  if (!root) return null;
  return obj(root.response) ?? obj(root.data) ?? root;
}

function inningsFromRow(row: Json): InningsScore | null {
  const bat = obj(row.batTeamDetails);
  const details = obj(row.scoreDetails);
  if (bat || details) {
    const runs = num(details?.runs);
    if (runs === null) return null;
    return {
      team: str(bat?.batTeamName),
      teamShort: str(bat?.batTeamShortName),
      runs,
      wickets: num(details?.wickets),
      overs: str(details?.overs),
    };
  }
  if ("batteamname" in row || "batteamsname" in row) {
    const runs = num(row.score) ?? num(row.runs);
    if (runs === null) return null;
    return {
      team: str(row.batteamname),
      teamShort: str(row.batteamsname),
      runs,
      wickets: num(row.wickets),
      overs: str(row.overs),
    };
  }
  return null;
}

export function parseInnings(scoreboard: unknown): InningsScore[] {
  const root = unwrap(scoreboard);
  if (!root) return [];
  const rows = [root.scoreCard, root.scorecard].find(Array.isArray) as unknown[] | undefined;
  if (!rows) return [];
  return rows.map((r) => (obj(r) ? inningsFromRow(obj(r)!) : null)).filter((x): x is InningsScore => !!x);
}

/** The result / state line ("CSK need 24 runs in 12 balls", "MI won by 5 wkts"). */
export function parseStatusLine(scoreboard: unknown): string | null {
  const root = unwrap(scoreboard);
  if (!root) return null;
  const header = obj(root.matchHeader) ?? obj(root.matchheader);
  for (const v of [root.status, header?.status, root.result, root.state]) {
    const s = str(v);
    if (s) return s;
  }
  return null;
}

function norm(s: string | null) {
  return (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Latest innings batted by `team` (matched on full or short name), or null. */
export function inningsForTeam(innings: InningsScore[], team: string): InningsScore | null {
  const t = norm(team);
  if (!t) return null;
  for (let i = innings.length - 1; i >= 0; i -= 1) {
    const inn = innings[i];
    if (norm(inn.team) === t || (inn.teamShort && norm(inn.teamShort) === t)) return inn;
    if (inn.team && (norm(inn.team).includes(t) || t.includes(norm(inn.team)))) return inn;
  }
  return null;
}

export function formatInnings(inn: InningsScore | null): string {
  if (!inn) return "—";
  return inn.wickets === null || inn.wickets >= 10 ? String(inn.runs) : `${inn.runs}/${inn.wickets}`;
}

export type CommentaryKind = "wicket" | "boundary" | "other";
export type CommentaryItem = { text: string; over: string | null; kind: CommentaryKind };

/**
 * Wicket, boundary or anything else. Cricbuzz tags each ball with `event` ("FOUR", "SIX",
 * "WICKET", "NONE", sometimes several joined by commas); feeds without it fall back to
 * whole words in the text, so "without" or "fourth" don't count.
 */
export function commentaryKind(text: string, event?: string | null): CommentaryKind {
  const tags = (event ?? "").toUpperCase().split(/[^A-Z]+/).filter(Boolean);
  if (tags.length && !(tags.length === 1 && tags[0] === "NONE")) {
    if (tags.includes("WICKET")) return "wicket";
    if (tags.some((t) => t === "FOUR" || t === "SIX")) return "boundary";
    return "other";
  }
  if (/\b(WICKET|OUT)\b/i.test(text)) return "wicket";
  if (/\b(FOUR|SIX|BOUNDARY)\b/i.test(text)) return "boundary";
  return "other";
}

/**
 * Cricbuzz puts "B0$" / "I0$" placeholders in commText for bold / italic spans and lists
 * their text in `commentaryFormats { bold: { formatId: ["B0$"], formatValue: ["Kohli"] } }`.
 */
function applyFormats(text: string, formats: Json | null): string {
  let out = text;
  for (const f of Object.values(formats ?? {})) {
    const o = obj(f);
    const ids = Array.isArray(o?.formatId) ? o!.formatId : [];
    const values = Array.isArray(o?.formatValue) ? o!.formatValue : [];
    ids.forEach((id, i) => {
      const key = str(id);
      if (key) out = out.split(key).join(str(values[i]) ?? "");
    });
  }
  return out.replace(/\b[BI]\d+\$/g, "");
}

/** Cricbuzz `comm` (`commentaryList[] { commText, overNumber }`) and look-alikes, newest first. */
export function parseCommentary(commentary: unknown, limit = 24): CommentaryItem[] {
  const root = obj(commentary);
  if (!root) return [];
  const inner = obj(root.response) ?? obj(root.data) ?? root;
  const list = [inner.commentaryList, inner.commentary, inner.comwrapper, root.commentaryList].find(
    Array.isArray
  ) as unknown[] | undefined;
  if (!list) return [];

  const items: CommentaryItem[] = [];
  for (const raw of list) {
    const item = obj(raw);
    if (!item) continue;
    const c = obj(item.commentary) ?? item;
    const text = str(c.commText) ?? str(c.commtxt) ?? str(c.text) ?? str(item.commentary);
    if (!text) continue;
    const clean = applyFormats(text, obj(c.commentaryFormats)).replace(/\\n/g, " ").trim();
    if (!clean) continue;
    const over = str(c.overNumber) ?? str(c.overnum) ?? str(c.over) ?? str(c.ballNbr);
    items.push({ text: clean, over, kind: commentaryKind(clean, str(c.event) ?? str(item.event)) });
    if (items.length >= limit) break;
  }
  return items;
}

// ---------------------------------------------------------------------------
// Crease, bowler and match pace (Cricbuzz `comm` → `miniscore`)

export type BatterLine = { name: string; runs: number | null; balls: number | null; fours: number | null; sixes: number | null };
export type BowlerLine = {
  name: string;
  overs: string | null;
  maidens: number | null;
  runs: number | null;
  wickets: number | null;
};
export type MatchPace = {
  currentRunRate: number | null;
  requiredRunRate: number | null;
  target: number | null;
  partnership: { runs: number; balls: number | null } | null;
  lastWicket: string | null;
  recentOvers: string | null;
};
export type Miniscore = {
  striker: BatterLine | null;
  nonStriker: BatterLine | null;
  bowler: BowlerLine | null;
  pace: MatchPace;
};

/** First value present under any of `keys` (Cricbuzz uses camelCase and all-lower-case variants). */
function pick(o: Json | null, keys: string[]): unknown {
  if (!o) return undefined;
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k];
  return undefined;
}

function batter(o: Json | null): BatterLine | null {
  const name = str(pick(o, ["batName", "name", "batsmanName"]));
  if (!name) return null;
  return {
    name,
    runs: num(pick(o, ["batRuns", "runs", "r"])),
    balls: num(pick(o, ["batBalls", "balls", "b"])),
    fours: num(pick(o, ["batFours", "fours", "4s"])),
    sixes: num(pick(o, ["batSixes", "sixes", "6s"])),
  };
}

function bowler(o: Json | null): BowlerLine | null {
  const name = str(pick(o, ["bowlName", "name", "bowlerName"]));
  if (!name) return null;
  return {
    name,
    overs: str(pick(o, ["bowlOvs", "overs", "ovs", "o"])),
    maidens: num(pick(o, ["bowlMaidens", "maidens", "m"])),
    runs: num(pick(o, ["bowlRuns", "runs", "r"])),
    wickets: num(pick(o, ["bowlWkts", "wickets", "wkts", "w"])),
  };
}

/** "16.2" overs → 98 balls (the part after the dot counts balls, not tenths). */
function ballsFromOvers(overs: string): number | null {
  const m = overs.match(/^(\d+)(?:\.(\d))?$/);
  if (!m) return null;
  const balls = Number(m[1]) * 6 + Number(m[2] ?? 0);
  return balls > 0 ? balls : null;
}

function rate(v: unknown): number | null {
  const n = num(v);
  return n !== null && n > 0 ? n : null;
}

/**
 * The crease and pace details from a `comm` payload's `miniscore`, falling back to the
 * latest scorecard innings for the run rate. Without a miniscore the batters and bowler are null.
 */
export function parseMiniscore(commentary: unknown, scoreboard?: unknown): Miniscore {
  const root = obj(commentary);
  const inner = root ? (obj(root.response) ?? obj(root.data) ?? root) : null;
  const ms = obj(pick(inner, ["miniscore", "miniScore"]));

  const pship = obj(pick(ms, ["partnerShip", "partnership"]));
  const pRuns = num(pick(pship, ["runs"]));

  let currentRunRate = rate(pick(ms, ["currentRunRate", "crr"]));
  if (currentRunRate === null) {
    const sb = unwrap(scoreboard);
    const rows = sb ? ([sb.scoreCard, sb.scorecard].find(Array.isArray) as unknown[] | undefined) : undefined;
    const last = rows?.length ? obj(rows[rows.length - 1]) : null;
    currentRunRate = rate(pick(obj(last?.scoreDetails) ?? last, ["runRate", "runrate", "rr"]));
  }
  if (currentRunRate === null) {
    // No run rate given: work it out from the latest innings' runs and overs.
    const latest = parseInnings(scoreboard).at(-1);
    const balls = latest?.overs ? ballsFromOvers(latest.overs) : null;
    if (latest && balls) currentRunRate = Math.round((latest.runs / balls) * 6 * 100) / 100;
  }

  const target = num(pick(ms, ["target"]));
  return {
    striker: batter(obj(pick(ms, ["batsmanStriker", "batsmanstriker"]))),
    nonStriker: batter(obj(pick(ms, ["batsmanNonStriker", "batsmannonstriker"]))),
    bowler: bowler(obj(pick(ms, ["bowlerStriker", "bowlerstriker"]))),
    pace: {
      currentRunRate,
      requiredRunRate: rate(pick(ms, ["requiredRunRate", "rrr"])),
      target: target !== null && target > 0 ? target : null,
      partnership: pRuns !== null ? { runs: pRuns, balls: num(pick(pship, ["balls"])) } : null,
      lastWicket: str(pick(ms, ["lastWicket", "lastwicket"])),
      recentOvers: str(pick(ms, ["recentOvsStats", "recentovsstats"])),
    },
  };
}
