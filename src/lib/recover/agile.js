// ECMA-376 "Agile Encryption" (MS-OFFCRYPTO §2.3.4.10-15) — the scheme modern
// Office (2010+) and LibreOffice use for password-protected .xlsx/.docx/.pptx.
//
// Unlike the legacy 40-bit RC4 formats, there is no shortcut: each password guess
// must run the full key-derivation, which hashes the password tens of thousands of
// times (spinCount, typically 100,000). That deliberate cost is why only weak /
// common passwords are realistically recoverable, and why it is far slower than the
// 97-2003 formats. We can still test a guess cheaply *relative to that cost* by
// checking the stored verifier, without touching the encrypted package.
//
// Password key derivation (H = the file's hashAlgorithm, e.g. SHA-512):
//   H_0      = H(saltValue || UTF16LE(password))
//   H_n      = H(LE32(n-1) || H_{n-1})              for n = 1..spinCount
//   key(blk) = H(H_spin || blockKey)  truncated to keyBits/8  (0x36-padded if short)
// Verify (blockKey selects the verifier sub-keys; IV = saltValue):
//   vIn  = AES-CBC-dec(key(INPUT_BLK), IV, encryptedVerifierHashInput)
//   vVal = AES-CBC-dec(key(VALUE_BLK), IV, encryptedVerifierHashValue)
//   ok   = H(vIn[:saltSize]) == vVal[:hashSize]

import { sha512 } from "./sha512.js";
import { sha1 } from "./sha1.js";
import { aesCbcDecryptNoPad } from "./aes.js";

// blockKeys from MS-OFFCRYPTO §2.3.4.13.
const BLK_VERIFIER_INPUT = Uint8Array.of(0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79);
const BLK_VERIFIER_VALUE = Uint8Array.of(0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e);

function utf16le(str) {
  const out = new Uint8Array(str.length * 2);
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    out[i * 2] = c & 0xff;
    out[i * 2 + 1] = (c >> 8) & 0xff;
  }
  return out;
}

// base64 -> Uint8Array (works identically in browser and Node, no atob needed).
const B64IDX = (() => {
  const t = new Int16Array(128).fill(-1);
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < alpha.length; i++) t[alpha.charCodeAt(i)] = i;
  return t;
})();
function base64ToBytes(s) {
  if (!s) return null;
  const clean = s.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array((clean.length * 3) >> 2);
  let bits = 0, nbits = 0, oi = 0;
  for (let i = 0; i < clean.length; i++) {
    const v = B64IDX[clean.charCodeAt(i)];
    if (v < 0) return null;
    bits = (bits << 6) | v;
    nbits += 6;
    if (nbits >= 8) { nbits -= 8; out[oi++] = (bits >> nbits) & 0xff; }
  }
  return out.subarray(0, oi);
}

// Map an Office hashAlgorithm name to a synchronous implementation + digest size.
function hashByName(name) {
  const n = String(name || "").toUpperCase().replace(/-/g, "");
  if (n === "SHA512") return { fn: sha512, size: 64 };
  if (n === "SHA1") return { fn: sha1, size: 20 };
  return null; // SHA256/384/MD5/etc. not implemented here
}

function ivFromSalt(salt, blockSize) {
  if (salt.length === blockSize) return salt;
  const iv = new Uint8Array(blockSize).fill(0x36);
  iv.set(salt.subarray(0, blockSize), 0);
  return iv;
}

function deriveKey(hashFn, hSpin, blockKey, keyBytes) {
  const buf = new Uint8Array(hSpin.length + blockKey.length);
  buf.set(hSpin, 0);
  buf.set(blockKey, hSpin.length);
  const hk = hashFn(buf);
  if (hk.length >= keyBytes) return hk.subarray(0, keyBytes);
  const out = new Uint8Array(keyBytes).fill(0x36);
  out.set(hk, 0);
  return out;
}

// Parse an EncryptionInfo stream. Returns a descriptor:
//   { agile, supported, spinCount, keyBits, keyBytes, hashAlg, scheme,
//     salt, encVerifier, encVerifierHash }
// or null when the stream is not Agile (e.g. Standard 2007 or Extensible).
export function parseAgile(encInfo) {
  if (!encInfo || encInfo.length < 8) return null;
  const major = encInfo[0] | (encInfo[1] << 8);
  const minor = encInfo[2] | (encInfo[3] << 8);
  if (major !== 4 || minor !== 4) return null; // 4.4 == Agile; (3|4).2 == Standard

  // XML descriptor (UTF-8) begins at byte 8; the fields we read are all ASCII.
  let xml = "";
  const CH = 8192;
  for (let i = 8; i < encInfo.length; i += CH) {
    xml += String.fromCharCode.apply(null, encInfo.subarray(i, Math.min(encInfo.length, i + CH)));
  }

  // The password key-encryptor is the element carrying encryptedVerifierHashInput.
  const tagMatch = xml.match(/<[^>]*\bencryptedVerifierHashInput\s*=\s*"[^"]*"[^>]*>/);
  if (!tagMatch) return null;
  const tag = tagMatch[0];
  const attr = (name) => {
    const m = tag.match(new RegExp("\\b" + name + '\\s*=\\s*"([^"]*)"'));
    return m ? m[1] : null;
  };

  const spinCount = parseInt(attr("spinCount"), 10);
  const keyBits = parseInt(attr("keyBits"), 10);
  const hashAlg = attr("hashAlgorithm");
  const cipher = String(attr("cipherAlgorithm") || "").toUpperCase();
  const chaining = String(attr("cipherChaining") || "");
  const salt = base64ToBytes(attr("saltValue"));
  const encVerifier = base64ToBytes(attr("encryptedVerifierHashInput"));
  const encVerifierHash = base64ToBytes(attr("encryptedVerifierHashValue"));
  const hash = hashByName(hashAlg);

  const supported =
    !!hash && cipher === "AES" && /CBC/i.test(chaining) &&
    spinCount > 0 && keyBits > 0 && !!salt && !!encVerifier && !!encVerifierHash;

  const scheme = keyBits
    ? `AES-${keyBits} (Agile, ${String(hashAlg || "?").toUpperCase()}\u00d7${spinCount || "?"})`
    : "AES (Agile)";

  return {
    agile: true, supported, spinCount, keyBits, keyBytes: keyBits ? keyBits / 8 : 0,
    hashAlg, cipher, chaining, salt, encVerifier, encVerifierHash, scheme,
  };
}

// Build a synchronous verifier(password) -> bool for an Agile-encrypted file.
// `params` carries: salt, encVerifier, encVerifierHash, spinCount, hashAlg, keyBytes.
export function makeAgileVerifier(params) {
  const hash = hashByName(params.hashAlg);
  if (!hash) return () => false;
  const hashFn = hash.fn;
  const { salt, encVerifier, encVerifierHash, spinCount } = params;
  const keyBytes = params.keyBytes || (params.keyBits ? params.keyBits / 8 : 32);
  const iv = ivFromSalt(salt, 16);
  const counter = new Uint8Array(4);
  const spinInput = new Uint8Array(4 + hash.size);

  return (password) => {
    const pw = utf16le(password);
    const h0in = new Uint8Array(salt.length + pw.length);
    h0in.set(salt, 0);
    h0in.set(pw, salt.length);
    let h = hashFn(h0in); // H_0

    for (let i = 0; i < spinCount; i++) {
      counter[0] = i & 0xff;
      counter[1] = (i >>> 8) & 0xff;
      counter[2] = (i >>> 16) & 0xff;
      counter[3] = (i >>> 24) & 0xff;
      spinInput.set(counter, 0);
      spinInput.set(h, 4);
      h = hashFn(spinInput);
    }

    const key1 = deriveKey(hashFn, h, BLK_VERIFIER_INPUT, keyBytes);
    const key2 = deriveKey(hashFn, h, BLK_VERIFIER_VALUE, keyBytes);
    const vIn = aesCbcDecryptNoPad(key1, iv, encVerifier);
    const vVal = aesCbcDecryptNoPad(key2, iv, encVerifierHash);
    const computed = hashFn(vIn.subarray(0, salt.length));
    const n = Math.min(computed.length, vVal.length);
    for (let i = 0; i < n; i++) if (computed[i] !== vVal[i]) return false;
    return true;
  };
}
