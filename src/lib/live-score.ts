/**
 * Reads the live payload from either cricket API into what the Live Arena shows:
 * innings scores, the status line and recent commentary. Pure, so it is unit-tested.
 *
 * Scorecard shapes handled:
 * - Cricbuzz `scard`: `scoreCard[] { batTeamDetails { batTeamName, batTeamShortName }, scoreDetails { runs, wickets, overs } }`
 * - Cricbuzz `scard` (newer, lower-case): `scorecard[] { batteamname, batteamsname, score, wickets, overs }`
 * - CricAPI `match_info`: `score[] { r, w, o, inning: "Mumbai Indians Inning 1" }`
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
  if ("r" in row && "inning" in row) {
    const runs = num(row.r);
    if (runs === null) return null;
    const inning = str(row.inning) ?? "";
    return {
      team: inning.replace(/\s+inning\s*\d*\s*$/i, "").trim() || null,
      teamShort: null,
      runs,
      wickets: num(row.w),
      overs: str(row.o),
    };
  }
  return null;
}

export function parseInnings(scoreboard: unknown): InningsScore[] {
  const root = unwrap(scoreboard);
  if (!root) return [];
  const rows = [root.scoreCard, root.scorecard, root.score].find(Array.isArray) as unknown[] | undefined;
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
    // CricAPI wraps payloads in { status: "success" }; that is not a match status.
    if (s && !/^(success|failure)$/i.test(s)) return s;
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

export type CommentaryItem = { text: string; over: string | null };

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
    items.push({ text: clean, over });
    if (items.length >= limit) break;
  }
  return items;
}
