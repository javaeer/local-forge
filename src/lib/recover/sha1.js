// Minimal, dependency-free SHA-1. Input: Uint8Array. Output: Uint8Array(20).
// Used by the legacy "RC4 CryptoAPI" Office encryption (Excel/PowerPoint
// 97-2003 and RC4-CryptoAPI Word), which derives its key with SHA-1.

// Reusable message schedule + padding scratch (single-threaded worker), so the
// 50,000-iteration Standard-Encryption key derivation doesn't allocate per call.
const W = new Uint32Array(80);
let SCRATCH = new Uint8Array(128);
let SCRATCH_DV = new DataView(SCRATCH.buffer);

export function sha1(input) {
  const ml = input.length;
  // Padded length: message + 0x80 + zeros + 8-byte big-endian bit length.
  const paddedLen = Math.ceil((ml + 9) / 64) * 64;
  if (SCRATCH.length < paddedLen) {
    let s = SCRATCH.length;
    while (s < paddedLen) s *= 2;
    SCRATCH = new Uint8Array(s);
    SCRATCH_DV = new DataView(SCRATCH.buffer);
  }
  const padded = SCRATCH;
  const dv = SCRATCH_DV;
  padded.fill(0, 0, paddedLen);
  padded.set(input);
  padded[ml] = 0x80;
  const bitLen = ml * 8;
  // 64-bit big-endian length (high 32 bits are 0 for our sizes).
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = W;

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 80; i++) {
      const v = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = (v << 1) | (v >>> 31);
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f, k;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0;
      e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = t;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }

  const out = new Uint8Array(20);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, h0, false); odv.setUint32(4, h1, false); odv.setUint32(8, h2, false);
  odv.setUint32(12, h3, false); odv.setUint32(16, h4, false);
  return out;
}

// Specialized hot path for Office "Standard" Encryption's 50,000-iteration key
// derivation, where every step is SHA1( LE32(counter) || previousDigest ). The
// message is always exactly 24 bytes, which pads to a single 64-byte block, so
// the block layout is fixed and we can skip all padding, length, buffer and
// allocation work that the general sha1() does per call.
//
// `state` is a Uint32Array(5) holding the 20-byte digest as five big-endian
// words; it is read and overwritten in place with the new digest.
export function sha1SpinStep(counter, state) {
  const w = W;
  // W[0] = byte-swapped counter (message stores it little-endian; SHA-1 reads BE).
  w[0] = (((counter & 0xff) << 24) | ((counter & 0xff00) << 8) | ((counter >>> 8) & 0xff00) | ((counter >>> 24) & 0xff)) >>> 0;
  w[1] = state[0]; w[2] = state[1]; w[3] = state[2]; w[4] = state[3]; w[5] = state[4];
  w[6] = 0x80000000; // 0x80 padding byte right after the 24-byte message
  w[7] = 0; w[8] = 0; w[9] = 0; w[10] = 0; w[11] = 0; w[12] = 0; w[13] = 0; w[14] = 0;
  w[15] = 192;       // bit length: 24 bytes * 8
  for (let i = 16; i < 80; i++) {
    const v = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
    w[i] = (v << 1) | (v >>> 31);
  }
  let a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476, e = 0xc3d2e1f0;
  for (let i = 0; i < 80; i++) {
    let f, k;
    if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
    else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
    else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
    else { f = b ^ c ^ d; k = 0xca62c1d6; }
    const t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0;
    e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = t;
  }
  state[0] = (0x67452301 + a) >>> 0;
  state[1] = (0xefcdab89 + b) >>> 0;
  state[2] = (0x98badcfe + c) >>> 0;
  state[3] = (0x10325476 + d) >>> 0;
  state[4] = (0xc3d2e1f0 + e) >>> 0;
}
