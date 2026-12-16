// Minimal, dependency-free SHA-512. Input: Uint8Array. Output: Uint8Array(64).
//
// Used by ECMA-376 "Agile Encryption" (modern .xlsx/.docx/.pptx, 2010+), whose
// password key-derivation iterates SHA-512 tens of thousands of times. JavaScript
// has no native 64-bit integers in the hot path, so each 64-bit word is carried
// as a (hi, lo) pair of 32-bit halves. This is a straight FIPS 180-4 implementation
// validated against the published sha512("") and sha512("abc") vectors.

// Round constants K[0..79] (fractional parts of cube roots of the first 80 primes),
// split into high / low 32-bit halves.
const Khi = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  0xca273ece, 0xd186b8c7, 0xeada7dd6, 0xf57d4f7f, 0x06f067aa, 0x0a637dc5, 0x113f9804, 0x1b710b35,
  0x28db77f5, 0x32caab7b, 0x3c9ebe0a, 0x431d67c4, 0x4cc5d4be, 0x597f299c, 0x5fcb6fab, 0x6c44198c,
]);
const Klo = new Uint32Array([
  0xd728ae22, 0x23ef65cd, 0xec4d3b2f, 0x8189dbbc, 0xf348b538, 0xb605d019, 0xaf194f9b, 0xda6d8118,
  0xa3030242, 0x45706fbe, 0x4ee4b28c, 0xd5ffb4e2, 0xf27b896f, 0x3b1696b1, 0x25c71235, 0xcf692694,
  0x9ef14ad2, 0x384f25e3, 0x8b8cd5b5, 0x77ac9c65, 0x592b0275, 0x6ea6e483, 0xbd41fbd4, 0x831153b5,
  0xee66dfab, 0x2db43210, 0x98fb213f, 0xbeef0ee4, 0x3da88fc2, 0x930aa725, 0xe003826f, 0x0a0e6e70,
  0x46d22ffc, 0x5c26c926, 0x5ac42aed, 0x9d95b3df, 0x8baf63de, 0x3c77b2a8, 0x47edaee6, 0x1482353b,
  0x4cf10364, 0xbc423001, 0xd0f89791, 0x0654be30, 0xd6ef5218, 0x5565a910, 0x5771202a, 0x32bbd1b8,
  0xb8d2d0c8, 0x5141ab53, 0xdf8eeb99, 0xe19b48a8, 0xc5c95a63, 0xe3418acb, 0x7763e373, 0xd6b2b8a3,
  0x5defb2fc, 0x43172f60, 0xa1f0ab72, 0x1a6439ec, 0x23631e28, 0xde82bde9, 0xb2c67915, 0xe372532b,
  0xea26619c, 0x21c0c207, 0xcde0eb1e, 0xee6ed178, 0x72176fba, 0xa2c898a6, 0xbef90dae, 0x131c471b,
  0x23047d84, 0x40c72493, 0x15c9bebc, 0x9c100d4c, 0xcb3e42b6, 0xfc657e2a, 0x3ad6faec, 0x4a475817,
]);

// Reusable message schedule + padding scratch (worker is single-threaded, so
// module-level scratch is safe and avoids per-call allocation in the tight
// key-derivation spin loops).
const Wh = new Uint32Array(80);
const Wl = new Uint32Array(80);
let SCRATCH = new Uint8Array(256);
let SCRATCH_DV = new DataView(SCRATCH.buffer);

export function sha512(msg) {
  const ml = msg.length;
  // Padding: message + 0x80 + zeros + 128-bit big-endian bit length.
  const total = ((ml + 16) >> 7 << 7) + 128; // smallest multiple of 128 >= ml + 1 + 16
  if (SCRATCH.length < total) {
    let s = SCRATCH.length;
    while (s < total) s *= 2;
    SCRATCH = new Uint8Array(s);
    SCRATCH_DV = new DataView(SCRATCH.buffer);
  }
  const p = SCRATCH;
  const dv = SCRATCH_DV;
  p.fill(0, 0, total);
  p.set(msg);
  p[ml] = 0x80;
  // 128-bit big-endian length. Least-significant 32 bits sit in the final word
  // (total-4); the top 64 bits stay zero for any realistic input size.
  const bitsLo = (ml * 8) >>> 0;
  const bitsHi = Math.floor(ml / 0x20000000) >>> 0; // (ml * 8) / 2^32
  dv.setUint32(total - 4, bitsLo, false);
  dv.setUint32(total - 8, bitsHi, false);

  let h0h = 0x6a09e667, h0l = 0xf3bcc908, h1h = 0xbb67ae85, h1l = 0x84caa73b,
      h2h = 0x3c6ef372, h2l = 0xfe94f82b, h3h = 0xa54ff53a, h3l = 0x5f1d36f1,
      h4h = 0x510e527f, h4l = 0xade682d1, h5h = 0x9b05688c, h5l = 0x2b3e6c1f,
      h6h = 0x1f83d9ab, h6l = 0xfb41bd6b, h7h = 0x5be0cd19, h7l = 0x137e2179;

  for (let off = 0; off < total; off += 128) {
    for (let i = 0; i < 16; i++) {
      Wh[i] = dv.getUint32(off + i * 8, false);
      Wl[i] = dv.getUint32(off + i * 8 + 4, false);
    }
    for (let i = 16; i < 80; i++) {
      // sigma0(W[i-15]) = ROTR^1 ^ ROTR^8 ^ SHR^7
      const a2h = Wh[i - 15], a2l = Wl[i - 15];
      const s0h = ((a2h >>> 1) | (a2l << 31)) ^ ((a2h >>> 8) | (a2l << 24)) ^ (a2h >>> 7);
      const s0l = ((a2l >>> 1) | (a2h << 31)) ^ ((a2l >>> 8) | (a2h << 24)) ^ ((a2l >>> 7) | (a2h << 25));
      // sigma1(W[i-2]) = ROTR^19 ^ ROTR^61 ^ SHR^6
      const b2h = Wh[i - 2], b2l = Wl[i - 2];
      const s1h = ((b2h >>> 19) | (b2l << 13)) ^ ((b2l >>> 29) | (b2h << 3)) ^ (b2h >>> 6);
      const s1l = ((b2l >>> 19) | (b2h << 13)) ^ ((b2h >>> 29) | (b2l << 3)) ^ ((b2l >>> 6) | (b2h << 26));

      let lo = (s1l >>> 0) + (Wl[i - 7] >>> 0) + (s0l >>> 0) + (Wl[i - 16] >>> 0);
      let hi = (s1h >>> 0) + (Wh[i - 7] >>> 0) + (s0h >>> 0) + (Wh[i - 16] >>> 0);
      hi += Math.floor(lo / 0x100000000);
      Wl[i] = lo >>> 0;
      Wh[i] = hi >>> 0;
    }

    let ah = h0h, al = h0l, bh = h1h, bl = h1l, ch = h2h, cl = h2l, dh = h3h, dl = h3l,
        eh = h4h, el = h4l, fh = h5h, fl = h5l, gh = h6h, gl = h6l, hh = h7h, hl = h7l;

    for (let i = 0; i < 80; i++) {
      // Sigma1(e) = ROTR^14 ^ ROTR^18 ^ ROTR^41
      const S1h = ((eh >>> 14) | (el << 18)) ^ ((eh >>> 18) | (el << 14)) ^ ((el >>> 9) | (eh << 23));
      const S1l = ((el >>> 14) | (eh << 18)) ^ ((el >>> 18) | (eh << 14)) ^ ((eh >>> 9) | (el << 23));
      // Ch(e,f,g) = (e & f) ^ (~e & g)
      const chh = (eh & fh) ^ (~eh & gh);
      const chl = (el & fl) ^ (~el & gl);

      let t1l = (hl >>> 0) + (S1l >>> 0) + (chl >>> 0) + (Klo[i] >>> 0) + (Wl[i] >>> 0);
      let t1h = (hh >>> 0) + (S1h >>> 0) + (chh >>> 0) + (Khi[i] >>> 0) + (Wh[i] >>> 0);
      t1h += Math.floor(t1l / 0x100000000);
      t1l = t1l >>> 0;
      t1h = t1h >>> 0;

      // Sigma0(a) = ROTR^28 ^ ROTR^34 ^ ROTR^39
      const S0h = ((ah >>> 28) | (al << 4)) ^ ((al >>> 2) | (ah << 30)) ^ ((al >>> 7) | (ah << 25));
      const S0l = ((al >>> 28) | (ah << 4)) ^ ((ah >>> 2) | (al << 30)) ^ ((ah >>> 7) | (al << 25));
      // Maj(a,b,c)
      const majh = (ah & bh) ^ (ah & ch) ^ (bh & ch);
      const majl = (al & bl) ^ (al & cl) ^ (bl & cl);

      let t2l = (S0l >>> 0) + (majl >>> 0);
      let t2h = (S0h >>> 0) + (majh >>> 0);
      t2h += Math.floor(t2l / 0x100000000);
      t2l = t2l >>> 0;
      t2h = t2h >>> 0;

      hh = gh; hl = gl;
      gh = fh; gl = fl;
      fh = eh; fl = el;
      // e = d + t1
      let nl = (dl >>> 0) + t1l;
      let nh = (dh >>> 0) + t1h + Math.floor(nl / 0x100000000);
      eh = nh >>> 0; el = nl >>> 0;
      dh = ch; dl = cl;
      ch = bh; cl = bl;
      bh = ah; bl = al;
      // a = t1 + t2
      nl = t1l + t2l;
      nh = t1h + t2h + Math.floor(nl / 0x100000000);
      ah = nh >>> 0; al = nl >>> 0;
    }

    let cl0;
    cl0 = (h0l >>> 0) + (al >>> 0); h0l = cl0 >>> 0; h0h = (h0h + ah + Math.floor(cl0 / 0x100000000)) >>> 0;
    cl0 = (h1l >>> 0) + (bl >>> 0); h1l = cl0 >>> 0; h1h = (h1h + bh + Math.floor(cl0 / 0x100000000)) >>> 0;
    cl0 = (h2l >>> 0) + (cl >>> 0); h2l = cl0 >>> 0; h2h = (h2h + ch + Math.floor(cl0 / 0x100000000)) >>> 0;
    cl0 = (h3l >>> 0) + (dl >>> 0); h3l = cl0 >>> 0; h3h = (h3h + dh + Math.floor(cl0 / 0x100000000)) >>> 0;
    cl0 = (h4l >>> 0) + (el >>> 0); h4l = cl0 >>> 0; h4h = (h4h + eh + Math.floor(cl0 / 0x100000000)) >>> 0;
    cl0 = (h5l >>> 0) + (fl >>> 0); h5l = cl0 >>> 0; h5h = (h5h + fh + Math.floor(cl0 / 0x100000000)) >>> 0;
    cl0 = (h6l >>> 0) + (gl >>> 0); h6l = cl0 >>> 0; h6h = (h6h + gh + Math.floor(cl0 / 0x100000000)) >>> 0;
    cl0 = (h7l >>> 0) + (hl >>> 0); h7l = cl0 >>> 0; h7h = (h7h + hh + Math.floor(cl0 / 0x100000000)) >>> 0;
  }

  const out = new Uint8Array(64);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, h0h, false); odv.setUint32(4, h0l, false);
  odv.setUint32(8, h1h, false); odv.setUint32(12, h1l, false);
  odv.setUint32(16, h2h, false); odv.setUint32(20, h2l, false);
  odv.setUint32(24, h3h, false); odv.setUint32(28, h3l, false);
  odv.setUint32(32, h4h, false); odv.setUint32(36, h4l, false);
  odv.setUint32(40, h5h, false); odv.setUint32(44, h5l, false);
  odv.setUint32(48, h6h, false); odv.setUint32(52, h6l, false);
  odv.setUint32(56, h7h, false); odv.setUint32(60, h7l, false);
  return out;
}
