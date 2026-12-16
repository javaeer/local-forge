// Search-space definitions and the shared job-execution loop.
//
// This module is intentionally free of any Web Worker / DOM dependency so it
// can be unit-tested in Node and reused by both the worker and the UI.

export const LIST_CHUNK = 2000;

// A compact set of very common passwords (public knowledge; also useful for
// zh-CN keyboards, e.g. 5201314 = "I love you forever").
export const COMMON = [
  "123456", "password", "12345678", "123456789", "12345", "1234567",
  "111111", "1234567890", "123123", "000000", "666666", "888888", "1234",
  "5201314", "1qaz2wsx", "qwerty", "abc123", "a123456", "123456a", "123321",
  "520520", "woaini", "woaini1314", "aa123456", "abc123456", "147258369",
  "112233", "password1", "admin", "root", "test", "1q2w3e4r", "zxcvbnm",
  "asdfghjkl", "iloveyou", "7758521", "521521", "woaini520", "a123456789",
  "123qwe", "qwe123", "999999", "222222", "333333", "444444", "555555",
  "777777", "789456123", "147258", "159357", "0000000", "11111111",
  "123456789a", "1234qwer", "qwerty123", "1qazxsw2", "qazwsx", "121212",
  "abcd1234", "abcabc", "letmein", "monkey", "dragon", "master", "superman",
  "batman", "trustno1", "sunshine", "princess", "welcome", "shadow", "michael",
  "football", "baseball", "computer", "internet", "samsung", "google",
  "asdf1234", "1234abcd", "p@ssw0rd", "P@ssw0rd", "Password1", "Passw0rd",
  "changeme", "secret", "love", "hello", "88888888", "00000000", "123654",
  "1111", "0000", "6666", "8888", "aaaaaa", "asdfgh", "qwertyuiop", "1q2w3e",
  "zaq12wsx", "qazwsxedc", "123123123", "5211314", "woaimama", "wangyu",
  "chenjie", "liuwei", "zhangwei", "wangfang", "lihua", "xiaoming",
];

export function buildCharset(opts) {
  let cs = "";
  if (opts.lower) cs += "abcdefghijklmnopqrstuvwxyz";
  if (opts.upper) cs += "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  if (opts.digits) cs += "0123456789";
  if (opts.symbols) cs += "!@#$%^&*()-_=+.,?";
  if (opts.custom) {
    for (const ch of opts.custom) if (!cs.includes(ch)) cs += ch;
  }
  return cs;
}

const CASE = (w) => {
  const set = new Set([w, w.toLowerCase(), w.toUpperCase()]);
  if (w.length) set.add(w[0].toUpperCase() + w.slice(1).toLowerCase());
  return [...set];
};
const SUFFIXES = ["", "1", "12", "123", "1234", "12345", "007", "01", "!",
  "520", "1314", "2018", "2019", "2020", "2021", "88", "666", "888", "00"];

// Deterministic set of variants for a word (used when mangling is enabled).
export function* mangleWord(word) {
  const w = word.trim();
  if (!w) return;
  const seen = new Set();
  for (const base of CASE(w)) {
    for (const suf of SUFFIXES) {
      const cand = base + suf;
      if (!seen.has(cand)) { seen.add(cand); yield cand; }
    }
  }
}
export const MANGLE_FACTOR = 4 * SUFFIXES.length; // approx variants per word

function* maybeMangle(words, mangle) {
  for (const w of words) {
    if (!w) continue;
    if (mangle) yield* mangleWord(w);
    else yield w;
  }
}

// Enumerate all prefixes of length p over charset (as strings).
function* prefixes(charset, p) {
  if (p <= 0) { yield ""; return; }
  const n = charset.length;
  const idx = new Array(p).fill(0);
  while (true) {
    let s = "";
    for (let i = 0; i < p; i++) s += charset[idx[i]];
    yield s;
    let k = p - 1;
    while (k >= 0) {
      idx[k]++;
      if (idx[k] < n) break;
      idx[k] = 0; k--;
    }
    if (k < 0) break;
  }
}

// Choose how many leading positions to fix so the length-L brute space splits
// into enough independent jobs for good load balancing without flooding.
export function pickPrefixLen(C, L, numWorkers) {
  if (L <= 1 || C <= 1) return 0;
  const target = Math.max(8 * numWorkers, 64);
  let p = 0;
  while (p < L - 1 && Math.pow(C, p) < target) p++;
  while (p > 1 && Math.pow(C, p) > 100000) p--;
  return p;
}

// The full job source (a generator of job descriptors) for a given config.
//
// config = {
//   phases: [ { label, words: string[], mangle: bool }, ... ],  // tried in order
//   brute:  { charset, minLen, maxLen } | null,                 // tried last
//   numWorkers,
// }
export function* jobSource(config) {
  let id = 0;
  const numWorkers = config.numWorkers || 4;

  for (const phase of config.phases || []) {
    if (!phase.words || !phase.words.length) continue;
    let chunk = [];
    for (const cand of maybeMangle(phase.words, phase.mangle)) {
      chunk.push(cand);
      if (chunk.length >= LIST_CHUNK) {
        yield { id: id++, type: "list", label: phase.label, candidates: chunk };
        chunk = [];
      }
    }
    if (chunk.length) yield { id: id++, type: "list", label: phase.label, candidates: chunk };
  }

  if (config.brute && config.brute.charset && config.brute.maxLen >= config.brute.minLen) {
    const charset = config.brute.charset;
    const C = charset.length;
    for (let L = config.brute.minLen; L <= config.brute.maxLen; L++) {
      const p = pickPrefixLen(C, L, numWorkers);
      const label = `brute force (${L} characters)`;
      for (const pre of prefixes(charset, p)) {
        yield { id: id++, type: "brute", label, charset, length: L, prefix: pre };
      }
    }
  }
}

// Rough size of the total search space (for the progress bar / ETA).
export function estimateTotal(config) {
  let total = 0;
  for (const phase of config.phases || []) {
    if (!phase.words) continue;
    total += phase.words.length * (phase.mangle ? MANGLE_FACTOR : 1);
  }
  if (config.brute && config.brute.charset) {
    const C = config.brute.charset.length;
    for (let L = config.brute.minLen; L <= config.brute.maxLen; L++) total += Math.pow(C, L);
  }
  return total;
}

// Iterate every candidate of a brute job, invoking cb(candidate). If cb returns
// true, enumeration stops immediately.
export function iterateBrute(charset, length, prefix, cb) {
  const rem = length - prefix.length;
  if (rem <= 0) { cb(prefix); return; }
  const n = charset.length;
  const idx = new Array(rem).fill(0);
  for (;;) {
    let s = prefix;
    for (let i = 0; i < rem; i++) s += charset[idx[i]];
    if (cb(s)) return;
    let k = rem - 1;
    while (k >= 0) {
      idx[k]++;
      if (idx[k] < n) break;
      idx[k] = 0; k--;
    }
    if (k < 0) return;
  }
}

// Execute one job to completion. verifyFn(candidate)->bool. onProgress(count)
// is called periodically with the number of candidates checked since the last
// call. Returns the found password, or null.
export function runJob(job, verifyFn, onProgress, interval = 20000) {
  let since = 0;
  const bump = () => {
    since++;
    if (since >= interval) { onProgress && onProgress(since); since = 0; }
  };
  let found = null;
  if (job.type === "list") {
    for (const c of job.candidates) {
      if (verifyFn(c)) { found = c; break; }
      bump();
    }
  } else if (job.type === "brute") {
    iterateBrute(job.charset, job.length, job.prefix, (c) => {
      if (verifyFn(c)) { found = c; return true; }
      bump();
      return false;
    });
  }
  if (since && onProgress) onProgress(since);
  return found;
}
