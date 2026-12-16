// Legacy ZIP "ZipCrypto" (traditional PKWARE) encryption. It is weak by modern
// standards: a per-entry 12-byte encryption header is stream-encrypted with keys
// derived directly from the password, so a forgotten password can be recovered
// by dictionary/brute search.
//
// A candidate is first screened cheaply: decrypt the 12-byte header and compare
// its final byte to the entry's known check byte (high byte of the CRC-32, or of
// the DOS mod-time for streamed entries). That alone is only 1-in-256 reliable,
// so a passing candidate is confirmed for real by decrypting the whole entry,
// inflating it, and checking the CRC-32 of the result against the stored value.

import { inflateRaw } from "./inflate.js";

// CRC-32 table (also used by the PKWARE key schedule).
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32step = (crc, b) => ((crc >>> 8) ^ CRC[(crc ^ b) & 0xff]) >>> 0;
function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crc32step(c, data[i]);
  return (c ^ 0xffffffff) >>> 0;
}
// 32-bit unsigned multiply (mod 2^32).
function mul32(a, b) {
  const al = a & 0xffff, ah = a >>> 16;
  return (((al * b) >>> 0) + (((ah * b) & 0xffff) << 16)) >>> 0;
}

function latin1Bytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
  return out;
}

// PKWARE key schedule. State = [key0, key1, key2].
function initKeys(pwBytes) {
  const st = [0x12345678, 0x23456789, 0x34567890];
  for (let i = 0; i < pwBytes.length; i++) updateKeys(st, pwBytes[i]);
  return st;
}
function updateKeys(st, b) {
  st[0] = crc32step(st[0], b);
  st[1] = (st[1] + (st[0] & 0xff)) >>> 0;
  st[1] = (mul32(st[1], 134775813) + 1) >>> 0;
  st[2] = crc32step(st[2], (st[1] >>> 24) & 0xff);
}
function decryptByte(st, c) {
  const temp = (st[2] | 2) & 0xffff;
  const plain = (c ^ (((temp * (temp ^ 1)) >>> 8) & 0xff)) & 0xff;
  updateKeys(st, plain);
  return plain;
}

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

// Parse a ZIP and gather its encrypted ZipCrypto entries. Returns a descriptor
// (with a small set of entries + the smallest one chosen for CRC confirmation),
// or null if there are no recoverable ZipCrypto entries.
export function parseZipCrypto(bytes) {
  const raw = [];

  // Prefer the central directory (authoritative CRC + sizes).
  let eocd = -1;
  const minPos = Math.max(0, bytes.length - 22 - 65536);
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd >= 0) {
    const count = u16(bytes, eocd + 10);
    let p = u32(bytes, eocd + 16);
    for (let n = 0; n < count && p + 46 <= bytes.length; n++) {
      if (u32(bytes, p) !== 0x02014b50) break;
      const flag = u16(bytes, p + 8), method = u16(bytes, p + 10), mtime = u16(bytes, p + 12);
      const crc = u32(bytes, p + 16), csize = u32(bytes, p + 20);
      const fnl = u16(bytes, p + 28), efl = u16(bytes, p + 30), cml = u16(bytes, p + 32);
      const lho = u32(bytes, p + 42);
      if (flag & 1) raw.push({ flag, method, mtime, crc, csize, lho });
      p += 46 + fnl + efl + cml;
    }
  }
  // Fallback: scan local file headers directly.
  if (!raw.length) {
    for (let i = 0; i + 30 < bytes.length; i++) {
      if (u32(bytes, i) === 0x04034b50) {
        const flag = u16(bytes, i + 6);
        if (flag & 1) {
          raw.push({ flag, method: u16(bytes, i + 8), mtime: u16(bytes, i + 10),
            crc: u32(bytes, i + 14), csize: u32(bytes, i + 18), lho: i });
        }
      }
    }
  }

  let sawAes = false;
  const entries = [];
  for (const e of raw) {
    if (e.method === 99) { sawAes = true; continue; } // WinZip AES, not ZipCrypto
    const lo = e.lho;
    if (lo + 30 > bytes.length || u32(bytes, lo) !== 0x04034b50) continue;
    const fnl = u16(bytes, lo + 26), efl = u16(bytes, lo + 28);
    const dataOff = lo + 30 + fnl + efl;
    let csize = e.csize || u32(bytes, lo + 18);
    if (!csize || dataOff + csize > bytes.length || csize < 12) continue;
    entries.push({
      method: e.method, crc: e.crc >>> 0,
      crcHigh: (e.crc >>> 24) & 0xff, timeHigh: (e.mtime >>> 8) & 0xff,
      csize, data: bytes.slice(dataOff, dataOff + csize),
    });
  }
  if (!entries.length) return { supported: false, aes: sawAes, encryptedCount: raw.length };

  entries.sort((a, b) => a.csize - b.csize);
  // Prefer a stored/deflated entry for CRC confirmation.
  const primary = entries.find((e) => e.method === 0 || e.method === 8) || entries[0];
  return {
    supported: true, aes: sawAes, encryptedCount: raw.length, scheme: "ZipCrypto (legacy)",
    entries: entries.slice(0, 3), primary,
  };
}

// Build a synchronous verifier(password) -> bool for ZipCrypto entries.
export function makeZipVerifier(z) {
  const entries = z.entries;
  const primary = z.primary;
  const canConfirm = primary && (primary.method === 0 || primary.method === 8);

  return (password) => {
    const pw = latin1Bytes(password);

    // Cheap screen: header check byte for each sampled entry.
    for (const e of entries) {
      const st = initKeys(pw);
      let last = 0;
      for (let i = 0; i < 12; i++) last = decryptByte(st, e.data[i]);
      if (last !== e.crcHigh && last !== e.timeHigh) return false;
    }

    // Confirm for real by decrypting + inflating the smallest entry and
    // checking its CRC-32. (If the method isn't stored/deflate we can't inflate,
    // so we fall back to the multi-entry check-byte screen above.)
    if (!canConfirm) return true;
    const st = initKeys(pw);
    const dec = new Uint8Array(primary.csize);
    for (let i = 0; i < primary.csize; i++) dec[i] = decryptByte(st, primary.data[i]);
    const payload = dec.subarray(12);
    const plain = primary.method === 0 ? payload : inflateRaw(payload);
    if (!plain) return false;
    return crc32(plain) === primary.crc;
  };
}
