// ECMA-376 "Standard" Encryption (MS-OFFCRYPTO §2.3.4.5-2.3.4.9) — the scheme
// Office 2007 (and some LibreOffice exports) use for password-protected
// .xlsx/.docx/.pptx. It predates Agile Encryption and is fixed at SHA-1 with
// 50,000 spin iterations and AES in ECB mode.
//
// Like Agile, there is no shortcut: each guess runs the full 50,000-iteration key
// derivation, so only weak / common passwords are realistically recoverable, and
// far more slowly than the legacy 97-2003 RC4 formats.
//
// Key derivation (H = SHA-1):
//   H_0     = H(salt || UTF16LE(password))
//   H_n     = H(LE32(n-1) || H_{n-1})            for n = 1..50000
//   H_block = H(H_50000 || LE32(0))              (block number 0)
//   X1 = H( H_block XOR-into (0x36 * 64) )
//   X2 = H( H_block XOR-into (0x5c * 64) )
//   key = (X1 || X2)[: keyBits/8]
// Verify (AES-ECB, no IV):
//   ok = H( AES-ECB-dec(key, encryptedVerifier) ) == AES-ECB-dec(key, encryptedVerifierHash)[:20]

import { sha1, sha1SpinStep } from "./sha1.js";
import { aesEcbDecryptNoPad } from "./aes.js";

const ITER_COUNT = 50000;
const HASH_SIZE = 20; // SHA-1

// AES CryptoAPI algorithm identifiers (MS-OFFCRYPTO §2.3.4.5).
const ALG_AES128 = 0x660e;
const ALG_AES192 = 0x660f;
const ALG_AES256 = 0x6610;
const ALG_HASH_SHA1 = 0x8004;

function utf16le(str) {
  const out = new Uint8Array(str.length * 2);
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    out[i * 2] = c & 0xff;
    out[i * 2 + 1] = (c >> 8) & 0xff;
  }
  return out;
}

// Parse a Standard-Encryption EncryptionInfo stream (versionMinor === 2).
// Returns a descriptor or null if the stream isn't Standard Encryption.
export function parseStandard(encInfo) {
  if (!encInfo || encInfo.length < 12) return null;
  const u16 = (o) => encInfo[o] | (encInfo[o + 1] << 8);
  const u32 = (o) => (encInfo[o] | (encInfo[o + 1] << 8) | (encInfo[o + 2] << 16) | (encInfo[o + 3] << 24)) >>> 0;

  const minor = u16(2);
  if (minor !== 2) return null; // 4.4 => Agile, 4.3 => Extensible

  const headerSize = u32(8);
  const hbase = 12;
  if (hbase + headerSize + 8 > encInfo.length) return null;
  const algId = u32(hbase + 8);
  const algIdHash = u32(hbase + 12);
  const keySizeBits = u32(hbase + 16);

  const vbase = hbase + headerSize;
  const saltSize = u32(vbase);
  if (saltSize <= 0 || saltSize > 64 || vbase + 4 + saltSize + 20 > encInfo.length) return null;
  const salt = encInfo.slice(vbase + 4, vbase + 4 + saltSize);
  let p = vbase + 4 + saltSize;
  const encVerifier = encInfo.slice(p, p + 16); p += 16;
  const verifierHashSize = u32(p); p += 4;
  const encVerifierHash = encInfo.slice(p); // remaining bytes (block-aligned)

  const isAes = algId === ALG_AES128 || algId === ALG_AES192 || algId === ALG_AES256;
  const keyBits = keySizeBits || (algId === ALG_AES128 ? 128 : algId === ALG_AES192 ? 192 : algId === ALG_AES256 ? 256 : 0);
  const supported =
    isAes && algIdHash === ALG_HASH_SHA1 &&
    salt.length > 0 && encVerifier.length === 16 && encVerifierHash.length >= HASH_SIZE;

  const scheme = keyBits ? `AES-${keyBits} (Standard, SHA1\u00d7${ITER_COUNT})` : "AES (Standard)";
  return {
    standard: true, supported, keyBits, keyBytes: keyBits ? keyBits / 8 : 0,
    salt, encVerifier, encVerifierHash, verifierHashSize, scheme,
  };
}

// Build a synchronous verifier(password) -> bool for a Standard-encrypted file.
export function makeStandardVerifier(params) {
  const { salt, encVerifier, encVerifierHash } = params;
  const keyBytes = params.keyBytes || (params.keyBits ? params.keyBits / 8 : 16);
  const state = new Uint32Array(5);                 // running digest as 5 BE words
  const blockFinal = new Uint8Array(HASH_SIZE + 4); // H_50000 || LE32(0); tail stays 0

  return (password) => {
    const pw = utf16le(password);
    const h0in = new Uint8Array(salt.length + pw.length);
    h0in.set(salt, 0);
    h0in.set(pw, salt.length);
    const h0 = sha1(h0in); // H_0
    for (let i = 0; i < 5; i++) {
      state[i] = (h0[i * 4] << 24 | h0[i * 4 + 1] << 16 | h0[i * 4 + 2] << 8 | h0[i * 4 + 3]) >>> 0;
    }

    // 50,000-iteration spin, kept entirely in registers via the specialized step.
    for (let i = 0; i < ITER_COUNT; i++) sha1SpinStep(i, state);

    // Serialize the final digest, append LE32(0) block number (tail already zero).
    for (let i = 0; i < 5; i++) {
      const wv = state[i];
      blockFinal[i * 4] = wv >>> 24;
      blockFinal[i * 4 + 1] = (wv >>> 16) & 0xff;
      blockFinal[i * 4 + 2] = (wv >>> 8) & 0xff;
      blockFinal[i * 4 + 3] = wv & 0xff;
    }
    let h = sha1(blockFinal);

    // DeriveKey: XOR the digest into 0x36- and 0x5c-filled 64-byte pads.
    const b1 = new Uint8Array(64).fill(0x36);
    const b2 = new Uint8Array(64).fill(0x5c);
    for (let i = 0; i < h.length; i++) { b1[i] ^= h[i]; b2[i] ^= h[i]; }
    const x1 = sha1(b1), x2 = sha1(b2);
    const key = new Uint8Array(keyBytes);
    for (let i = 0; i < keyBytes; i++) key[i] = i < HASH_SIZE ? x1[i] : x2[i - HASH_SIZE];

    const verifier = aesEcbDecryptNoPad(key, encVerifier);       // 16 bytes
    const vHash = sha1(verifier);                                // 20 bytes
    const vHashDec = aesEcbDecryptNoPad(key, encVerifierHash);   // >=20 bytes
    for (let i = 0; i < HASH_SIZE; i++) if (vHash[i] !== vHashDec[i]) return false;
    return true;
  };
}
