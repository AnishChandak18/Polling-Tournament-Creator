import { describe, expect, it } from "vitest";
import { isLocalDatabaseUrl, isLocalDevMode } from "@/lib/local-dev";

const LOCAL_DB = "postgresql://stadium:stadium@localhost:54329/stadium_pulse_local";
const SUPABASE_DB = "postgresql://postgres.abc:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres";

describe("isLocalDevMode", () => {
  it("is on in development with the flag and a local database", () => {
    expect(isLocalDevMode({ NODE_ENV: "development", LOCAL_DEV_MODE: "1", DATABASE_URL: LOCAL_DB })).toBe(true);
  });

  it("is never on in production, even with the flag and a local database", () => {
    expect(isLocalDevMode({ NODE_ENV: "production", LOCAL_DEV_MODE: "1", DATABASE_URL: LOCAL_DB })).toBe(false);
  });

  it("is off when the database is not on this machine (e.g. Supabase)", () => {
    expect(isLocalDevMode({ NODE_ENV: "development", LOCAL_DEV_MODE: "1", DATABASE_URL: SUPABASE_DB })).toBe(false);
  });

  it("is off without the flag", () => {
    expect(isLocalDevMode({ NODE_ENV: "development", DATABASE_URL: LOCAL_DB })).toBe(false);
    expect(isLocalDevMode({ NODE_ENV: "development", LOCAL_DEV_MODE: "true", DATABASE_URL: LOCAL_DB })).toBe(false);
  });
});

describe("isLocalDatabaseUrl", () => {
  it("accepts only loopback hosts", () => {
    expect(isLocalDatabaseUrl("postgresql://u:p@127.0.0.1:5432/db")).toBe(true);
    expect(isLocalDatabaseUrl("postgresql://u:p@[::1]:5432/db")).toBe(true);
    expect(isLocalDatabaseUrl("postgresql://u:p@localhost.evil.com:5432/db")).toBe(false);
    expect(isLocalDatabaseUrl(SUPABASE_DB)).toBe(false);
    expect(isLocalDatabaseUrl(undefined)).toBe(false);
    expect(isLocalDatabaseUrl("not a url")).toBe(false);
  });
});
