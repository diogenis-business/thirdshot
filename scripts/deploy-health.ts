/* eslint-disable no-console */
// Run before and after a push to main.
// It reports the latest commit on main and the deploy status of both Vercel
// projects, then checks each database for unfinished migration rows and
// advisory locks (held or waiting).
//
//   npm run deploy:health
//
// Reads DATABASE_URL, DEMO_DATABASE_URL and GH_TOKEN from .env.local or the
// environment. Extra arguments: --prod (skip demo deploy) or --demo (skip prod).
import { execFileSync } from "child_process";
import fs from "fs";
import { PrismaClient } from "@prisma/client";

const REPO = "diogenis-business/thirdshot";
const PROD_CONTEXT = "Vercel – thirdshot";
const DEMO_CONTEXT = "Vercel – thirdshot-demo";

function loadEnvLocal() {
  if (!fs.existsSync(".env.local")) return;
  for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!match || process.env[match[1]] !== undefined) continue;
    process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
  }
}

/** The build uses the direct (non-pooled) Neon host for migrations; do the same here. */
function directUrl(url: string) {
  const parsed = new URL(url);
  parsed.hostname = parsed.hostname.replace("-pooler.", ".");
  return parsed.toString();
}

function hostOf(url: string) {
  return new URL(url).hostname.replace("-pooler.", ".");
}

function fmtTime(value: string | Date | null | undefined) {
  if (!value) return "unknown time";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "unknown time";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

function git(args: string[]) {
  try {
    return execFileSync("git", args, { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

async function github<T>(path: string): Promise<T> {
  const token = process.env.GH_TOKEN;
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "thirdshot-deploy-health",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) {
    const body = (await res.text()).replace(/\s+/g, " ").slice(0, 160);
    throw new Error(`GitHub returned ${res.status}${body ? `: ${body}` : ""}`);
  }
  return (await res.json()) as T;
}

type CommitStatus = { context: string; state: string; created_at: string; target_url?: string | null };
type CommitRef = { sha: string; commit: { message: string; committer: { date: string } } };

async function checkDeploys(problems: string[], wanted: Set<string>, building: string[]) {
  console.log("Vercel deploys (latest commit on main)");
  let mainSha = "";
  let mainMessage = "";
  try {
    const commit = await github<CommitRef>(`/repos/${REPO}/commits/main`);
    mainSha = commit.sha;
    mainMessage = commit.commit.message.split("\n")[0];
    console.log(`  main: ${commit.sha.slice(0, 7)}  ${fmtTime(commit.commit.committer.date)}  ${mainMessage}`);
  } catch (error) {
    problems.push(`could not read main from GitHub (${error instanceof Error ? error.message : error})`);
    console.log(`  main: could not read from GitHub — ${error instanceof Error ? error.message : error}`);
    return;
  }

  const rollup = await github<{ state: string; total_count: number; statuses: CommitStatus[] }>(
    `/repos/${REPO}/commits/${mainSha}/status`,
  ).catch((error) => {
    problems.push(`could not read deploy statuses (${error instanceof Error ? error.message : error})`);
    console.log(`  deploy status: could not read — ${error instanceof Error ? error.message : error}`);
    return null;
  });
  if (rollup) {
    for (const [context, label] of [
      [PROD_CONTEXT, "ThirdShot (prod)"],
      [DEMO_CONTEXT, "ThirdShot demo "],
    ] as const) {
      if (!wanted.has(context)) continue;
      const status = rollup.statuses.find((s) => s.context === context);
      if (!status) {
        console.log(`  ${label}: no deploy status yet for this commit`);
        problems.push(`${label.trim()}: no deploy status for ${mainSha.slice(0, 7)} yet`);
        continue;
      }
      const state = status.state === "success" ? "success" : status.state === "pending" ? "building" : status.state;
      console.log(`  ${label}: ${state.padEnd(8)} ${fmtTime(status.created_at)}  ${status.target_url ?? ""}`.trimEnd());
      if (status.state === "failure" || status.state === "error") {
        problems.push(`${label.trim()}: latest deploy ${status.state} (${mainSha.slice(0, 7)})`);
      }
      if (status.state === "pending") building.push(label.trim());
    }
  }

  const localHead = git(["rev-parse", "HEAD"]);
  if (!localHead) {
    console.log("  local HEAD: unknown (not a git shell?)");
    return;
  }
  if (localHead === mainSha) {
    console.log(`  local HEAD = main (${localHead.slice(0, 7)})`);
  } else {
    const ahead = git(["log", "--oneline", `${mainSha}..HEAD`]);
    const aheadCount = ahead ? ahead.split("\n").length : 0;
    console.log(`  local HEAD is ${localHead.slice(0, 7)} (${aheadCount} commit${aheadCount === 1 ? "" : "s"} not on main yet)`);
    if (ahead) {
      for (const line of ahead.split("\n").slice(0, 10)) console.log(`    ${line}`);
    }
  }
}

type UnfinishedRow = { migration_name: string; started_at: Date };
type LockRow = {
  pid: number;
  granted: boolean;
  lock_key: string;
  state: string | null;
  wait_event_type: string | null;
  state_change: Date | null;
  query_start: Date | null;
  query: string | null;
};

async function checkDatabase(label: string, url: string | undefined, problems: string[]) {
  console.log("");
  if (!url) {
    console.log(`Database ${label}: skipped — no URL set`);
    problems.push(`${label} database: no URL set`);
    return;
  }
  console.log(`Database ${label} (${hostOf(url)})`);
  const prisma = new PrismaClient({ datasources: { db: { url: directUrl(url) } } });
  try {
    const unfinished = await prisma.$queryRawUnsafe<UnfinishedRow[]>(
      `SELECT migration_name, started_at
         FROM _prisma_migrations
        WHERE finished_at IS NULL AND rolled_back_at IS NULL
        ORDER BY started_at`,
    );
    if (unfinished.length === 0) {
      console.log("  unfinished migration rows: none");
    } else {
      console.log(`  unfinished migration rows: ${unfinished.length}`);
      for (const row of unfinished) console.log(`    ${row.migration_name}  started ${fmtTime(row.started_at)}`);
      problems.push(`${label} database: ${unfinished.length} unfinished migration row${unfinished.length === 1 ? "" : "s"} — resolve it before the next deploy`);
    }

    const locks = await prisma.$queryRawUnsafe<LockRow[]>(
      `SELECT l.pid,
              l.granted,
              CASE WHEN l.classid = 0 THEN l.objid::text
                   ELSE l.classid::text || '/' || l.objid::text END AS lock_key,
              a.state,
              a.wait_event_type,
              a.state_change,
              a.query_start,
              left(a.query, 100) AS query
         FROM pg_locks l
         JOIN pg_stat_activity a ON a.pid = l.pid
        WHERE l.locktype = 'advisory'
          AND a.datname = current_database()
        ORDER BY l.granted DESC, l.pid`,
    );
    const held = locks.filter((l) => l.granted);
    const waiting = locks.filter((l) => !l.granted);
    if (locks.length === 0) {
      console.log("  advisory locks: none held, none waiting");
    } else {
      for (const lock of locks) {
        const kind = lock.granted ? "held   " : "waiting";
        const since = lock.granted ? lock.state_change : lock.query_start;
        console.log(
          `  advisory lock ${kind}: key ${lock.lock_key}, pid ${lock.pid}, session ${lock.state ?? "unknown"} since ${fmtTime(since)}${lock.query ? `, query: ${lock.query.replace(/\s+/g, " ").trim()}` : ""}`,
        );
      }
      if (held.length > 0) {
        problems.push(`${label} database: ${held.length} advisory lock${held.length === 1 ? " is" : "s are"} held — a deploy migration will wait or time out`);
      }
      if (waiting.length > 0) {
        problems.push(`${label} database: ${waiting.length} session${waiting.length === 1 ? " is" : "s are"} waiting for an advisory lock`);
      }
    }
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    const lines = raw.split("\n").map((line) => line.trim()).filter(Boolean);
    const message = lines.find((line) => !line.startsWith("Invalid `prisma") && !line.startsWith("→")) || lines[0] || "could not connect";
    console.log(`  check failed: ${message}`);
    problems.push(`${label} database: check failed (${message})`);
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  loadEnvLocal();
  const wanted = new Set<string>([PROD_CONTEXT, DEMO_CONTEXT]);
  if (process.argv.includes("--prod")) wanted.delete(DEMO_CONTEXT);
  if (process.argv.includes("--demo")) wanted.delete(PROD_CONTEXT);
  const problems: string[] = [];
  const building: string[] = [];

  console.log(`ThirdShot deploy health — ${fmtTime(new Date())}`);
  console.log("");

  await checkDeploys(problems, wanted, building);

  if (wanted.has(PROD_CONTEXT)) await checkDatabase("prod", process.env.DATABASE_URL, problems);
  if (wanted.has(DEMO_CONTEXT)) await checkDatabase("demo", process.env.DEMO_DATABASE_URL, problems);

  console.log("");
  if (problems.length === 0 && building.length > 0) {
    console.log(`Result: STILL BUILDING — ${building.join(", ")} not done yet. Run this again in a minute.`);
  } else if (problems.length === 0) {
    console.log("Result: OK");
  } else {
    console.log(`Result: ATTENTION NEEDED (${problems.length})`);
    for (const problem of problems) console.log(`  - ${problem}`);
    if (building.length > 0) console.log(`  Still building: ${building.join(", ")}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("Deploy health check failed to run.");
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
