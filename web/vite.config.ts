import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'

// Writes dist/sw.js (scripts/sw.js) with every built file and public/ file to cache, and a version that
// changes whenever any of them does, so each deploy installs a fresh cache and deletes the old one.
// /vad/ (15 MB of speech-detector wasm, only for "the app asks") is left out.
function serviceWorker(): Plugin {
  let root = '.'
  let publicDir = 'public'
  return {
    name: 'service-worker',
    apply: 'build',
    enforce: 'post',
    configResolved(c) {
      root = c.root
      publicDir = c.publicDir
    },
    generateBundle(_, bundle) {
      const hash = createHash('sha256')
      const files = ['/index.html']
      for (const f of Object.values(bundle).sort((a, b) => a.fileName.localeCompare(b.fileName))) {
        hash.update(f.fileName).update(f.type === 'chunk' ? f.code : f.source)
        if (f.fileName !== 'index.html' && !f.fileName.endsWith('.map')) files.push(`/${f.fileName}`)
      }
      for (const name of readdirSync(publicDir, { withFileTypes: true })) {
        if (!name.isFile()) continue
        hash.update(name.name).update(readFileSync(path.join(publicDir, name.name)))
        files.push(`/${name.name}`)
      }
      const source = readFileSync(path.join(root, 'scripts/sw.js'), 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__FILES__', JSON.stringify(files))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000' } },
})
