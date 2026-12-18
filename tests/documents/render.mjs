// Renders sample PDFs, or a real profile, in Electron for a visual check:
//   node tests/documents/render.mjs <outDir>
//   node tests/documents/render.mjs <outDir> <profile.json> <resume.pdf>
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'
import { build } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const [outDir, profile, resume] = process.argv.slice(2)
if (!outDir) throw new Error('Usage: render.mjs <outDir> [<profile.json> <resume.pdf>]')

await build({
  configFile: false,
  logLevel: 'warn',
  resolve: { alias: { '@shared': resolve(here, '../../src/shared') } },
  ssr: { noExternal: ['zod'] },
  build: {
    ssr: join(here, 'render-entry.ts'),
    outDir: resolve(outDir, 'bundle'),
    emptyOutDir: true,
    rollupOptions: { external: ['electron'], output: { entryFileNames: 'main.mjs' } }
  }
})
const args = [resolve(outDir, 'bundle/main.mjs'), resolve(outDir), profile ? resolve(profile) : '-', resume ? resolve(resume) : '-']
process.exit(spawnSync(electron, args, { stdio: 'inherit' }).status ?? 1)
