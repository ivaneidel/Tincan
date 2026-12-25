import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig } from 'vite'

/** Tells the service worker which files make up this build, so one visit is enough to work offline. */
const precache = {
  name: 'precache',
  apply: 'build' as const,
  writeBundle({ dir }: { dir?: string }) {
    const files = readdirSync(dir!, { recursive: true, withFileTypes: true })
      .filter(f => f.isFile() && f.name !== 'sw.js' && !f.name.startsWith('.'))
      .map(f => join(f.parentPath, f.name).slice(dir!.length + 1).replaceAll('\\', '/')).sort()
    const hash = createHash('sha256')
    for (const f of files) hash.update(f).update(readFileSync(join(dir!, f)))
    const sw = join(dir!, 'sw.js')
    writeFileSync(sw, readFileSync(sw, 'utf8').replace("'__FILES__'", JSON.stringify(files)).replace('__VERSION__', hash.digest('hex').slice(0, 12)))
  },
}

// Relative base: the same build works at a domain root or under any path, such as GitHub Pages.
export default defineConfig({ base: './', plugins: [precache], test: { include: ['test/**/*.test.ts'], testTimeout: 30_000 } } as any)
