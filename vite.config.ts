import { defineConfig } from 'vite'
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
