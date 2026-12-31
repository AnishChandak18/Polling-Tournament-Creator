import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const runScheduledSync = vi.hoisted(() => vi.fn());
vi.mock("@/services/server/api/sync", () => ({
  runScheduledSync,
  SYNC_JOBS: ["all", "fixtures", "results", "matchday"],
}));

import { GET, POST } from "@/app/api/cron/sync/route";

const call = (handler: typeof GET, auth?: string, query = "") =>
  handler(
    new Request(`http://localhost/api/cron/sync${query}`, {
      headers: auth ? { authorization: auth } : {},
    })
  );

describe("/api/cron/sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    runScheduledSync.mockResolvedValue({ job: "all", fixtures: null, results: null });
    process.env.CRON_SECRET = "s3cret";
  });
  afterEach(() => {
    delete process.env.CRON_SECRET;
  });

  it("refuses requests without the secret", async () => {
    expect((await call(POST)).status).toBe(401);
    expect((await call(POST, "Bearer wrong")).status).toBe(401);
    expect(runScheduledSync).not.toHaveBeenCalled();
  });

  it("is disabled when CRON_SECRET is not configured", async () => {
    delete process.env.CRON_SECRET;
    expect((await call(GET, "Bearer ")).status).toBe(401);
    expect((await call(GET, "Bearer undefined")).status).toBe(401);
  });

  it("runs the requested job with the right secret (GET for Vercel, POST for GitHub)", async () => {
    expect((await call(GET, "Bearer s3cret")).status).toBe(200);
    expect(runScheduledSync).toHaveBeenLastCalledWith("all");
    expect((await call(POST, "Bearer s3cret", "?job=results")).status).toBe(200);
    expect(runScheduledSync).toHaveBeenLastCalledWith("results");
    expect((await call(POST, "Bearer s3cret", "?job=matchday")).status).toBe(200);
    expect(runScheduledSync).toHaveBeenLastCalledWith("matchday");
  });

  it("rejects an unknown job", async () => {
    expect((await call(POST, "Bearer s3cret", "?job=everything")).status).toBe(400);
  });
});
