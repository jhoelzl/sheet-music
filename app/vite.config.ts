import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const pdfWasmDirectory = join(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'wasm')

function pdfWasmAssets(): Plugin {
  return {
    name: 'pdf-wasm-assets',
    configureServer(server) {
      server.middlewares.use(`${server.config.base}pdfjs-wasm/`, (request, response, next) => {
        const name = new URL(request.url ?? '', 'http://localhost').pathname.slice(1)
        if (!/^[\w-]+\.(wasm|js)$/.test(name)) {
          response.writeHead(404).end()
          return
        }
        void readFile(join(pdfWasmDirectory, name)).then((content) => {
          response.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript')
          response.end(content)
        }).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') response.writeHead(404).end()
          else next(error)
        })
      })
    },
    async generateBundle() {
      for (const name of await readdir(pdfWasmDirectory)) {
        this.emitFile({ type: 'asset', fileName: `pdfjs-wasm/${name}`, source: await readFile(join(pdfWasmDirectory, name)) })
      }
    },
  }
}

function offlineServiceWorker(): Plugin {
  return {
    name: 'offline-service-worker',
    apply: 'build',
    generateBundle: {
      order: 'post',
      async handler(_options, bundle) {
        const files = Object.keys(bundle).filter((name) => name !== 'index.html').sort()
        const precache = ['', 'favicon.svg', ...files]
        const version = createHash('sha256').update(files.join('|')).digest('hex').slice(0, 12)
        const template = await readFile(join(import.meta.dirname, 'src/sw/sw.js'), 'utf8')
        const source = template.replace('__VERSION__', version).replace('/*PRECACHE*/[]', JSON.stringify(precache))
        this.emitFile({ type: 'asset', fileName: 'sw.js', source })
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react(), pdfWasmAssets(), offlineServiceWorker()],
})
