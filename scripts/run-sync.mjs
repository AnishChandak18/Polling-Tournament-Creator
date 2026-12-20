#!/usr/bin/env node
/**
 * Calls the running app's /api/cron/sync endpoint, the same way the schedule does.
 *
 *   npm run sync:local                 # local dev server, CRON_SECRET from .env.localdev
 *   npm run sync:local -- results      # just one job: all | results | fixtures
 *   APP_URL=https://... CRON_SECRET=... node scripts/run-sync.mjs   # any deployment
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = join(root, ".env.localdev");

function readEnv(path) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    const eq = line.indexOf("=");
    if (!line || line.startsWith("#") || eq === -1) continue;
    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

const fileEnv = readEnv(envFile);
const appUrl = (process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, "");
const secret = process.env.CRON_SECRET || fileEnv.CRON_SECRET;
const job = process.argv[2] || "all";

if (!secret) {
  console.error("✖ No CRON_SECRET (set it in the environment or .env.localdev).");
  process.exit(1);
}

const res = await fetch(`${appUrl}/api/cron/sync?job=${encodeURIComponent(job)}`, {
  method: "POST",
  headers: { Authorization: `Bearer ${secret}` },
}).catch((err) => {
  console.error(`✖ Could not reach ${appUrl}: ${err.message}. Is the app running?`);
  process.exit(1);
});
const body = await res.text();
console.log(`${res.status} ${body}`);
process.exit(res.ok ? 0 : 1);
