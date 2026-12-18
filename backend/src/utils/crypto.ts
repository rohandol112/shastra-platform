import crypto from 'crypto';
import { env } from '../config/env';
import { logger } from './logger';

/**
 * Authenticated encryption for secrets held at rest.
 *
 * The Google refresh token is the crown jewel of this system: it grants
 * long-lived read access to a real person's entire mailbox and cannot be
 * invalidated by rotating anything on our side. Stored as plaintext `text`, a
 * single database dump — a backup, a snapshot, a leaked read-replica — hands
 * that access to whoever holds the file, permanently and silently.
 *
 * AES-256-GCM rather than CBC: it authenticates as well as encrypts, so a
 * tampered ciphertext fails loudly instead of decrypting to garbage that then
 * gets sent to Google as a token.
 */

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;      // 96 bits, the size GCM is defined for
const TAG_BYTES = 16;
const PREFIX = 'v1:';     // lets a future scheme coexist during migration

let cachedKey: Buffer | null = null;
let cachedLegacyKey: Buffer | null = null;

/** Normalise a configured secret to exactly 32 bytes. */
function toKey(secret: string): Buffer {
  return /^[0-9a-f]{64}$/i.test(secret)
    ? Buffer.from(secret, 'hex')
    : crypto.createHash('sha256').update(secret).digest();
}

/**
 * The key used before TOKEN_ENCRYPTION_KEY was configured.
 *
 * Rows encrypted under it must stay readable after the explicit key is
 * introduced, otherwise setting the variable would silently invalidate every
 * stored token and force every user to reconnect. Decryption falls back to this;
 * encryption never uses it, so data migrates forward on each write.
 */
function getLegacyKey(): Buffer {
  if (!cachedLegacyKey) {
    cachedLegacyKey = crypto.createHash('sha256').update(`gmail-token-key:${env.jwtSecret}`).digest();
  }
  return cachedLegacyKey;
}

/**
 * 32-byte key from TOKEN_ENCRYPTION_KEY, else derived from JWT_SECRET.
 *
 * The derivation fallback exists so an already-running deployment keeps working
 * when this ships — but it ties token secrecy to the JWT secret, so rotating
 * JWT_SECRET would strand every stored token. Set TOKEN_ENCRYPTION_KEY.
 */
function getKey(): Buffer {
  if (cachedKey) return cachedKey;

  const configured = process.env.TOKEN_ENCRYPTION_KEY?.trim();

  if (configured) {
    // Accept 64 hex chars (preferred) or any passphrase, normalised to 32 bytes.
    cachedKey = toKey(configured);
    return cachedKey;
  }

  if (env.isProduction) {
    logger.warn(
      'TOKEN_ENCRYPTION_KEY is not set — deriving the token key from JWT_SECRET. ' +
        'Rotating JWT_SECRET will make every stored Google token undecryptable. ' +
        'Generate one with: openssl rand -hex 32'
    );
  }

  cachedKey = crypto.createHash('sha256').update(`gmail-token-key:${env.jwtSecret}`).digest();
  return cachedKey;
}

/** True if the value is already ciphertext produced by this module. */
export function isEncrypted(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

/** Encrypt a secret. Returns `v1:<iv>:<tag>:<ciphertext>`, all base64url. */
export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [
    PREFIX.slice(0, -1),
    iv.toString('base64url'),
    tag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join(':');
}

/**
 * Decrypt a value produced by encryptSecret.
 *
 * Values without the version prefix are returned unchanged: rows written before
 * this module existed are still plaintext, and must keep working until the
 * backfill migration has re-encrypted them.
 */
export function decryptSecret(value: string): string {
  if (!isEncrypted(value)) return value;

  const parts = value.split(':');
  if (parts.length !== 4) {
    throw new Error('Malformed encrypted value');
  }

  const [, ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const data = Buffer.from(dataB64, 'base64url');

  const attempt = (key: Buffer): string => {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  };

  try {
    return attempt(getKey());
  } catch (err) {
    // GCM authentication failed under the current key. Before giving up, try the
    // pre-rotation key: this is exactly what a row written before
    // TOKEN_ENCRYPTION_KEY was set looks like. Without this, introducing the
    // variable would invalidate every existing token at once.
    const legacy = getLegacyKey();
    if (!legacy.equals(getKey())) {
      return attempt(legacy);
    }
    throw err;
  }
}

/** Encrypt only if not already encrypted — safe to call repeatedly. */
export function ensureEncrypted(value: string | null): string | null {
  if (value === null || value === '') return value;
  return isEncrypted(value) ? value : encryptSecret(value);
}

/** Decrypt defensively: a broken row must not take down the whole sync. */
export function tryDecrypt(value: string | null): string | null {
  if (value === null) return null;
  try {
    return decryptSecret(value);
  } catch (err) {
    logger.error({ err: (err as Error).message }, 'Failed to decrypt stored secret');
    return null;
  }
}
