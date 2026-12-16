// Legacy Word .doc (MS-DOC) encryption analysis and decryption.
//
// Reads the FibBase flags from the WordDocument stream to detect encryption,
// then reads the EncryptionHeader from the table stream (0Table/1Table).
// Only the version 1.1 "Office Binary Document RC4 Encryption" (MD5 + RC4-40)
// scheme is supported for cracking/decryption here.

import { OleFile } from "./ole.js";
import { toHex } from "./md5.js";
import { verify, mitmFromPassword, decryptStream } from "./oldoffice.js";

const FIB_LENGTH = 0x44; // first 68 bytes of WordDocument stay in clear

export function analyze(bytes) {
  let ole;
  try {
    ole = new OleFile(bytes);
  } catch (e) {
    return { ok: false, reason: "not-ole", message: String(e.message || e) };
  }

  if (!ole.exists("WordDocument")) {
    return {
      ok: false,
      reason: "not-doc",
      message: "No WordDocument stream. This tool currently supports legacy Word .doc files.",
    };
  }

  const wd = ole.readStream("WordDocument");
  const wIdent = wd[0] | (wd[1] << 8);
  const flags = wd[10] | (wd[11] << 8);
  const fEncrypted = (flags >> 8) & 1;
  const fWhichTblStm = (flags >> 9) & 1;
  const fObfuscation = (flags >> 15) & 1;

  const info = {
    ok: true,
    wIdent: "0x" + wIdent.toString(16).padStart(4, "0"),
    encrypted: !!fEncrypted,
    tableName: fWhichTblStm ? "1Table" : "0Table",
  };

  if (!fEncrypted) {
    info.supported = false;
    info.scheme = "none";
    info.message = "This document is not encrypted, no password is needed.";
    return info;
  }

  if (fObfuscation) {
    info.supported = false;
    info.scheme = "xor";
    info.message = "This document uses XOR obfuscation, which is not supported yet.";
    return info;
  }

  let tableName = info.tableName;
  if (!ole.exists(tableName)) tableName = ole.exists("0Table") ? "0Table" : "1Table";
  info.tableName = tableName;
  const tbl = ole.readStream(tableName);

  const vMajor = tbl[0] | (tbl[1] << 8);
  const vMinor = tbl[2] | (tbl[3] << 8);
  info.version = `${vMajor}.${vMinor}`;

  if (vMajor === 1 && vMinor === 1) {
    info.supported = true;
    info.scheme = "rc4-40";
    info.schemeLabel = "Office 97-2003 RC4 (40-bit)";
    info.salt = tbl.slice(4, 20);
    info.encVerifier = tbl.slice(20, 36);
    info.encVerifierHash = tbl.slice(36, 52);
    info.hashString =
      "$oldoffice$0$" + toHex(info.salt) + "$" + toHex(info.encVerifier) + "$" + toHex(info.encVerifierHash);
    info.message = "Encrypted with the weak 40-bit RC4 scheme, recoverable.";
  } else if (vMinor === 2) {
    info.supported = false;
    info.scheme = "rc4-cryptoapi";
    info.schemeLabel = "RC4 CryptoAPI";
    info.message = "This document uses RC4 CryptoAPI encryption, not supported yet.";
  } else {
    info.supported = false;
    info.scheme = "unknown";
    info.message = `Unsupported encryption version ${vMajor}.${vMinor}.`;
  }
  return info;
}

// Verify a password against an analyzed doc's header fields.
export function verifyPassword(info, password) {
  return verify(password, info.salt, info.encVerifier, info.encVerifierHash);
}

// Produce decrypted document bytes. Throws if the password is wrong.
// Mirrors msoffcrypto-tool's doc97 procedure.
export function decrypt(bytes, password) {
  const ole = new OleFile(bytes.slice()); // copy so we can overwrite in place
  const tableInfo = analyze(bytes);
  if (!tableInfo.ok || tableInfo.scheme !== "rc4-40") {
    throw new Error("Document is not a supported RC4-40 encrypted .doc.");
  }
  const tableName = tableInfo.tableName;
  const tbl = ole.readStream(tableName);
  const salt = tbl.slice(4, 20);
  const encV = tbl.slice(20, 36);
  const encVH = tbl.slice(36, 52);
  if (!verify(password, salt, encV, encVH)) throw new Error("wrong password");

  const mitm = mitmFromPassword(password, salt);

  // --- WordDocument: keep first 68 bytes clear (with flags cleared), decrypt rest.
  const wd = ole.readStream("WordDocument");
  const decFull = decryptStream(mitm, wd);
  const newWd = new Uint8Array(wd.length);
  newWd.set(wd.subarray(0, FIB_LENGTH), 0);
  let flags = newWd[10] | (newWd[11] << 8);
  flags &= ~(1 << 8);  // fEncrypted = 0
  flags &= ~(1 << 15); // fObfuscation = 0
  newWd[10] = flags & 0xff;
  newWd[11] = (flags >> 8) & 0xff;
  newWd[14] = 0; newWd[15] = 0; newWd[16] = 0; newWd[17] = 0; // IKey = 0
  newWd.set(decFull.subarray(FIB_LENGTH), FIB_LENGTH);
  ole.writeStream("WordDocument", newWd);

  // --- Table stream: decrypt entirely (header region becomes unused junk).
  ole.writeStream(tableName, decryptStream(mitm, tbl));

  // --- Data stream (if present and non-empty).
  if (ole.exists("Data") && ole.getSize("Data") > 0) {
    ole.writeStream("Data", decryptStream(mitm, ole.readStream("Data")));
  }

  return ole.bytes();
}
