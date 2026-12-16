// Minimal RC4 (ARC4) stream cipher. Encryption and decryption are identical.
// key, data: Uint8Array -> Uint8Array

export function rc4(key, data) {
  const S = new Uint8Array(256);
  for (let i = 0; i < 256; i++) S[i] = i;
  const klen = key.length;
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + S[i] + key[i % klen]) & 255;
    const t = S[i]; S[i] = S[j]; S[j] = t;
  }
  const out = new Uint8Array(data.length);
  let i = 0;
  j = 0;
  for (let n = 0; n < data.length; n++) {
    i = (i + 1) & 255;
    j = (j + S[i]) & 255;
    const t = S[i]; S[i] = S[j]; S[j] = t;
    out[n] = data[n] ^ S[(S[i] + S[j]) & 255];
  }
  return out;
}
