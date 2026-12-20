/**
 * Seed data for the LOCAL development database only (see scripts/local-db.mjs).
 * Wipes every app table, then creates users, circles, matches and votes whose dates
 * are relative to "now", so each reseed gives finished, live, about-to-lock, open and
 * upcoming matches.
 *
 * Scores use the app's real scoring rules (src/lib/scoring.ts), so this file must run
 * with the tsx loader: `node --import tsx` (the db:local:* scripts do).
 */

import { computeCircleScores, doubleWeekKey } from "../src/lib/scoring.ts";

const TEAMS = [
  ["Chennai Super Kings", "CSK"],
  ["Mumbai Indians", "MI"],
  ["Royal Challengers Bengaluru", "RCB"],
  ["Kolkata Knight Riders", "KKR"],
  ["Delhi Capitals", "DC"],
  ["Rajasthan Royals", "RR"],
  ["Sunrisers Hyderabad", "SRH"],
  ["Punjab Kings", "PBKS"],
  ["Gujarat Titans", "GT"],
  ["Lucknow Super Giants", "LSG"],
];

const VENUES = [
  ["MA Chidambaram Stadium", "Chennai"],
  ["Wankhede Stadium", "Mumbai"],
  ["M. Chinnaswamy Stadium", "Bengaluru"],
  ["Eden Gardens", "Kolkata"],
  ["Arun Jaitley Stadium", "Delhi"],
  ["Sawai Mansingh Stadium", "Jaipur"],
  ["Rajiv Gandhi International Stadium", "Hyderabad"],
  ["Narendra Modi Stadium", "Ahmedabad"],
];

const USERS = [
  { key: "anish", name: "Anish Chandak", username: "anish", onboarded: true },
  { key: "priya", name: "Priya Sharma", username: "priya", onboarded: true },
  { key: "rahul", name: "Rahul Verma", username: "rahul", onboarded: true },
  { key: "meera", name: "Meera Iyer", username: "meera", onboarded: true },
  // Username but no name: shows as @kabir.
  { key: "kabir", name: null, username: "kabir", onboarded: true },
  // No name, no username, not onboarded: shows as "Player" and goes through onboarding.
  { key: "newbie", name: null, username: null, onboarded: false },
  // Only in Rivals Club: an outsider for access-control checks.
  { key: "zoya", name: "Zoya Khan", username: "zoya", onboarded: true },
];

const CIRCLES = [
  {
    name: "Office League",
    owner: "anish",
    members: ["anish", "priya", "rahul", "meera", "kabir"],
    joinCode: "OFFICE27",
    inviteToken: "local-invite-office-league",
  },
  {
    name: "Family Circle",
    owner: "priya",
    members: ["priya", "anish", "newbie"],
    joinCode: "FAMILY27",
    inviteToken: null,
  },
  {
    // Anish is NOT a member: use it to test joining by code and that outsiders are blocked.
    name: "Rivals Club",
    owner: "zoya",
    members: ["zoya", "rahul"],
    joinCode: "RIVALS27",
    inviteToken: "local-invite-rivals-club",
  },
];

/** Every seeded match and circle uses this season, whatever today's date is. */
const LOCAL_SEASON = "2027";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Small deterministic hash so every reseed produces the same picks. */
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Final avalanche (murmur3 fmix32) so low bits are well mixed for `% 2` picks.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** 19:30 IST (14:00 UTC) on the day `dayOffset` days from today. */
function eveningKickoff(now, dayOffset) {
  const d = new Date(now);
  d.setUTCHours(14, 0, 0, 0);
  return new Date(d.getTime() + dayOffset * DAY);
}

function buildFixtures(now) {
  const slots = [];
  for (let day = -10; day <= -1; day += 1) slots.push({ kickoff: eveningKickoff(now, day), kind: "done" });
  slots.push({ kickoff: new Date(now - 75 * MINUTE), kind: "live" });
  slots.push({ kickoff: new Date(now + 20 * MINUTE), kind: "locked" }); // upcoming, voting already closed
  slots.push({ kickoff: new Date(now + 3 * HOUR), kind: "open" }); // voting open
  for (let day = 1; day <= 5; day += 1) slots.push({ kickoff: eveningKickoff(now, day), kind: "future" });

  return slots.map((slot, i) => {
    const [team1, team1Short] = TEAMS[(i * 3) % TEAMS.length];
    let [team2, team2Short] = TEAMS[(i * 3 + 1 + (i % 4)) % TEAMS.length];
    if (team2 === team1) [team2, team2Short] = TEAMS[(i * 3 + 5) % TEAMS.length];
    const [venue, venueCity] = VENUES[i % VENUES.length];
    const abandoned = slot.kind === "done" && i === 6; // one washed-out match with no result
    const winnerTeam =
      slot.kind === "done" && !abandoned ? (hash(`winner-${i}`) % 2 === 0 ? team1 : team2) : null;

    return {
      index: i,
      kind: slot.kind,
      abandoned,
      iplMatchId: `local-${i + 1}`,
      matchDate: slot.kickoff,
      venue,
      team1,
      team2,
      winnerTeam,
      status: abandoned
        ? "NO_RESULT"
        : slot.kind === "done"
          ? "COMPLETED"
          : slot.kind === "live"
            ? "LIVE"
            : "UPCOMING",
      displayMeta: {
        matchDesc: `${i + 1}${["th", "st", "nd", "rd"][(i + 1) % 10 > 3 || [11, 12, 13].includes((i + 1) % 100) ? 0 : (i + 1) % 10]} Match`,
        matchFormat: "T20",
        seriesName: "Indian Premier League 2027 (local data)",
        venueCity,
        venueCountry: "India",
        timezone: "+05:30",
        team1Short,
        team2Short,
      },
    };
  });
}

/** Whether `userKey` has a pick on this fixture, and which team. */
function pickFor(seed, userKey, fx) {
  if (fx.kind === "future") {
    // A couple of early birds pick days ahead.
    if (!["anish", "priya"].includes(userKey) || fx.index % 2 === 1) return null;
  } else if (fx.kind === "open") {
    if (["kabir", "newbie"].includes(userKey)) return null; // haven't voted yet
  } else if (hash(`skip-${seed}-${fx.index}`) % 100 < 15) {
    return null; // ~15% missed picks
  }
  return hash(`pick-${seed}-${fx.index}`) % 2 === 0 ? fx.team1 : fx.team2;
}

export async function seedLocal(prisma, now = Date.now()) {
  await prisma.$transaction([
    prisma.pushSubscription.deleteMany(),
    prisma.vote.deleteMany(),
    prisma.match.deleteMany(),
    prisma.tournamentMember.deleteMany(),
    prisma.tournament.deleteMany(),
    prisma.user.deleteMany(),
  ]);

  const userIdByKey = {};
  for (const [i, u] of USERS.entries()) {
    const created = await prisma.user.create({
      data: {
        supabaseId: `local-dev-${u.key}`,
        email: `${u.key}@local.test`,
        name: u.name,
        username: u.username,
        onboardingCompletedAt: u.onboarded ? new Date(now - 30 * DAY) : null,
        createdAt: new Date(now - 60 * DAY + i * MINUTE),
      },
    });
    userIdByKey[u.key] = created.id;
  }

  // Shared matches: one row per fixture, used by every circle of the season.
  const fixtures = buildFixtures(now);
  const matchIdByIndex = {};
  for (const fx of fixtures) {
    const match = await prisma.match.create({
      data: {
        iplMatchId: fx.iplMatchId,
        season: LOCAL_SEASON,
        matchDate: fx.matchDate,
        venue: fx.venue,
        team1: fx.team1,
        team2: fx.team2,
        status: fx.status,
        winnerTeam: fx.winnerTeam,
        displayMeta: fx.displayMeta,
      },
    });
    matchIdByIndex[fx.index] = match.id;
  }

  let voteCount = 0;
  for (const [ci, circle] of CIRCLES.entries()) {
    const tournament = await prisma.tournament.create({
      data: {
        name: circle.name,
        season: LOCAL_SEASON,
        status: "ONGOING",
        ownerId: userIdByKey[circle.owner],
        joinCode: circle.joinCode,
        inviteToken: circle.inviteToken,
        inviteTokenCreatedAt: circle.inviteToken ? new Date(now - 20 * DAY) : null,
        createdAt: new Date(now - 40 * DAY + ci * HOUR),
      },
    });

    const votes = [];
    // One double-up per player per week: roughly half the weeks, on a hash-chosen pick.
    // Anish's pick on the open match in Office League is his double, to show the toggle.
    const doubledWeeks = new Set();
    const openFx = fixtures.find((f) => f.kind === "open");
    const reservedWeek = ci === 0 && openFx ? `anish:${doubleWeekKey(openFx.matchDate)}` : null;
    for (const fx of fixtures) {
      for (const key of circle.members) {
        // Salted with the circle so the same person can pick differently per circle.
        const team = pickFor(`${key}@${ci}`, key, fx);
        if (!team) continue;
        const week = `${key}:${doubleWeekKey(fx.matchDate)}`;
        const showcase = ci === 0 && key === "anish" && fx.kind === "open";
        let doubled = false;
        const randomDouble =
          fx.kind !== "open" && week !== reservedWeek && hash(`dbl-${key}-${ci}-${fx.index}`) % 4 === 0;
        if (!doubledWeeks.has(week) && (showcase || randomDouble)) {
          doubled = true;
          doubledWeeks.add(week);
        }
        const createdAt =
          fx.kind === "open"
            ? new Date(now - (5 + (hash(`t-${key}-${ci}`) % 50)) * MINUTE)
            : new Date(Math.min(now, fx.matchDate.getTime()) - (2 + (hash(`t-${key}-${ci}-${fx.index}`) % 20)) * HOUR);
        votes.push({
          tournamentId: tournament.id,
          matchId: matchIdByIndex[fx.index],
          userId: userIdByKey[key],
          teamVoted: team,
          doubled,
          createdAt,
        });
      }
    }
    if (votes.length) await prisma.vote.createMany({ data: votes });
    voteCount += votes.length;

    const scores = computeCircleScores({
      matches: fixtures.map((fx) => ({
        id: matchIdByIndex[fx.index],
        matchDate: fx.matchDate,
        winnerTeam: fx.winnerTeam,
      })),
      votes,
      userIds: circle.members.map((key) => userIdByKey[key]),
    });

    await prisma.tournamentMember.createMany({
      data: circle.members.map((key, mi) => ({
        tournamentId: tournament.id,
        userId: userIdByKey[key],
        score: scores.get(userIdByKey[key]).total,
        correctPicks: scores.get(userIdByKey[key]).correct,
        bonusPoints: scores.get(userIdByKey[key]).bonus,
        createdAt: new Date(now - 39 * DAY + mi * HOUR),
      })),
    });
  }

  return {
    users: USERS.length,
    circles: CIRCLES.length,
    matches: fixtures.length,
    votes: voteCount,
  };
}
