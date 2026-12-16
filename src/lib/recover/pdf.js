// PDF "Standard Security Handler" with RC4 (PDF 1.1-1.6, revisions 2 and 3, and
// the RC4 crypt-filter variant of revision 4). This is the weak, legacy PDF
// encryption — the key is derived with MD5 and the document is RC4-encrypted,
// so a forgotten user password can be recovered by dictionary/brute search.
//
// Verification follows ISO 32000-1 (PDF 1.7) Algorithm 2 (compute encryption
// key from the user password) and Algorithm 4/5 (compute /U to compare):
//   key = MD5( pad(pw) || O || P_le32 || ID0 [|| 0xffffffff if R>=4 && !encMeta] )
//         then, for R>=3, MD5 the first n bytes 50 more times; take n bytes.
//   R2:   U' = RC4(key, PAD);                        match all 32 bytes of /U
//   R3+:  x  = RC4(key, MD5(PAD || ID0));
//         for i in 1..19: x = RC4(key ^ i, x);       match first 16 bytes of /U
//
// AES-encrypted PDFs (V4 AESV2, V5/R6 AES-256) are intentionally not handled.

import { md5 } from "./md5.js";
import { rc4 } from "./rc4.js";

// The 32-byte password padding string (ISO 32000-1, 7.6.3.3).
const PAD = Uint8Array.of(
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a);
const EMPTY = new Uint8Array(0);

function latin1(bytes) {
  let s = "";
  const CH = 8192;
  for (let i = 0; i < bytes.length; i += CH) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + CH)));
  }
  return s;
}
function latin1Bytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
  return out;
}

// Read a PDF string token (literal "(...)" or hex "<...>") starting at `pos`.
function readStringAt(text, pos) {
  const c = text[pos];
  if (c === "<") {
    let j = pos + 1, hex = "";
    while (j < text.length && text[j] !== ">") { if (/[0-9A-Fa-f]/.test(text[j])) hex += text[j]; j++; }
    if (hex.length % 2) hex += "0";
    const out = new Uint8Array(hex.length / 2);
    for (let k = 0; k < out.length; k++) out[k] = parseInt(hex.substr(k * 2, 2), 16);
    return out;
  }
  if (c === "(") {
    let j = pos + 1, depth = 1;
    const bytes = [];
    while (j < text.length && depth > 0) {
      const ch = text[j];
      if (ch === "\\") {
        const n = text[j + 1];
        if (n === "n") { bytes.push(10); j += 2; }
        else if (n === "r") { bytes.push(13); j += 2; }
        else if (n === "t") { bytes.push(9); j += 2; }
        else if (n === "b") { bytes.push(8); j += 2; }
        else if (n === "f") { bytes.push(12); j += 2; }
        else if (n === "(") { bytes.push(40); j += 2; }
        else if (n === ")") { bytes.push(41); j += 2; }
        else if (n === "\\") { bytes.push(92); j += 2; }
        else if (n === "\n") { j += 2; }
        else if (n === "\r") { j += 2; if (text[j] === "\n") j++; }
        else if (n >= "0" && n <= "7") {
          let oct = n; j += 2;
          for (let d = 0; d < 2 && text[j] >= "0" && text[j] <= "7"; d++) { oct += text[j]; j++; }
          bytes.push(parseInt(oct, 8) & 0xff);
        } else { bytes.push(n.charCodeAt(0) & 0xff); j += 2; }
      } else if (ch === "(") { depth++; bytes.push(40); j++; }
      else if (ch === ")") { depth--; if (depth > 0) bytes.push(41); j++; }
      else { bytes.push(ch.charCodeAt(0) & 0xff); j++; }
    }
    return Uint8Array.from(bytes);
  }
  return null;
}

// Find the string value of a key (e.g. "O", "U") within a dictionary's text.
function stringValue(dict, key) {
  const re = new RegExp("/" + key + "(?![A-Za-z0-9])");
  const m = re.exec(dict);
  if (!m) return null;
  let p = m.index + m[0].length;
  while (p < dict.length && /\s/.test(dict[p])) p++;
  if (dict[p] === "<" && dict[p + 1] === "<") return null; // a dictionary, not a string
  if (dict[p] !== "(" && dict[p] !== "<") return null;
  return readStringAt(dict, p);
}
function intValue(dict, key) {
  const m = new RegExp("/" + key + "(?![A-Za-z0-9])\\s+(-?\\d+)").exec(dict);
  return m ? parseInt(m[1], 10) : null;
}

// Locate the /Encrypt dictionary text (indirect object or inline).
function encryptDict(text) {
  const ref = /\/Encrypt\s+(\d+)\s+(\d+)\s+R/.exec(text);
  if (ref) {
    const om = new RegExp("(?:^|[^0-9])" + ref[1] + "\\s+\\d+\\s+obj").exec(text);
    if (!om) return null;
    const start = om.index + om[0].length;
    const end = text.indexOf("endobj", start);
    return text.slice(start, end >= 0 ? end : Math.min(text.length, start + 4096));
  }
  const inl = /\/Encrypt\s*<</.exec(text);
  if (inl) {
    // Read a balanced << >> starting at the "<<".
    let p = inl.index + inl[0].length - 2, depth = 0, start = p;
    for (; p < text.length; p++) {
      if (text[p] === "<" && text[p + 1] === "<") { depth++; p++; }
      else if (text[p] === ">" && text[p + 1] === ">") { depth--; p++; if (depth === 0) return text.slice(start, p + 1); }
    }
  }
  return null;
}

// First element of the trailer /ID array.
function firstId(text) {
  const m = /\/ID\s*\[/.exec(text);
  if (!m) return EMPTY;
  let p = m.index + m[0].length;
  while (p < text.length && /\s/.test(text[p])) p++;
  const s = readStringAt(text, p);
  return s || EMPTY;
}

// Parse a PDF's encryption parameters. Returns a descriptor or null.
export function parsePdf(bytes) {
  const text = latin1(bytes);
  if (!/\/Encrypt\b/.test(text)) return null;
  const dict = encryptDict(text);
  if (!dict) return null;
  if (!/\/Filter\s*\/Standard/.test(dict) && !/\/Standard\b/.test(dict)) return null;

  const V = intValue(dict, "V") || 0;
  const R = intValue(dict, "R") || 0;
  const P = intValue(dict, "P");
  const lengthBits = intValue(dict, "Length") || 40;
  const O = stringValue(dict, "O");
  const U = stringValue(dict, "U");
  const encMeta = /\/EncryptMetadata\s+false/.test(dict) ? false : true;
  const cfm = (/\/CFM\s*\/(\w+)/.exec(dict) || [])[1] || null;

  const isRc4 = V <= 2 || (V === 4 && cfm === "V2");
  const n = R === 2 ? 5 : Math.floor(lengthBits / 8);
  const supported = isRc4 && R >= 2 && R <= 4 && !!O && !!U && O.length >= 32 && U.length >= 16 && n >= 5;

  let scheme;
  if (isRc4) scheme = `RC4 ${n * 8}-bit (PDF R${R})`;
  else if (V === 5 || R >= 5) scheme = "AES-256 (PDF R6)";
  else if (cfm === "AESV2" || (V === 4 && cfm)) scheme = "AES-128 (PDF R4)";
  else scheme = `PDF encryption (V${V} R${R})`;

  return {
    supported, isRc4, scheme, V, R,
    params: { O, U, P: (P || 0) | 0, R, n, id0: firstId(text), encryptMetadata: encMeta },
  };
}

function equalPrefix(a, b, len) {
  for (let i = 0; i < len; i++) if (a[i] !== b[i]) return false;
  return true;
}

// Build a synchronous verifier(password) -> bool for an RC4-encrypted PDF.
export function makePdfVerifier(p) {
  const { O, U, P, R, n, id0, encryptMetadata } = p;
  const extra = R >= 4 && !encryptMetadata ? 4 : 0;
  const idLen = id0 ? id0.length : 0;
  const baseLen = 32 + 32 + 4 + idLen + extra;
  const md5PadId = R >= 3 ? md5(concat(PAD, id0 || EMPTY)) : null;

  return (password) => {
    const pw = latin1Bytes(password);
    const buf = new Uint8Array(baseLen);
    const m = Math.min(pw.length, 32);
    buf.set(pw.subarray(0, m), 0);
    buf.set(PAD.subarray(0, 32 - m), m);
    buf.set(O.subarray(0, 32), 32);
    buf[64] = P & 0xff; buf[65] = (P >> 8) & 0xff; buf[66] = (P >> 16) & 0xff; buf[67] = (P >>> 24) & 0xff;
    let off = 68;
    if (idLen) { buf.set(id0, off); off += idLen; }
    if (extra) { buf[off] = 0xff; buf[off + 1] = 0xff; buf[off + 2] = 0xff; buf[off + 3] = 0xff; }

    let key = md5(buf);
    if (R >= 3) for (let i = 0; i < 50; i++) key = md5(key.subarray(0, n));
    key = key.subarray(0, n);

    if (R === 2) {
      return equalPrefix(rc4(key, PAD), U, 32);
    }
    let x = rc4(key, md5PadId);
    const k2 = new Uint8Array(n);
    for (let i = 1; i <= 19; i++) {
      for (let j = 0; j < n; j++) k2[j] = key[j] ^ i;
      x = rc4(k2, x);
    }
    return equalPrefix(x, U, 16);
  };
}

function concat(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0); out.set(b, a.length);
  return out;
}
