import { randomBytes } from "node:crypto";

/** Length of a TV display key: 24 random bytes as base64url (letters, digits, "-" and "_"). */
export const TV_KEY_LENGTH = 32;

/**
 * New TV display key for the public read-only court board. The key is the only secret in
 * the address: long and random, so the address is hard to guess. Turning the TV display
 * off or making a new link replaces it.
 */
export function newTvKey(): string {
  return randomBytes(24).toString("base64url");
}
