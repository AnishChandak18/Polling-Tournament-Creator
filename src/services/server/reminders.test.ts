import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  match: { findMany: vi.fn(), updateMany: vi.fn() },
  tournament: { findMany: vi.fn() },
  pushSubscription: { findMany: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import { getPushConfig, reminderMessage, sendPickReminders, type PushSender } from "@/services/server/reminders";

const NOW = Date.parse("2027-04-10T12:20:00Z");
const MIN = 60_000;
const match = { id: "m1", season: "2027", matchDate: new Date(NOW + 100 * MIN), team1: "CSK", team2: "MI" };
const config = { publicKey: "pub", privateKey: "priv", subject: "mailto:x@example.com" };
const sub = (id: string, userId: string) => ({ id, userId, endpoint: `https://push.example/${id}`, p256dh: "k", auth: "a" });

describe("sendPickReminders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.match.findMany.mockResolvedValue([match]);
    prismaMock.match.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.pushSubscription.deleteMany.mockImplementation(async ({ where }) => ({ count: where.id.in.length }));
    prismaMock.tournament.findMany.mockResolvedValue([
      { id: "office", name: "Office League", members: [{ userId: "anish" }, { userId: "priya" }], votes: [{ userId: "priya" }] },
      { id: "family", name: "Family Circle", members: [{ userId: "anish" }, { userId: "priya" }], votes: [] },
    ]);
    prismaMock.pushSubscription.findMany.mockResolvedValue([sub("s1", "anish"), sub("s2", "priya"), sub("s3", "anish")]);
  });

  it("looks for matches whose voting locks within the next 75 minutes and hasn't been reminded", async () => {
    await sendPickReminders(NOW, { config: null });
    const where = prismaMock.match.findMany.mock.calls[0][0].where;
    expect(where.status).toBe("UPCOMING");
    expect(where.reminderSentAt).toBeNull();
    expect(where.matchDate.gt.getTime()).toBe(NOW + 30 * MIN);
    expect(where.matchDate.lte.getTime()).toBe(NOW + 105 * MIN);
  });

  it("reminds each device of players missing a pick, naming the circles, and expires at the lock", async () => {
    const sender = vi.fn<PushSender>(async () => "sent");
    const out = await sendPickReminders(NOW, { config, sender });

    expect(prismaMock.match.updateMany).toHaveBeenCalledWith({
      where: { id: "m1", reminderSentAt: null },
      data: { reminderSentAt: new Date(NOW) },
    });
    expect(sender).toHaveBeenCalledTimes(3);
    const byEndpoint = Object.fromEntries(sender.mock.calls.map(([t, msg, ttl]) => [t.id, { msg, ttl }]));
    expect(byEndpoint.s1.msg).toMatchObject({
      title: "CSK vs MI: picks lock in 70 min",
      body: "You haven't picked in Office League and 1 more yet.",
      url: "/tournaments/office/vote",
    });
    expect(byEndpoint.s2.msg.body).toBe("You haven't picked in Family Circle yet.");
    expect(byEndpoint.s2.ttl).toBe(70 * 60);
    expect(out).toMatchObject({ dueMatches: 1, sent: 3, removedSubscriptions: 0 });
  });

  it("asks only about players with notifications on who haven't picked", async () => {
    prismaMock.tournament.findMany.mockResolvedValue([
      { id: "office", name: "Office League", members: [{ userId: "anish" }], votes: [{ userId: "anish" }] },
    ]);
    const sender = vi.fn();
    const out = await sendPickReminders(NOW, { config, sender });
    expect(prismaMock.tournament.findMany.mock.calls[0][0].select.members.where).toEqual({
      user: { pushSubscriptions: { some: {} } },
    });
    expect(prismaMock.pushSubscription.findMany).not.toHaveBeenCalled();
    expect(sender).not.toHaveBeenCalled();
    expect(out.sent).toBe(0);
  });

  it("removes subscriptions the browser has dropped", async () => {
    const sender = vi.fn(async (t: { id: string }) => (t.id === "s3" ? ("gone" as const) : ("sent" as const)));
    const out = await sendPickReminders(NOW, { config, sender });
    expect(prismaMock.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["s3"] } } });
    expect(out).toMatchObject({ sent: 2, removedSubscriptions: 1 });
  });

  it("doesn't send twice when another run already claimed the match", async () => {
    prismaMock.match.updateMany.mockResolvedValue({ count: 0 });
    const sender = vi.fn();
    await sendPickReminders(NOW, { config, sender });
    expect(sender).not.toHaveBeenCalled();
  });

  it("without VAPID keys it only counts, and doesn't mark the match as reminded", async () => {
    const out = await sendPickReminders(NOW, { config: null });
    expect(prismaMock.match.updateMany).not.toHaveBeenCalled();
    expect(out).toMatchObject({ sent: 0, wouldSend: 3, skipped: expect.stringContaining("VAPID") });
  });
});

describe("push config and message", () => {
  it("needs all three VAPID settings", () => {
    expect(getPushConfig({ NEXT_PUBLIC_VAPID_PUBLIC_KEY: "a", VAPID_PRIVATE_KEY: "b" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(
      getPushConfig({ NEXT_PUBLIC_VAPID_PUBLIC_KEY: "a", VAPID_PRIVATE_KEY: "b", VAPID_SUBJECT: "mailto:c" } as unknown as NodeJS.ProcessEnv)
    ).toEqual({ publicKey: "a", privateKey: "b", subject: "mailto:c" });
  });

  it("never says less than 1 minute", () => {
    const msg = reminderMessage({ team1: "A", team2: "B", lockAt: new Date(NOW), nowMs: NOW, circles: [{ id: "c", name: "C" }] });
    expect(msg.title).toBe("A vs B: picks lock in 1 min");
  });
});
