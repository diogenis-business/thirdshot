/* eslint-disable no-console */
// Creates one real platform admin account. Does not touch any other data.
// Usage:
//   ADMIN_EMAIL="you@example.com" ADMIN_PASSWORD="a-strong-password" ADMIN_NAME="Your Name" npm run admin:create
// Optional: ADMIN_USERNAME="yourname" (default: taken from the email).
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/db";

function fail(message: string): never {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24) || "admin";
}

async function main() {
  const email = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? "";
  const name = (process.env.ADMIN_NAME ?? "").trim().replace(/\s+/g, " ");

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail('Set ADMIN_EMAIL to a valid email, for example ADMIN_EMAIL="you@club.com".');
  }
  if (password.length < 8 || password.length > 100) {
    fail("Set ADMIN_PASSWORD to a password with 8 to 100 characters.");
  }
  if (!name) {
    fail('Set ADMIN_NAME, for example ADMIN_NAME="Jordan Blake".');
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    fail(`An account with the email ${email} already exists. Use another email, or sign in with that account.`);
  }

  const demoUsers = await prisma.user.count({ where: { email: { endsWith: "@thirdshot.app" } } });
  if (demoUsers > 0) {
    console.warn(`Warning: this database contains ${demoUsers} sample @thirdshot.app accounts. It looks like a demo database.`);
  }

  const nameParts = name.split(" ");
  const firstName = nameParts[0];
  const lastName = nameParts.slice(1).join(" ") || "Admin";

  let username = slugify(process.env.ADMIN_USERNAME || email.split("@")[0]);
  while (await prisma.user.findUnique({ where: { username } })) {
    username = `${slugify(process.env.ADMIN_USERNAME || email.split("@")[0])}${Math.floor(100 + Math.random() * 900)}`;
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      email,
      username,
      firstName,
      lastName,
      passwordHash,
      role: "PLATFORM_ADMIN",
      isActive: true,
      profile: {
        create: {
          headline: "Platform administrator.",
        },
      },
    },
  });

  console.log(`Admin account created: ${user.email} (username: ${user.username}, name: ${firstName} ${lastName}).`);
  console.log("Sign in at /login with this email and the password you set.");
}

main()
  .catch((error) => {
    console.error("Could not create the admin account.");
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
