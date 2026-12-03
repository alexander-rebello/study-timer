import crypto from 'node:crypto';
import { SLUG_PATTERN } from '../shared/room.ts';

// Excludes look-alike characters (0/O, 1/l/I) so slugs survive being read aloud or retyped.
const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

export function randomSlug(length = 5): string {
  let out = '';
  // Rejection sampling avoids modulo bias.
  const limit = 256 - (256 % ALPHABET.length);
  while (out.length < length) {
    for (const byte of crypto.randomBytes(length * 2)) {
      if (byte < limit && out.length < length) out += ALPHABET.charAt(byte % ALPHABET.length);
    }
  }
  return out;
}

export function isValidSlug(slug: string): boolean {
  return SLUG_PATTERN.test(slug);
}
