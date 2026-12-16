// WinZip AES ("AE-1"/"AE-2") encrypted ZIP entries — what 7-Zip, WinZip, macOS
// and GNOME/Nautilus produce when you password-protect a ZIP today (compression
// method 99 + a 0x9901 extra field).
//
// The content cipher is AES, which we don't try to break. But the *password*
// key-derivation is PBKDF2-HMAC-SHA1 with only **1000** iterations — far weaker
// than modern Office — so weak/common passwords are recoverable by dictionary
// search, and quickly.
//
// Per the AE spec, PBKDF2(password, salt, 1000, 2*keyLen + 2) yields:
//   [0 .. keyLen)          AES key (not needed for password recovery)
//   [keyLen .. 2*keyLen)   HMAC-SHA1 authentication key
//   [2*keyLen .. +2)       a 2-byte "password verification value"
// A guess is screened by matching those 2 bytes (cheap: one PBKDF2 block), then
// confirmed for certain via the entry's HMAC-SHA1 authentication code so we never
// report a wrong password.

import { sha1 } from "./sha1.js";

const BLOCK = 64;     // SHA-1 block size
const HASHLEN = 20;   // SHA-1 output

function concat(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0); out.set(b, a.length);
  return out;
}
function latin1Bytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
  return out;
}

function hmacSha1(key, msg) {
  if (key.length > BLOCK) key = sha1(key);
  const k = new Uint8Array(BLOCK);
  k.set(key);
  const ipad = new Uint8Array(BLOCK + msg.length);
  const opad = new Uint8Array(BLOCK + HASHLEN);
  for (let i = 0; i < BLOCK; i++) { ipad[i] = k[i] ^ 0x36; opad[i] = k[i] ^ 0x5c; }
  ipad.set(msg, BLOCK);
  const inner = sha1(ipad);
  opad.set(inner, BLOCK);
  return sha1(opad);
}

// One PBKDF2-HMAC-SHA1 block (1-based index), 20 bytes.
function pbkdf2Block(pw, salt, iters, index) {
  const first = new Uint8Array(salt.length + 4);
  first.set(salt, 0);
  first[salt.length] = (index >>> 24) & 0xff;
  first[salt.length + 1] = (index >>> 16) & 0xff;
  first[salt.length + 2] = (index >>> 8) & 0xff;
  first[salt.length + 3] = index & 0xff;
  let u = hmacSha1(pw, first);
  const t = u.slice();
  for (let j = 1; j < iters; j++) {
    u = hmacSha1(pw, u);
    for (let k = 0; k < HASHLEN; k++) t[k] ^= u[k];
  }
  return t;
}
// Full PBKDF2-HMAC-SHA1 to dkLen bytes.
export function pbkdf2Sha1(pw, salt, iters, dkLen) {
  const blocks = Math.ceil(dkLen / HASHLEN);
  const out = new Uint8Array(blocks * HASHLEN);
  for (let i = 1; i <= blocks; i++) out.set(pbkdf2Block(pw, salt, iters, i), (i - 1) * HASHLEN);
  return out.subarray(0, dkLen);
}

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

// strength byte -> {keyBytes, saltBytes}
function strengthInfo(s) {
  if (s === 1) return { keyBytes: 16, saltBytes: 8 };
  if (s === 2) return { keyBytes: 24, saltBytes: 12 };
  if (s === 3) return { keyBytes: 32, saltBytes: 16 };
  return null;
}

// Find the AES (0x9901) extra field within an extra-field blob; returns strength.
function readAesStrength(bytes, start, len) {
  let p = start;
  const end = start + len;
  while (p + 4 <= end) {
    const id = u16(bytes, p), sz = u16(bytes, p + 2);
    if (id === 0x9901 && p + 4 + 5 <= end) return bytes[p + 4 + 4]; // version(2)+vendor(2)+strength(1)
    p += 4 + sz;
  }
  return 0;
}

// Parse a ZIP and gather WinZip-AES entries. Uses the central directory for
// authoritative compressed sizes (local headers may be zeroed when streamed),
// and the local header for the 0x9901 extra field + data offset.
export function parseZipAes(bytes) {
  const found = [];
  let sawAes = false;

  const readLocal = (lho, csizeHint) => {
    if (lho + 30 > bytes.length || u32(bytes, lho) !== 0x04034b50) return null;
    if (u16(bytes, lho + 8) !== 99) return null;
    const fnl = u16(bytes, lho + 26), efl = u16(bytes, lho + 28);
    const extraStart = lho + 30 + fnl;
    const strength = readAesStrength(bytes, extraStart, efl);
    const si = strengthInfo(strength);
    if (!si) return null;
    const dataOff = extraStart + efl;
    let csize = csizeHint || u32(bytes, lho + 18);
    if (!csize) return null;
    const total = si.saltBytes + 2 + 10; // salt + verifier + auth code (min)
    if (csize < total || dataOff + csize > bytes.length) return null;
    const salt = bytes.slice(dataOff, dataOff + si.saltBytes);
    const verifier = bytes.slice(dataOff + si.saltBytes, dataOff + si.saltBytes + 2);
    const cipherStart = dataOff + si.saltBytes + 2;
    const cipherLen = csize - si.saltBytes - 2 - 10;
    const ciphertext = bytes.slice(cipherStart, cipherStart + cipherLen);
    const authCode = bytes.slice(cipherStart + cipherLen, cipherStart + cipherLen + 10);
    return { keyBytes: si.keyBytes, saltBytes: si.saltBytes, salt, verifier, ciphertext, authCode, csize };
  };

  // Prefer central directory (has real sizes).
  const minPos = Math.max(0, bytes.length - 22 - 65536);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= minPos; i--) { if (u32(bytes, i) === 0x06054b50) { eocd = i; break; } }
  if (eocd >= 0) {
    const count = u16(bytes, eocd + 10);
    let p = u32(bytes, eocd + 16);
    for (let n = 0; n < count && p + 46 <= bytes.length; n++) {
      if (u32(bytes, p) !== 0x02014b50) break;
      const method = u16(bytes, p + 10), csize = u32(bytes, p + 20);
      const fnl = u16(bytes, p + 28), efl = u16(bytes, p + 30), cml = u16(bytes, p + 32);
      const lho = u32(bytes, p + 42);
      if (method === 99) { sawAes = true; const e = readLocal(lho, csize); if (e) found.push(e); }
      p += 46 + fnl + efl + cml;
    }
  }
  // Fallback: scan local headers.
  if (!found.length) {
    for (let i = 0; i + 30 < bytes.length; i++) {
      if (u32(bytes, i) === 0x04034b50 && u16(bytes, i + 8) === 99) {
        sawAes = true;
        const e = readLocal(i, 0);
        if (e) found.push(e);
      }
    }
  }

  if (!found.length) return { supported: false, sawAes };
  found.sort((a, b) => a.ciphertext.length - b.ciphertext.length);
  const primary = found[0];
  return {
    supported: true, sawAes: true,
    keyBits: primary.keyBytes * 8,
    scheme: `AES-${primary.keyBytes * 8} (WinZip, PBKDF2\u00d71000)`,
    params: {
      keyBytes: primary.keyBytes, salt: primary.salt, verifier: primary.verifier,
      ciphertext: primary.ciphertext, authCode: primary.authCode,
    },
  };
}

// Build a synchronous verifier(password) -> bool for a WinZip-AES entry.
export function makeZipAesVerifier(p) {
  const { keyBytes, salt, verifier, ciphertext, authCode } = p;
  const iters = 1000;
  const vOffset = 2 * keyBytes;                 // byte offset of the verification value
  const vBlock = Math.floor(vOffset / HASHLEN) + 1;
  const vIn = vOffset - (vBlock - 1) * HASHLEN;  // offset within that PBKDF2 block

  return (password) => {
    const pw = latin1Bytes(password);
    // Cheap screen: just the PBKDF2 block holding the 2-byte verification value.
    const blk = pbkdf2Block(pw, salt, iters, vBlock);
    if (blk[vIn] !== verifier[0] || blk[vIn + 1] !== verifier[1]) return false;

    // Confirm for certain with the entry's HMAC-SHA1 authentication code.
    const dk = pbkdf2Sha1(pw, salt, iters, 2 * keyBytes + 2);
    const authKey = dk.subarray(keyBytes, 2 * keyBytes);
    const mac = hmacSha1(authKey, ciphertext);
    for (let i = 0; i < 10; i++) if (mac[i] !== authCode[i]) return false;
    return true;
  };
}
