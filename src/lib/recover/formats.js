// Multi-format detector. Identifies the file type and its protection scheme,
// and reports — honestly — whether we can recover it here.
//
// recover:
//   "full" — recover the password AND produce a decrypted copy (legacy Word).
//   "soon" — weak/obsolete scheme that is crackable but not implemented yet.
//   "no"   — strong modern encryption; not feasible to brute-force.
//   "none" — the file isn't password-protected.

import { analyze as analyzeDoc } from "./doc.js";
import { OleFile } from "./ole.js";
import { parseAgile } from "./agile.js";
import { parseStandard } from "./office2007.js";
import { parsePdf } from "./pdf.js";
import { parseZipCrypto } from "./zipcrypto.js";
import { parseZipAes } from "./zipaes.js";

const OLE_SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function startsWith(b, sig, off = 0) {
  for (let i = 0; i < sig.length; i++) if (b[off + i] !== sig[i]) return false;
  return true;
}
function asciiAt(b, off, len) {
  let s = "";
  for (let i = 0; i < len; i++) s += String.fromCharCode(b[off + i]);
  return s;
}
function latin1(b, start, end) {
  let s = "";
  const CH = 8192;
  for (let i = start; i < end; i += CH) s += String.fromCharCode.apply(null, b.subarray(i, Math.min(end, i + CH)));
  return s;
}
function indexOfAscii(b, str, start = 0, end = b.length) {
  return latin1(b, start, Math.min(end, b.length)).indexOf(str);
}

export function detect(bytes, filename = "") {
  const name = filename.toLowerCase();
  try {
    if (startsWith(bytes, OLE_SIG)) return detectOle(bytes, name);
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return detectZip(bytes, name);
    if (asciiAt(bytes, 0, 5) === "%PDF-") return detectPdf(bytes, name);
  } catch (e) {
    return unified("Unknown", false, "", "no", "We couldn't read this file: " + (e.message || e));
  }
  return unified("Unknown file", false, "", "no",
    "This file type isn't recognized. KeyFinder works with old Office documents, PDFs, and ZIP archives.");
}

function unified(format, encrypted, scheme, recover, message, extra = {}) {
  return { ok: true, format, encrypted, scheme, recover, message, ...extra };
}

// ---------------- OLE compound files ----------------
function detectOle(bytes, name) {
  const ole = new OleFile(bytes);

  if (ole.exists("WordDocument")) {
    const a = analyzeDoc(bytes);
    if (!a.encrypted) return unified("Word 97–2003 document", false, "", "none", "This document isn't password-protected.");
    if (a.supported) {
      return unified("Word 97–2003 document", true, a.schemeLabel || "RC4 (40-bit)", "full",
        "This uses old, weak protection. The password can usually be recovered, and we can save you an unlocked copy.",
        { salt: a.salt, encVerifier: a.encVerifier, encVerifierHash: a.encVerifierHash, hashString: a.hashString, tableName: a.tableName });
    }
    return unified("Word 97–2003 document", true, a.scheme, "soon", a.message || "This protection isn't supported yet.");
  }

  if (ole.exists("Workbook") || ole.exists("Book")) {
    const e = xlsExtract(ole);
    if (!e.encrypted) return unified("Excel 97–2003 spreadsheet", false, "", "none", "This spreadsheet isn't password-protected.");
    if (e.recover === "password") {
      return unified("Excel 97–2003 spreadsheet", true, e.scheme, "password",
        "This uses old, weak protection, so the password can usually be recovered.",
        { mode: e.mode, keyBytes: e.keyBytes, salt: e.salt, encVerifier: e.encVerifier, encVerifierHash: e.encVerifierHash });
    }
    return unified("Excel 97–2003 spreadsheet", true, e.scheme, "soon",
      `Detected ${e.scheme}. Recovery for this variant is coming soon.`);
  }

  if (ole.exists("PowerPoint Document")) {
    const e = pptExtract(ole);
    if (!e.encrypted) return unified("PowerPoint 97–2003 presentation", false, "", "none", "This presentation isn't password-protected.");
    if (e.recover === "password") {
      return unified("PowerPoint 97–2003 presentation", true, e.scheme, "password",
        "This uses old, weak protection, so the password can usually be recovered.",
        { mode: e.mode, keyBytes: e.keyBytes, salt: e.salt, encVerifier: e.encVerifier, encVerifierHash: e.encVerifierHash });
    }
    return unified("PowerPoint 97–2003 presentation", true, e.scheme, "soon",
      `Detected ${e.scheme}. Recovery for this variant is coming soon.`);
  }

  if (ole.exists("EncryptionInfo") && ole.exists("EncryptedPackage")) {
    return detectModernOffice(ole.readStream("EncryptionInfo"));
  }

  return unified("Office document (OLE)", false, "", "no", "Unrecognized OLE document.");
}

// Modern Office (2007+) stores an EncryptionInfo descriptor + EncryptedPackage.
// Both the Agile (2010+, SHA-512/AES-CBC) and Standard (2007, SHA-1/AES-ECB)
// schemes expose a password verifier we can test against common/dictionary
// guesses — slowly, because each guess runs tens of thousands of hashes. The
// rare "Extensible" variant isn't wired up.
const AES_WEAK_PW_MSG =
  "This uses strong modern encryption, so only common or simple passwords can realistically be found — and testing is much slower than older files.";

function detectModernOffice(encInfo) {
  const label = "Microsoft Office (2007 or newer)";

  const agile = parseAgile(encInfo);
  if (agile) {
    if (agile.supported) {
      return unified(label, true, agile.scheme, "password", AES_WEAK_PW_MSG,
        { mode: "agile", salt: agile.salt, encVerifier: agile.encVerifier, encVerifierHash: agile.encVerifierHash,
          keyBytes: agile.keyBytes, spinCount: agile.spinCount, hashAlg: agile.hashAlg });
    }
    return unified(label, true, agile.scheme, "no",
      "This file uses an encryption variant we don't support yet.");
  }

  const std = parseStandard(encInfo);
  if (std) {
    if (std.supported) {
      return unified(label, true, std.scheme, "password", AES_WEAK_PW_MSG,
        { mode: "std2007", salt: std.salt, encVerifier: std.encVerifier, encVerifierHash: std.encVerifierHash,
          keyBytes: std.keyBytes });
    }
    return unified(label, true, std.scheme, "no",
      "This file uses an encryption variant we don't support yet.");
  }

  return unified(label, true, "AES (Extensible)", "no",
    "This file uses a strong encryption variant we don't support yet.");
}

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

// Parse an "RC4 CryptoAPI" EncryptionHeader (MS-OFFCRYPTO 2.3.5.1) starting at
// the major_version field. Mirrors office2john. Returns extracted fields or null.
function parseCryptoApi(buf, o) {
  const major = u16(buf, o), minor = u16(buf, o + 2);
  if (!(major >= 2 && major <= 4 && minor === 2)) return null;
  let p = o + 4;
  p += 4;                       // encryptionFlags
  let headerLen = u32(buf, p); p += 4; // EncryptionHeaderSize
  p += 4; headerLen -= 4;       // Flags
  const sizeExtra = u32(buf, p); p += 4; headerLen -= 4;
  const algId = u32(buf, p); p += 4; headerLen -= 4;
  const algHashId = u32(buf, p); p += 4; headerLen -= 4;
  const keySize = u32(buf, p); p += 4; headerLen -= 4;
  p += 4; headerLen -= 4;       // providerType
  p += 4; headerLen -= 4;       // reserved1
  p += 4; headerLen -= 4;       // reserved2
  if (headerLen < 0 || p + headerLen > buf.length) return null;
  p += headerLen;               // CSPName (UTF-16, ignored)
  // Sanity: RC4 (0x6801) + SHA-1 (0x8004), no extra.
  if (algId !== 0x6801 || algHashId !== 0x8004 || sizeExtra !== 0) return null;
  const saltSize = u32(buf, p); p += 4;
  if (saltSize !== 16) return null;
  const salt = buf.slice(p, p + 16); p += 16;
  const encVerifier = buf.slice(p, p + 16); p += 16;
  const verifierHashSize = u32(buf, p); p += 4;
  if (verifierHashSize !== 20) return null;
  const encVerifierHash = buf.slice(p, p + verifierHashSize);
  const keyBytes = keySize === 0 ? 5 : keySize === 40 ? 5 : keySize === 56 ? 7 : Math.floor(keySize / 8);
  return { mode: "rc4-cryptoapi", keyBytes, salt, encVerifier, encVerifierHash,
    scheme: `RC4 CryptoAPI (${keySize === 0 ? 40 : keySize}-bit)` };
}

// Excel: walk BIFF records to the FILEPASS (0x2F) record and extract.
function xlsExtract(ole) {
  const wb = ole.readStream(ole.exists("Workbook") ? "Workbook" : "Book");
  let off = 0;
  for (let guard = 0; guard < 256 && off + 4 <= wb.length; guard++) {
    const type = u16(wb, off), len = u16(wb, off + 2), data = off + 4;
    if (type === 0x2f) { // FILEPASS
      if (len === 4) return { encrypted: true, scheme: "XOR obfuscation (Excel 95)", recover: "soon" };
      if (wb[data] === 0 && wb[data + 1] === 0) return { encrypted: true, scheme: "XOR obfuscation", recover: "soon" };
      // RC4 40-bit (MD5): 01 00 01 00 01 00 then salt/verifier/verifierHash
      if (wb[data] === 1 && wb[data + 1] === 0 && wb[data + 2] === 1 && wb[data + 3] === 0 && wb[data + 4] === 1 && wb[data + 5] === 0) {
        const p = data + 6;
        return { encrypted: true, recover: "password", mode: "rc4-md5", scheme: "RC4 (40-bit)",
          salt: wb.slice(p, p + 16), encVerifier: wb.slice(p + 16, p + 32), encVerifierHash: wb.slice(p + 32, p + 48) };
      }
      // RC4 CryptoAPI: 01 00 (02|03|04) 00 ...  (major_version at data+2)
      if (wb[data] === 1 && wb[data + 1] === 0 && wb[data + 2] >= 2 && wb[data + 2] <= 4 && wb[data + 3] === 0) {
        const r = parseCryptoApi(wb, data + 2);
        if (r) return { encrypted: true, recover: "password", ...r };
        return { encrypted: true, scheme: "RC4 CryptoAPI", recover: "soon" };
      }
      return { encrypted: true, scheme: "unknown", recover: "soon" };
    }
    if (type === 0x0a) break; // EOF
    off = data + len;
  }
  return { encrypted: false };
}

// PowerPoint: scan the document stream for a valid RC4 CryptoAPI header.
// (office2john does the same as a robust fallback to atom navigation.)
function pptExtract(ole) {
  if (!ole.exists("PowerPoint Document")) return { encrypted: false };
  const s = ole.readStream("PowerPoint Document");
  const encryptedFlag = pptEncryptedFlag(ole);
  for (let i = 0; i + 8 < s.length; i++) {
    const major = u16(s, i);
    if (major < 2 || major > 4) continue;
    if (u16(s, i + 2) !== 2) continue; // minor_version
    const r = parseCryptoApi(s, i);
    if (r) return { encrypted: true, recover: "password", ...r };
  }
  return { encrypted: encryptedFlag, scheme: encryptedFlag ? "encrypted (unrecognized)" : "", recover: encryptedFlag ? "soon" : "none" };
}

function pptEncryptedFlag(ole) {
  if (!ole.exists("Current User")) return false;
  const cu = ole.readStream("Current User");
  if (cu.length < 16) return false;
  return u32(cu, 12) === 0xf3d1c4df; // encrypted headerToken
}

// ---------------- ZIP / OOXML ----------------
function detectZip(bytes, name) {
  const flag = bytes[6] | (bytes[7] << 8);
  const encrypted = (flag & 0x1) !== 0;
  const isOoxml = indexOfAscii(bytes, "[Content_Types].xml", 0, 8192) >= 0;

  if (isOoxml && !encrypted) {
    return unified("Office (2007+, OOXML)", false, "", "none", "This file isn't password-protected.");
  }
  const label = isOoxml ? "Office (2007+, OOXML)" : "ZIP archive";

  // Legacy ZipCrypto (traditional PKWARE): fast, CRC-confirmed recovery.
  const zc = parseZipCrypto(bytes);
  if (zc && zc.supported) {
    return unified("ZIP archive (ZipCrypto)", true, "ZipCrypto (legacy)", "password",
      "This ZIP uses old, weak protection, so the password can usually be recovered quickly.",
      { mode: "zipcrypto", zip: { entries: zc.entries, primary: zc.primary } });
  }

  // WinZip AES (7-Zip / WinZip / macOS / GNOME). AES content, but a weak
  // PBKDF2-HMAC-SHA1 (1000 iterations) key derivation → weak passwords recoverable.
  const za = parseZipAes(bytes);
  if (za && za.supported) {
    return unified("ZIP archive (AES)", true, za.scheme, "password",
      "This ZIP scrambles its contents strongly but locks the password weakly, so common, everyday passwords can usually be found quickly.",
      { mode: "zip-aes", zipaes: za.params });
  }

  const anyEncrypted = encrypted || (zc && zc.encryptedCount > 0) || (za && za.sawAes);
  if (!anyEncrypted) return unified("ZIP archive", false, "", "none", "This ZIP archive isn't password-protected.");
  return unified(label, true, za && za.sawAes ? "AES" : "encrypted", "soon",
    "This file is encrypted in a way we can't read for recovery yet.");
}

// ---------------- PDF ----------------
function detectPdf(bytes, name) {
  const scanEnd = Math.min(bytes.length, 4 * 1024 * 1024);
  if (!/\/Encrypt\b/.test(latin1(bytes, 0, scanEnd))) {
    return unified("PDF document", false, "", "none", "This PDF isn't password-protected.");
  }
  const pdf = parsePdf(bytes);
  if (pdf && pdf.supported) {
    return unified("PDF document", true, pdf.scheme, "password",
      "This uses old PDF encryption, so the password can usually be recovered.",
      { mode: "pdf-rc4", pdf: pdf.params });
  }
  if (pdf && !pdf.isRc4) {
    return unified("PDF document", true, pdf.scheme, "no",
      "This PDF uses strong modern encryption that can't realistically be cracked here.");
  }
  return unified("PDF document", true, (pdf && pdf.scheme) || "encrypted", "soon",
    "This PDF's encryption variant isn't supported yet.");
}
