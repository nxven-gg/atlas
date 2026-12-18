import { defineConfig } from 'vite'
import { resolveMapsLink } from './tools/maps-link.ts'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'atlas-private-settings',
      configureServer(server) {
        server.middlewares.use('/api/maps-link', async (req, res) => {
          res.setHeader('Cache-Control', 'no-store')
          if (req.method !== 'POST' || !req.headers.origin || !URL.canParse(req.headers.origin) ||
              new URL(req.headers.origin).host !== req.headers.host ||
              Number(req.headers['content-length'] ?? Infinity) > 200) {
            res.writeHead(403).end()
            return
          }
          let body = ''
          for await (const chunk of req) body += chunk
          const target = await resolveMapsLink(body).catch(() => undefined)
          res.writeHead(target ? 200 : 422, { 'Content-Type': 'text/plain' }).end(target)
        })
      },
      configResolved(config) {
        config.server.fs.deny.push('**/.local/**', '**/atlas-google.json')
      },
    },
    {
      name: 'atlas-offline-shell',
      apply: 'build',
      writeBundle(options) {
        const dir = resolve(options.dir || 'dist')
        const files = readdirSync(dir, { recursive: true, withFileTypes: true })
          .filter((item) => item.isFile() && item.name !== 'sw.js' && !item.name.endsWith('.gz'))
          .map((item) => relative(dir, resolve(item.parentPath, item.name)).replaceAll('\\', '/'))
          .sort()
        const hash = createHash('sha256')
        for (const file of files) hash.update(file).update(readFileSync(resolve(dir, file)))
        const source = readFileSync('src/sw.js', 'utf8')
        const script = source
          .replace('__FILES__', JSON.stringify(files))
          .replace('__VERSION__', hash.update(source).digest('hex').slice(0, 14))
        writeFileSync(resolve(dir, 'sw.js'), script)
      },
    },
  ],
  build: { target: 'es2022', chunkSizeWarningLimit: 1800, license: { fileName: 'THIRD-PARTY.md' } },
})
