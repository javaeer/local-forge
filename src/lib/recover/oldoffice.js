// Key derivation, password verification, and stream decryption for the legacy
// MS Office 97-2003 "Office Binary Document RC4 Encryption" (MS-OFFCRYPTO
// section 2.3.6, EncryptionVersionInfo major=1 minor=1). This is the weak
// 40-bit RC4 scheme, identical to John the Ripper's `oldoffice` format for
// hash types 0 and 1 (MD5 + RC4-40).
//
// Algorithm:
//   keyHash = MD5(UTF16LE(password))                    // keep first 5 bytes
//   buf     = (keyHash[:5] + salt) * 16                 // 336 bytes
//   mitm    = MD5(buf)                                  // keep first 5 bytes
//   rc4Key  = MD5(mitm[:5] + <blockNo as LE uint32>)    // 16-byte RC4 key
// Verify (block 0):
//   dec = RC4(rc4Key, encVerifier || encVerifierHash)   // one continuous stream
//   ok  = MD5(dec[:16]) == dec[16:32]

import { md5 } from "./md5.js";
import { sha1 } from "./sha1.js";
import { rc4 } from "./rc4.js";
import { makeAgileVerifier } from "./agile.js";
import { makeStandardVerifier } from "./office2007.js";
import { makePdfVerifier } from "./pdf.js";
import { makeZipVerifier } from "./zipcrypto.js";
import { makeZipAesVerifier } from "./zipaes.js";

export function utf16le(str) {
  const out = new Uint8Array(str.length * 2);
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    out[i * 2] = c & 0xff;
    out[i * 2 + 1] = (c >> 8) & 0xff;
  }
  return out;
}

// Returns the 5 significant key bytes (the 40-bit intermediate key).
export function mitmFromPassword(password, salt) {
  const keyHash = md5(utf16le(password)); // 16 bytes
  const unit = new Uint8Array(5 + salt.length);
  unit.set(keyHash.subarray(0, 5), 0);
  unit.set(salt, 5);
  const buf = new Uint8Array(unit.length * 16);
  for (let i = 0; i < 16; i++) buf.set(unit, i * unit.length);
  return md5(buf).subarray(0, 5); // 5 bytes
}

export function rc4KeyForBlock(mitm5, block) {
  const inp = new Uint8Array(9);
  inp[0] = mitm5[0]; inp[1] = mitm5[1]; inp[2] = mitm5[2];
  inp[3] = mitm5[3]; inp[4] = mitm5[4];
  inp[5] = block & 0xff;
  inp[6] = (block >>> 8) & 0xff;
  inp[7] = (block >>> 16) & 0xff;
  inp[8] = (block >>> 24) & 0xff;
  return md5(inp); // 16 bytes
}

export function verify(password, salt, encVerifier, encVerifierHash) {
  const mitm = mitmFromPassword(password, salt);
  const key = rc4KeyForBlock(mitm, 0);
  const both = new Uint8Array(32);
  both.set(encVerifier, 0);
  both.set(encVerifierHash, 16);
  const dec = rc4(key, both);
  const h = md5(dec.subarray(0, 16));
  for (let i = 0; i < 16; i++) {
    if (h[i] !== dec[16 + i]) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// RC4 CryptoAPI (SHA-1) — used by Excel/PowerPoint 97-2003 and RC4-CryptoAPI
// Word. Matches John the Ripper's oldoffice types 3 (40-bit) and 4 (128-bit).
//
//   H0      = SHA1(salt || UTF16LE(password))        // 20 bytes
//   keyHash = SHA1(H0 || <block as LE uint32>)       // block 0 for verify
//   rc4Key  = keyHash[0:keyBytes] padded to 16       // keyBytes = keySize/8
// Verify:
//   dec = RC4(rc4Key, encVerifier || encVerifierHash[:16])
//   ok  = SHA1(dec[:16])[:16] == dec[16:32]
// ---------------------------------------------------------------------------

export function cryptoApiKey(password, salt, block, keyBytes) {
  const pw = utf16le(password);
  const h0in = new Uint8Array(salt.length + pw.length);
  h0in.set(salt, 0);
  h0in.set(pw, salt.length);
  const h0 = sha1(h0in); // 20 bytes
  const buf = new Uint8Array(24);
  buf.set(h0, 0);
  buf[20] = block & 0xff;
  buf[21] = (block >>> 8) & 0xff;
  buf[22] = (block >>> 16) & 0xff;
  buf[23] = (block >>> 24) & 0xff;
  const keyHash = sha1(buf); // 20 bytes
  const rc4Key = new Uint8Array(16); // zero-padded to 16
  rc4Key.set(keyHash.subarray(0, Math.min(keyBytes, 16)), 0);
  return rc4Key;
}

export function verifyCryptoApi(password, salt, encVerifier, encVerifierHash, keyBytes = 5) {
  const key = cryptoApiKey(password, salt, 0, keyBytes);
  const both = new Uint8Array(32);
  both.set(encVerifier.subarray(0, 16), 0);
  both.set(encVerifierHash.subarray(0, 16), 16);
  const dec = rc4(key, both);
  const h = sha1(dec.subarray(0, 16));
  for (let i = 0; i < 16; i++) if (h[i] !== dec[16 + i]) return false;
  return true;
}

// Unified verifier dispatch used by the worker and single-guess test.
export function makeVerifier(params) {
  const { mode, salt, encVerifier, encVerifierHash, keyBytes } = params;
  if (mode === "agile") {
    // Modern Office (2010+) Agile Encryption: SHA-512/AES-CBC with spinCount hashing.
    return makeAgileVerifier(params);
  }
  if (mode === "std2007") {
    // Modern Office (2007) Standard Encryption: SHA-1/AES-ECB, 50,000 iterations.
    return makeStandardVerifier(params);
  }
  if (mode === "pdf-rc4") {
    // Legacy PDF Standard Security Handler (RC4, revisions 2-4).
    return makePdfVerifier(params.pdf);
  }
  if (mode === "zipcrypto") {
    // Legacy ZIP traditional PKWARE encryption.
    return makeZipVerifier(params.zip);
  }
  if (mode === "zip-aes") {
    // WinZip AES ZIP (PBKDF2-HMAC-SHA1, weak 1000-iteration KDF).
    return makeZipAesVerifier(params.zipaes);
  }
  if (mode === "rc4-cryptoapi") {
    return (pw) => verifyCryptoApi(pw, salt, encVerifier, encVerifierHash, keyBytes || 5);
  }
  return (pw) => verify(pw, salt, encVerifier, encVerifierHash);
}

// Decrypt an encrypted stream: 512-byte blocks, re-keyed per block.
export function decryptStream(mitm5, data, blocksize = 0x200) {
  const out = new Uint8Array(data.length);
  let block = 0;
  for (let off = 0; off < data.length; off += blocksize) {
    const key = rc4KeyForBlock(mitm5, block);
    const end = Math.min(off + blocksize, data.length);
    out.set(rc4(key, data.subarray(off, end)), off);
    block++;
  }
  return out;
}
