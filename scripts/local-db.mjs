#!/usr/bin/env node
/**
 * Local development database helper. Always reads .env.localdev and REFUSES to run unless
 * DATABASE_URL and DIRECT_URL point at this machine, so it can never reset or seed Supabase.
 *
 *   node --import tsx scripts/local-db.mjs push    # create/update tables from prisma/schema.prisma
 *   node --import tsx scripts/local-db.mjs seed    # empty the app tables and load seed data
 *   node --import tsx scripts/local-db.mjs reset   # push, then seed (the usual "fresh data" command)
 *
 * For a completely empty database (e.g. after a schema change push can't apply),
 * delete the Docker volume: npm run db:local:wipe, then db:local:up and db:local:reset.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENV_FILE = join(root, ".env.localdev");
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function readEnvFile(path) {
  const out = {};
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    let value = line.slice(eq + 1).trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    out[line.slice(0, eq).trim()] = value;
  }
  return out;
}

function assertLocal(name, url) {
  let host = null;
  try {
    host = new URL(url).hostname;
  } catch {
    // fall through
  }
  if (!host || !LOCAL_HOSTS.has(host)) {
    console.error(`✖ ${name} in .env.localdev must point at localhost (got host: ${host ?? "invalid URL"}). Refusing to continue.`);
    process.exit(1);
  }
}

const command = process.argv[2];
if (!["push", "seed", "reset"].includes(command)) {
  console.error("Usage: node --import tsx scripts/local-db.mjs <push|seed|reset>");
  process.exit(1);
}
if (!existsSync(ENV_FILE)) {
  console.error("✖ .env.localdev not found at the repo root.");
  process.exit(1);
}

const fileEnv = readEnvFile(ENV_FILE);
assertLocal("DATABASE_URL", fileEnv.DATABASE_URL);
assertLocal("DIRECT_URL", fileEnv.DIRECT_URL);
// The file wins over anything exported in the shell (e.g. a Supabase DATABASE_URL).
Object.assign(process.env, fileEnv);

function prisma(args) {
  const result = spawnSync("npx", ["prisma", ...args], { cwd: root, stdio: "inherit", env: process.env });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

async function seed() {
  const { PrismaClient } = await import("@prisma/client");
  const { seedLocal } = await import("../prisma/seed-local.mjs");
  const client = new PrismaClient();
  try {
    const summary = await seedLocal(client);
    console.log(
      `✔ Seeded local DB: ${summary.users} users, ${summary.circles} circles, ${summary.matches} shared matches, ${summary.votes} votes.`
    );
  } finally {
    await client.$disconnect();
  }
}

const host = new URL(fileEnv.DATABASE_URL);
console.log(`→ Local database ${host.hostname}:${host.port || 5432}${host.pathname}`);

if (command === "push") {
  prisma(["db", "push", "--skip-generate"]);
} else if (command === "seed") {
  await seed();
} else {
  prisma(["db", "push", "--skip-generate"]);
  await seed();
}
