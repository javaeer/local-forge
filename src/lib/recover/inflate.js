// Minimal raw DEFLATE (RFC 1951) decompressor. Returns a Uint8Array, or null if
// the stream is malformed. Used only to CRC-verify a ZipCrypto entry after a
// candidate password decrypts it, so correctness matters more than raw speed.
// Structure follows the canonical "puff" reference approach.

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CLEN_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const MAXBITS = 15;

// Build a canonical Huffman decoder from a list of code lengths.
function buildHuffman(lengths) {
  const counts = new Array(MAXBITS + 1).fill(0);
  for (const l of lengths) counts[l]++;
  counts[0] = 0;
  const offsets = new Array(MAXBITS + 2).fill(0);
  for (let i = 1; i <= MAXBITS; i++) offsets[i + 1] = offsets[i] + counts[i];
  const symbols = new Array(lengths.length);
  for (let s = 0; s < lengths.length; s++) if (lengths[s]) symbols[offsets[lengths[s]]++] = s;
  return { counts, symbols };
}

export function inflateRaw(input) {
  let bytePos = 0, bitBuf = 0, bitCnt = 0;
  const out = [];

  function getBit() {
    if (bitCnt === 0) { if (bytePos >= input.length) throw 0; bitBuf = input[bytePos++]; bitCnt = 8; }
    const b = bitBuf & 1; bitBuf >>= 1; bitCnt--; return b;
  }
  function getBits(n) { let v = 0; for (let i = 0; i < n; i++) v |= getBit() << i; return v >>> 0; }
  function decode(h) {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len <= MAXBITS; len++) {
      code |= getBit();
      const count = h.counts[len];
      if (code - first < count) return h.symbols[index + (code - first)];
      index += count; first += count; first <<= 1; code <<= 1;
    }
    throw 0;
  }

  try {
    let last;
    do {
      last = getBit();
      const type = getBits(2);
      if (type === 0) {
        // Stored block: align to the next byte boundary.
        bitBuf = 0; bitCnt = 0;
        if (bytePos + 4 > input.length) throw 0;
        const len = input[bytePos] | (input[bytePos + 1] << 8);
        bytePos += 4; // skip LEN + NLEN
        if (bytePos + len > input.length) throw 0;
        for (let i = 0; i < len; i++) out.push(input[bytePos++]);
      } else if (type === 1 || type === 2) {
        let litH, distH;
        if (type === 1) {
          const litLens = new Array(288);
          for (let i = 0; i < 144; i++) litLens[i] = 8;
          for (let i = 144; i < 256; i++) litLens[i] = 9;
          for (let i = 256; i < 280; i++) litLens[i] = 7;
          for (let i = 280; i < 288; i++) litLens[i] = 8;
          litH = buildHuffman(litLens);
          distH = buildHuffman(new Array(30).fill(5));
        } else {
          const hlit = getBits(5) + 257;
          const hdist = getBits(5) + 1;
          const hclen = getBits(4) + 4;
          const clen = new Array(19).fill(0);
          for (let i = 0; i < hclen; i++) clen[CLEN_ORDER[i]] = getBits(3);
          const clH = buildHuffman(clen);
          const lens = [];
          while (lens.length < hlit + hdist) {
            const sym = decode(clH);
            if (sym < 16) lens.push(sym);
            else if (sym === 16) { const r = getBits(2) + 3; const prev = lens[lens.length - 1]; for (let i = 0; i < r; i++) lens.push(prev); }
            else if (sym === 17) { const r = getBits(3) + 3; for (let i = 0; i < r; i++) lens.push(0); }
            else { const r = getBits(7) + 11; for (let i = 0; i < r; i++) lens.push(0); }
          }
          if (lens.length !== hlit + hdist) throw 0;
          litH = buildHuffman(lens.slice(0, hlit));
          distH = buildHuffman(lens.slice(hlit));
        }
        for (;;) {
          const sym = decode(litH);
          if (sym === 256) break;
          if (sym < 256) out.push(sym);
          else {
            const li = sym - 257;
            if (li >= LEN_BASE.length) throw 0;
            const length = LEN_BASE[li] + getBits(LEN_EXTRA[li]);
            const ds = decode(distH);
            if (ds >= DIST_BASE.length) throw 0;
            const dist = DIST_BASE[ds] + getBits(DIST_EXTRA[ds]);
            let from = out.length - dist;
            if (from < 0) throw 0;
            for (let i = 0; i < length; i++) out.push(out[from++]);
          }
        }
      } else {
        throw 0; // reserved block type
      }
    } while (!last);
  } catch (e) {
    return null;
  }
  return Uint8Array.from(out);
}
