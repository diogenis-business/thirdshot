import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

// Avatar storage. When the S3_* variables are set, files go to S3-compatible object
// storage (Cloudflare R2, Supabase Storage, AWS S3, ...). Otherwise they go to
// public/uploads/avatars on the local disk, which is fine for local development only.

const LOCAL_PREFIX = "/uploads/avatars/";
const LOCAL_CLUB_PREFIX = "/uploads/clubs/";

function env(name: string) {
  return (process.env[name] || "").trim();
}

function publicBase() {
  return env("S3_PUBLIC_URL").replace(/\/+$/, "");
}

export const AVATAR_NOT_CONFIGURED_MESSAGE = "Photo uploads are not set up on this site yet. Please contact the site admin.";

export function avatarStorageMode(): "s3" | "local" {
  const required = ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_PUBLIC_URL"];
  return required.every((name) => env(name)) ? "s3" : "local";
}

// Vercel servers cannot keep files on disk. Without S3 settings, uploads are blocked there
// instead of failing on a read-only disk. The local disk fallback stays for local development.
export function avatarUploadsAvailable(): boolean {
  return avatarStorageMode() === "s3" || env("VERCEL") !== "1";
}

function s3Client() {
  const rawEndpoint = env("S3_ENDPOINT");
  // The endpoint must not include the bucket name; keep only the host part.
  let endpoint = rawEndpoint;
  if (rawEndpoint) {
    try {
      const parsed = new URL(rawEndpoint);
      endpoint = `${parsed.protocol}//${parsed.host}`;
    } catch {
      // Keep the raw value so the request fails with a clear storage error.
    }
  }
  return new S3Client({
    region: env("S3_REGION") || "auto",
    endpoint: endpoint || undefined,
    forcePathStyle: Boolean(endpoint),
    credentials: {
      accessKeyId: env("S3_ACCESS_KEY_ID"),
      secretAccessKey: env("S3_SECRET_ACCESS_KEY"),
    },
  });
}

/** Store an avatar file and return the URL to save on the player profile. */
export async function saveAvatar(input: { userId: string; ext: string; contentType: string; data: Buffer }): Promise<string> {
  const filename = `${input.userId.slice(0, 8)}-${randomUUID().slice(0, 8)}.${input.ext}`;

  if (avatarStorageMode() === "s3") {
    const key = `avatars/${filename}`;
    await s3Client().send(
      new PutObjectCommand({
        Bucket: env("S3_BUCKET"),
        Key: key,
        Body: input.data,
        ContentType: input.contentType,
        CacheControl: "public, max-age=31536000, immutable",
      }),
    );
    return `${publicBase()}/${key}`;
  }

  if (!avatarUploadsAvailable()) throw new Error("Avatar storage is not configured on this deployment.");

  const dir = path.join(process.cwd(), "public", "uploads", "avatars");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, filename), input.data);
  return `${LOCAL_PREFIX}${filename}`;
}

/** Store a club gallery photo and return the URL to save on the club. */
export async function saveClubPhoto(input: { clubId: string; ext: string; contentType: string; data: Buffer }): Promise<string> {
  const filename = `${input.clubId.slice(0, 8)}-${randomUUID().slice(0, 8)}.${input.ext}`;

  if (avatarStorageMode() === "s3") {
    const key = `club-photos/${filename}`;
    await s3Client().send(
      new PutObjectCommand({
        Bucket: env("S3_BUCKET"),
        Key: key,
        Body: input.data,
        ContentType: input.contentType,
        CacheControl: "public, max-age=31536000, immutable",
      }),
    );
    return `${publicBase()}/${key}`;
  }

  if (!avatarUploadsAvailable()) throw new Error("Club photo storage is not configured on this deployment.");

  const dir = path.join(process.cwd(), "public", "uploads", "clubs");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, filename), input.data);
  return `${LOCAL_CLUB_PREFIX}${filename}`;
}

/** Club photo uploads use the same storage settings as avatar uploads. */
export function clubPhotoUploadsAvailable(): boolean {
  return avatarUploadsAvailable();
}

/** Delete a club gallery photo file. Missing files are ignored. */
export async function deleteClubPhoto(photoUrl: string | null | undefined): Promise<void> {
  if (!photoUrl) return;

  const base = publicBase();
  if (base && photoUrl.startsWith(`${base}/club-photos/`) && avatarStorageMode() === "s3") {
    try {
      await s3Client().send(
        new DeleteObjectCommand({
          Bucket: env("S3_BUCKET"),
          Key: photoUrl.slice(base.length + 1),
        }),
      );
    } catch {
      // Object already gone or storage is unreachable; nothing else to clean up.
    }
    return;
  }

  if (!photoUrl.startsWith(LOCAL_CLUB_PREFIX)) return;
  const file = path.basename(photoUrl);
  try {
    await unlink(path.join(process.cwd(), "public", "uploads", "clubs", file));
  } catch {
    // File already gone; nothing else to clean up.
  }
}

/** Delete an old avatar file. Missing files are ignored. */
export async function deleteAvatar(avatarUrl: string | null | undefined): Promise<void> {
  if (!avatarUrl) return;

  const base = publicBase();
  if (base && avatarUrl.startsWith(`${base}/`) && avatarStorageMode() === "s3") {
    try {
      await s3Client().send(
        new DeleteObjectCommand({
          Bucket: env("S3_BUCKET"),
          Key: avatarUrl.slice(base.length + 1),
        }),
      );
    } catch {
      // Object already gone or storage is unreachable; nothing else to clean up.
    }
    return;
  }

  if (!avatarUrl.startsWith(LOCAL_PREFIX)) return;
  const file = path.basename(avatarUrl);
  try {
    await unlink(path.join(process.cwd(), "public", "uploads", "avatars", file));
  } catch {
    // File already gone; nothing else to clean up.
  }
}
