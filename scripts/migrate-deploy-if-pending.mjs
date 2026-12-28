/* eslint-disable no-console */
// Run prisma migrate deploy only when a migration is pending.
// Used by vercel-build. It checks with `prisma migrate status` first, so a
// deploy with no pending migration does not touch the migration advisory lock.
// Always uses the direct (non-pooled) Neon host for the migration command.
import { spawnSync } from "node:child_process";

function directUrl(url) {
  const parsed = new URL(url);
  parsed.hostname = parsed.hostname.replace("-pooler.", ".");
  return parsed.toString();
}

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const env = { ...process.env, DATABASE_URL: directUrl(process.env.DATABASE_URL) };

function run(args) {
  return spawnSync("prisma", args, { env });
}

const status = run(["migrate", "status"]);
if (status.error) {
  console.error(`Could not run prisma: ${status.error.message}`);
  process.exit(1);
}

if (status.status === 0) {
  console.log("No pending migrations. Skipping prisma migrate deploy.");
  process.exit(0);
}

// Pending migrations, a failed migration, or a database problem.
// Run migrate deploy so Prisma applies pending migrations or reports the error.
console.log("Migrations need attention. Running prisma migrate deploy.");
const deploy = run(["migrate", "deploy"]);
if (deploy.error) {
  console.error(`Could not run prisma: ${deploy.error.message}`);
  process.exit(1);
}
process.exit(deploy.status ?? 1);
