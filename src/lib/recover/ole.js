// Minimal reader/writer for the OLE Compound File Binary format (CFB / CDF),
// the container used by legacy .doc/.xls/.ppt files.
//
// Supports:
//   - reading a stream by name (from the big FAT chain or the mini FAT chain)
//   - writing a stream back IN PLACE, provided the new data is the same size
//     as the original (true for RC4 decryption, which preserves length).
//
// We deliberately avoid a full CFB rewriter: since decryption does not change
// stream sizes, overwriting the existing sectors is sufficient and keeps the
// implementation small and auditable.

const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const STGTY_STREAM = 2;
const DIR_ENTRY_SIZE = 128;

export class OleFile {
  constructor(buf) {
    if (!(buf instanceof Uint8Array)) buf = new Uint8Array(buf);
    this.buf = buf;
    this.dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    this._parse();
  }

  _u16(o) { return this.dv.getUint16(o, true); }
  _u32(o) { return this.dv.getUint32(o, true); }
  _sectorOffset(sec) { return (sec + 1) * this.sectorSize; }

  _parse() {
    for (let i = 0; i < 8; i++) {
      if (this.buf[i] !== SIGNATURE[i]) throw new Error("Not an OLE compound file (bad signature).");
    }
    this.sectorShift = this._u16(30);
    this.miniSectorShift = this._u16(32);
    this.sectorSize = 1 << this.sectorShift;         // usually 512
    this.miniSectorSize = 1 << this.miniSectorShift; // usually 64
    this.firstDirSector = this._u32(48);
    this.miniStreamCutoff = this._u32(56) || 4096;
    this.firstMiniFatSector = this._u32(60);
    this.firstDifatSector = this._u32(68);
    this.numDifatSectors = this._u32(72);

    // DIFAT: list of sectors that make up the FAT.
    const difat = [];
    for (let i = 0; i < 109; i++) difat.push(this._u32(76 + i * 4));
    const perSector = this.sectorSize / 4;
    let ds = this.firstDifatSector;
    let guard = 0;
    while (ds !== ENDOFCHAIN && ds !== FREESECT && guard++ < 1000000) {
      const base = this._sectorOffset(ds);
      for (let i = 0; i < perSector - 1; i++) difat.push(this._u32(base + i * 4));
      ds = this._u32(base + (perSector - 1) * 4);
    }
    this.fatSectors = difat.filter((v) => v !== FREESECT && v !== ENDOFCHAIN);

    // FAT: array where fat[i] = next sector of sector i (or ENDOFCHAIN).
    this.fat = [];
    for (const fs of this.fatSectors) {
      const base = this._sectorOffset(fs);
      for (let i = 0; i < perSector; i++) this.fat.push(this._u32(base + i * 4));
    }

    this.dirEntries = this._readDir();
    this.root = this.dirEntries[0];

    // Mini FAT chain.
    this.miniFat = [];
    let mfs = this.firstMiniFatSector;
    guard = 0;
    while (mfs !== ENDOFCHAIN && mfs !== FREESECT && guard++ < 1000000) {
      const base = this._sectorOffset(mfs);
      for (let i = 0; i < perSector; i++) this.miniFat.push(this._u32(base + i * 4));
      mfs = this.fat[mfs];
    }
  }

  _readDir() {
    const entries = [];
    const perSector = this.sectorSize / DIR_ENTRY_SIZE;
    let sec = this.firstDirSector;
    let guard = 0;
    while (sec !== ENDOFCHAIN && sec !== FREESECT && guard++ < 1000000) {
      const base = this._sectorOffset(sec);
      for (let e = 0; e < perSector; e++) {
        const off = base + e * DIR_ENTRY_SIZE;
        const nameLen = this._u16(off + 64);
        let name = "";
        for (let i = 0; i < (nameLen > 0 ? nameLen - 2 : 0); i += 2) {
          const c = this._u16(off + i);
          if (c === 0) break;
          name += String.fromCharCode(c);
        }
        const type = this.buf[off + 66];
        const startSector = this._u32(off + 116);
        const size = this._u32(off + 120) + this._u32(off + 124) * 4294967296;
        entries.push({ index: entries.length, name, type, startSector, size, off });
      }
      sec = this.fat[sec];
    }
    return entries;
  }

  findEntry(name) {
    const lower = name.toLowerCase();
    return this.dirEntries.find((e) => e.type === STGTY_STREAM && e.name.toLowerCase() === lower);
  }

  exists(name) { return !!this.findEntry(name); }

  getSize(name) {
    const e = this.findEntry(name);
    return e ? e.size : -1;
  }

  // Segments (in logical order) of a big-FAT chain: [{offset, len}, ...]
  _bigChainSegments(startSector, size) {
    const segs = [];
    let sec = startSector;
    let remaining = size;
    let guard = 0;
    while (sec !== ENDOFCHAIN && sec !== FREESECT && remaining > 0 && guard++ < 100000000) {
      const take = Math.min(this.sectorSize, remaining);
      segs.push({ offset: this._sectorOffset(sec), len: take });
      remaining -= take;
      sec = this.fat[sec];
    }
    return segs;
  }

  _miniStreamSegments() {
    if (!this._miniSegs) this._miniSegs = this._bigChainSegments(this.root.startSector, this.root.size);
    return this._miniSegs;
  }

  // Map a byte position inside the mini stream to an absolute file offset.
  _miniByteToFileOffset(pos) {
    const segs = this._miniStreamSegments();
    let acc = 0;
    for (const s of segs) {
      if (pos < acc + s.len) return s.offset + (pos - acc);
      acc += s.len;
    }
    throw new Error("mini-stream offset out of range");
  }

  // Segments (in logical order) covering a stream's data.
  streamSegments(entry) {
    if (entry.size >= this.miniStreamCutoff) {
      return this._bigChainSegments(entry.startSector, entry.size);
    }
    // Small stream stored in the mini FAT. A 64-byte mini sector never crosses
    // a 512-byte big-sector boundary (512 / 64 = 8), so each maps to one span.
    const segs = [];
    let ms = entry.startSector;
    let remaining = entry.size;
    let guard = 0;
    while (ms !== ENDOFCHAIN && ms !== FREESECT && remaining > 0 && guard++ < 100000000) {
      const take = Math.min(this.miniSectorSize, remaining);
      segs.push({ offset: this._miniByteToFileOffset(ms * this.miniSectorSize), len: take });
      remaining -= take;
      ms = this.miniFat[ms];
    }
    return segs;
  }

  readStream(name) {
    const e = this.findEntry(name);
    if (!e) throw new Error("stream not found: " + name);
    const out = new Uint8Array(e.size);
    let pos = 0;
    for (const s of this.streamSegments(e)) {
      out.set(this.buf.subarray(s.offset, s.offset + s.len), pos);
      pos += s.len;
    }
    return out;
  }

  // Overwrite an existing stream. `data` must equal the stream's current size.
  writeStream(name, data) {
    const e = this.findEntry(name);
    if (!e) throw new Error("stream not found: " + name);
    if (data.length !== e.size) {
      throw new Error(`writeStream: size mismatch (${data.length} vs ${e.size})`);
    }
    let pos = 0;
    for (const s of this.streamSegments(e)) {
      this.buf.set(data.subarray(pos, pos + s.len), s.offset);
      pos += s.len;
    }
  }

  bytes() { return this.buf; }
}
