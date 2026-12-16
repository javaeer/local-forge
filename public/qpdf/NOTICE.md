# qpdf (WASM)

`qpdf.mjs` / `qpdf.js` / `qpdf.wasm` are the unmodified npm package
`@jspawn/qpdf-wasm@0.0.2` (qpdf compiled to WebAssembly by jsscheller/qpdf-wasm).

- Upstream: https://github.com/qpdf/qpdf (qpdf, Apache-2.0)
- Wrapper: https://github.com/jsscheller/qpdf-wasm (Apache-2.0)
- License: see `LICENSE` in this directory (Apache License 2.0)

Used locally in the browser to decrypt PDFs (remove permission locks / known-password
decryption). Files never leave the browser (MEMFS only).
