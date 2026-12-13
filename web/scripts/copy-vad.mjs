// Copies the speech detector's files (Silero model, its worklet, onnxruntime's wasm) into public/vad,
// served at /vad/, each with a gzipped copy the server sends to browsers that accept it (the wasm is
// 15 MB raw, 4 MB gzipped). Runs before dev and build; the folder is not committed.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const out = new URL('../public/vad/', import.meta.url)
mkdirSync(out, { recursive: true })
const vad = new URL('../node_modules/@ricky0123/vad-web/dist/', import.meta.url)
const ort = new URL('../node_modules/onnxruntime-web/dist/', import.meta.url)
const files = [
  [vad, 'silero_vad_v5.onnx'],
  [vad, 'vad.worklet.bundle.min.js'],
  [ort, 'ort-wasm-simd-threaded.wasm'],
  [ort, 'ort-wasm-simd-threaded.mjs'],
]
for (const [dir, f] of files) {
  copyFileSync(new URL(f, dir), new URL(f, out))
  writeFileSync(new URL(f + '.gz', out), gzipSync(readFileSync(new URL(f, dir)), { level: 9 }))
}
