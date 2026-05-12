import { gcm } from '@noble/ciphers/aes';
import { randomBytes } from '@noble/ciphers/webcrypto';

// Envelope encryption (tech-stack §5):
//
//   KEK (master, env)  →  wraps  →  DEK per tenant  →  wraps  →  BYO API key
//
// Format for every wrapped value: base64( nonce(12) || ciphertext || tag(16) ).
// @noble/ciphers `gcm` returns ciphertext-with-tag concatenated; we prepend the
// nonce so the consumer needs only the wrapping key to unwrap.

const NONCE_BYTES = 12;
const KEY_BYTES = 32; // AES-256

export type WrappedB64 = string;

export function loadKek(env: NodeJS.ProcessEnv = process.env): Uint8Array {
  const raw = env.MASTER_KEY;
  if (!raw) throw new Error('MASTER_KEY is not set');
  const bytes = base64ToBytes(raw);
  if (bytes.length !== KEY_BYTES) {
    throw new Error(`MASTER_KEY must decode to ${KEY_BYTES} bytes, got ${bytes.length}`);
  }
  return bytes;
}

export function generateDek(): Uint8Array {
  return randomBytes(KEY_BYTES);
}

export function wrap(plaintext: Uint8Array, wrappingKey: Uint8Array): WrappedB64 {
  assertKeyLen(wrappingKey);
  const nonce = randomBytes(NONCE_BYTES);
  const ct = gcm(wrappingKey, nonce).encrypt(plaintext);
  const out = new Uint8Array(NONCE_BYTES + ct.length);
  out.set(nonce, 0);
  out.set(ct, NONCE_BYTES);
  return bytesToBase64(out);
}

export function unwrap(wrapped: WrappedB64, wrappingKey: Uint8Array): Uint8Array {
  assertKeyLen(wrappingKey);
  const bytes = base64ToBytes(wrapped);
  if (bytes.length < NONCE_BYTES + 16) throw new Error('wrapped value too short');
  const nonce = bytes.subarray(0, NONCE_BYTES);
  const ct = bytes.subarray(NONCE_BYTES);
  return gcm(wrappingKey, nonce).decrypt(ct);
}

export function wrapString(plaintext: string, wrappingKey: Uint8Array): WrappedB64 {
  return wrap(new TextEncoder().encode(plaintext), wrappingKey);
}

export function unwrapString(wrapped: WrappedB64, wrappingKey: Uint8Array): string {
  return new TextDecoder().decode(unwrap(wrapped, wrappingKey));
}

function assertKeyLen(key: Uint8Array) {
  if (key.length !== KEY_BYTES) {
    throw new Error(`wrapping key must be ${KEY_BYTES} bytes, got ${key.length}`);
  }
}

function bytesToBase64(b: Uint8Array): string {
  return Buffer.from(b).toString('base64');
}

function base64ToBytes(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, 'base64'));
}
