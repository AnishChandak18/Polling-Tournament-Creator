import webpush from "web-push";
import { prisma } from "@/lib/prisma";
import { VOTE_LOCK_BEFORE_MS, getVoteLockDeadline } from "@/lib/vote-window";

/**
 * "Picks lock soon" web push reminders.
 *
 * A reminder goes out once per match, when its voting lock is at most REMINDER_LEAD_MS
 * away. It reaches every player with notifications turned on who hasn't picked the match
 * in at least one of their circles for that season. The scheduled sync runs every 10
 * minutes, so a reminder arrives about 60–75 minutes before voting locks.
 */
const REMINDER_LEAD_MS = 75 * 60 * 1000;

type PushConfig = { publicKey: string; privateKey: string; subject: string };

/** VAPID keys from the environment, or null when push isn't set up. */
export function getPushConfig(env: NodeJS.ProcessEnv = process.env): PushConfig | null {
  const publicKey = env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const subject = env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

export type ReminderMessage = { title: string; body: string; url: string; tag: string };

export type PushTarget = { id: string; endpoint: string; p256dh: string; auth: string };

/** Sends one notification; resolves to "gone" when the browser has dropped the subscription. */
export type PushSender = (
  target: PushTarget,
  message: ReminderMessage,
  /** Drop the notification if it can't be delivered within this time (i.e. by the lock). */
  ttlSeconds: number
) => Promise<"sent" | "gone" | "failed">;

function webPushSender(config: PushConfig): PushSender {
  webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey);
  return async (target, message, ttlSeconds) => {
    try {
      await webpush.sendNotification(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
        JSON.stringify(message),
        { TTL: ttlSeconds, urgency: "high", topic: message.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) }
      );
      return "sent";
    } catch (error: unknown) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return "gone";
      console.error("[reminders] push failed", status ?? error);
      return "failed";
    }
  };
}

export function reminderMessage(input: {
  team1: string;
  team2: string;
  lockAt: Date;
  nowMs: number;
  circles: { id: string; name: string }[];
}): ReminderMessage {
  const minutes = Math.max(1, Math.round((input.lockAt.getTime() - input.nowMs) / 60000));
  const [first, ...rest] = input.circles;
  const where = rest.length === 0 ? first.name : `${first.name} and ${rest.length} more`;
  return {
    title: `${input.team1} vs ${input.team2}: picks lock in ${minutes} min`,
    body: `You haven't picked in ${where} yet.`,
    url: `/tournaments/${first.id}/vote`,
    tag: `pick-${input.team1}-${input.team2}`.replace(/\s+/g, "-"),
  };
}

/**
 * Sends the reminders that are due. Without VAPID keys it only reports how many it would
 * send. Each match is claimed (reminderSentAt) before sending, so overlapping runs can't
 * send twice.
 */
export async function sendPickReminders(
  nowMs: number = Date.now(),
  options: { sender?: PushSender; config?: PushConfig | null } = {}
) {
  const config = options.config === undefined ? getPushConfig() : options.config;
  const sender = options.sender ?? (config ? webPushSender(config) : null);

  // Kickoff between now+lock and now+lock+lead ⇔ lock between now and now+lead.
  const due = await prisma.match.findMany({
    where: {
      status: "UPCOMING",
      reminderSentAt: null,
      matchDate: {
        gt: new Date(nowMs + VOTE_LOCK_BEFORE_MS),
        lte: new Date(nowMs + VOTE_LOCK_BEFORE_MS + REMINDER_LEAD_MS),
      },
    },
    orderBy: { matchDate: "asc" },
    select: { id: true, season: true, matchDate: true, team1: true, team2: true },
  });

  let sent = 0;
  let wouldSend = 0;
  let removedSubscriptions = 0;

  for (const match of due) {
    if (sender) {
      const claim = await prisma.match.updateMany({
        where: { id: match.id, reminderSentAt: null },
        data: { reminderSentAt: new Date(nowMs) },
      });
      if (claim.count === 0) continue; // another run got it
    }

    // Members (with notifications on) of this season's circles who haven't picked the match there.
    const circles = await prisma.tournament.findMany({
      where: { season: match.season },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        members: {
          where: { user: { pushSubscriptions: { some: {} } } },
          select: { userId: true },
        },
        votes: { where: { matchId: match.id }, select: { userId: true } },
      },
    });
    const missingByUser = new Map<string, { id: string; name: string }[]>();
    for (const c of circles) {
      const picked = new Set(c.votes.map((v) => v.userId));
      for (const m of c.members) {
        if (picked.has(m.userId)) continue;
        const list = missingByUser.get(m.userId) ?? [];
        list.push({ id: c.id, name: c.name });
        missingByUser.set(m.userId, list);
      }
    }
    if (missingByUser.size === 0) continue;

    const subscriptions = await prisma.pushSubscription.findMany({
      where: { userId: { in: [...missingByUser.keys()] } },
      select: { id: true, userId: true, endpoint: true, p256dh: true, auth: true },
    });
    if (!sender) {
      wouldSend += subscriptions.length;
      continue;
    }

    const lockAt = getVoteLockDeadline(match.matchDate);
    const ttlSeconds = Math.max(60, Math.floor((lockAt.getTime() - nowMs) / 1000));
    const gone: string[] = [];
    await Promise.all(
      subscriptions.map(async (sub) => {
        const message = reminderMessage({
          team1: match.team1,
          team2: match.team2,
          lockAt,
          nowMs,
          circles: missingByUser.get(sub.userId)!,
        });
        const outcome = await sender(sub, message, ttlSeconds);
        if (outcome === "sent") sent += 1;
        if (outcome === "gone") gone.push(sub.id);
      })
    );
    if (gone.length) {
      const { count } = await prisma.pushSubscription.deleteMany({ where: { id: { in: gone } } });
      removedSubscriptions += count;
    }
  }

  return {
    dueMatches: due.length,
    sent,
    removedSubscriptions,
    ...(sender ? {} : { wouldSend, skipped: "push not configured (VAPID keys missing)" }),
  };
}
