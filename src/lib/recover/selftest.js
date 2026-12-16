// In-browser self-test of the crypto core, using only public test vectors
// (RFC 1321 MD5, RC4 spec keystreams, John the Ripper oldoffice samples).

import { md5, toHex } from "./md5.js";
import { sha512 } from "./sha512.js";
import { rc4 } from "./rc4.js";
import { verify } from "./oldoffice.js";
import { makeAgileVerifier } from "./agile.js";
import { makeStandardVerifier } from "./office2007.js";
import { makePdfVerifier } from "./pdf.js";
import { makeZipVerifier } from "./zipcrypto.js";
import { makeZipAesVerifier } from "./zipaes.js";

const enc = (s) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
const hx = (h) => Uint8Array.from(h.match(/../g).map((b) => parseInt(b, 16)));

export function runSelfTest() {
  const lines = [];
  let pass = 0, fail = 0;
  const check = (name, cond) => {
    if (cond) { pass++; lines.push("  PASS  " + name); }
    else { fail++; lines.push("  FAIL  " + name); }
  };

  lines.push("MD5 (RFC 1321):");
  check('md5("")', toHex(md5(enc(""))) === "d41d8cd98f00b204e9800998ecf8427e");
  check('md5("abc")', toHex(md5(enc("abc"))) === "900150983cd24fb0d6963f7d28e17f72");
  check('md5("message digest")', toHex(md5(enc("message digest"))) === "f96b697d7cb7938d525a2f31aaf161d0");

  lines.push("RC4 (known keystreams):");
  check('rc4("Key","Plaintext")', toHex(rc4(enc("Key"), enc("Plaintext"))) === "bbf316e8d940af0ad3");
  check('rc4("Wiki","pedia")', toHex(rc4(enc("Wiki"), enc("pedia"))) === "1021bf0420");

  lines.push("oldoffice MD5+RC4-40 (public JtR samples):");
  const vecs = [
    ["e40b4fdade5be6be329c4238e2099b8a", "259590322b55f7a3c38cb96b5864e72d", "2e6516bfaf981770fe6819a34998295d", "123456789012345"],
    ["de17a7f3c3ff03a39937ba9666d6e952", "2374d5b6ce7449f57c9f252f9f9b53d2", "e60e1185f7aecedba262f869c0236f81", "test"],
  ];
  for (const [s, v, vh, pw] of vecs) {
    check(`verify correct "${pw}"`, verify(pw, hx(s), hx(v), hx(vh)) === true);
    check(`reject wrong for "${pw}"`, verify(pw + "x", hx(s), hx(v), hx(vh)) === false);
  }

  lines.push("SHA-512 (FIPS 180-4):");
  check('sha512("abc")', toHex(sha512(enc("abc"))) ===
    "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f");
  check('sha512("")', toHex(sha512(enc(""))) ===
    "cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a81a538327af927da3e");

  lines.push("Modern Office AES verifiers (independent vectors):");
  // Agile Encryption (SHA-512/AES-256-CBC). Low spin count keeps the diagnostic fast.
  const agile = makeAgileVerifier({
    salt: hx("032fc2dd8f75c89005ffb2188ac7a07a"),
    encVerifier: hx("6f9b82d2adfad1cea42298dfbb8cd1f5"),
    encVerifierHash: hx("482801f01ecc921f173969c916fa498d748f3dee447eb5fdfe2cde0acee5228a4fe1f3d97be4c884624a59b31c9b6bda5db999c2135843265eb8ab7f108e41d5"),
    spinCount: 1000, hashAlg: "SHA512", keyBytes: 32,
  });
  check('agile (SHA-512/AES-256) correct "Secret123"', agile("Secret123") === true);
  check("agile rejects wrong password", agile("Secret124") === false);
  // Standard Encryption (SHA-1/AES-ECB, 50,000 iterations).
  const std = makeStandardVerifier({
    salt: hx("ed6cbf7524cad3a251e3d378024611e7"),
    encVerifier: hx("268fb27a63c60482fa7e784ae8633e0c"),
    encVerifierHash: hx("7cd9583701a1aeeb44d6906f710d12e1e924a65b719e2a89695edc29c6efe5c3"),
    keyBytes: 16,
  });
  check('standard (SHA-1/AES-128) correct "Secret123"', std("Secret123") === true);
  check("standard rejects wrong password", std("Secret124") === false);

  lines.push("Legacy PDF & ZIP verifiers (independent vectors):");
  const pdf = makePdfVerifier({
    O: hx("7303809EAF677BDB5CA64B9D8CB0CCDD47D09A7B28AD5AA522C62685C6D9E499"),
    U: hx("12235BB315A59AA9672805E4BAE9C89F4DAC88E20090A6BE465C36EE337C5391"),
    P: -44, R: 2, n: 5, id0: hx("C4B9C77A849441AEC75007B2348507FF"), encryptMetadata: true,
  });
  check('pdf RC4 (R2) correct "test"', pdf("test") === true);
  check("pdf RC4 rejects wrong password", pdf("nope") === false);
  const zipEntry = {
    method: 8, crc: 0x84ece5e2 >>> 0, crcHigh: 132, timeHigh: 109, csize: 102,
    data: hx("7f1d1473faf5ff012f2206f01d378eca612258362d5181e30c0efbf9e130c00e2837f0b6c087e86050baee81f5282cc7299f8df27a121bc0bf0f36bc0c4d3398e850299a241e209f64dd41e83f77c4c080c097b3c886fc99716907bbf84c57b36ad790dcb0ad"),
  };
  const zip = makeZipVerifier({ entries: [zipEntry], primary: zipEntry });
  check('zip ZipCrypto correct "test"', zip("test") === true);
  check("zip ZipCrypto rejects wrong password", zip("nope") === false);
  const zipAes = makeZipAesVerifier({
    keyBytes: 32, salt: hx("000102030405060708090a0b0c0d0e0f"),
    verifier: hx("256b"), authCode: hx("b626ce4497d75aa26098"), ciphertext: hx("deadbeefcafe0123456789abcdef"),
  });
  check('zip WinZip-AES correct "password"', zipAes("password") === true);
  check("zip WinZip-AES rejects wrong password", zipAes("passwerd") === false);

  return { lines, pass, fail };
}
