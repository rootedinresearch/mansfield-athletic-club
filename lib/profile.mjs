// Profile photo, Badass Badge and public roster helpers.
import { randomBytes } from 'node:crypto';
import { shortName } from './events-core.mjs';

export const MAX_AVATAR_BYTES = 80 * 1024;

// Accepts a data URL (jpeg, png or webp), checks the real file signature, and returns { buf, type } or null.
export function parseAvatar(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m || m[2].length > MAX_AVATAR_BYTES * 1.4) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > MAX_AVATAR_BYTES) return null;
  const sig = {
    'image/jpeg': buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
    'image/png': buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
    'image/webp': buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP',
  }[m[1]];
  return sig ? { buf, type: m[1] } : null;
}

export const newSlug = () => randomBytes(9).toString('base64url');

// What the public may see: first name + last initial, flags, and an image link. Never email, phone or ids.
export function publicMember(row) {
  return {
    name: shortName(row.full_name),
    slug: row.public_slug,
    captain: row.captain_active === true,
    badass: Boolean(row.badge_verified_at),
    photo: row.has_avatar === true,
  };
}

// Captains first, then Badass members, then A to Z.
export function sortRoster(list) {
  return [...list].sort((a, b) => (b.captain - a.captain) || (b.badass - a.badass) || a.name.localeCompare(b.name));
}
