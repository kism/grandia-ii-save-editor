// Dev server only (`SAVES=<dir> pnpm dev`): serves a folder of saves to the editor, which lists them under the drop
// box, and takes edited ones back, first copying what the file held to <name>.<local time>.bak
import { constants, copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

const SAVE = /\.(vms|dci|bin)$/i
export const listSaves = (dir: string) => readdirSync(dir).filter((f) => SAVE.test(f))

// A folder's .VMS saves in name order, which for save-history/ is the order they were saved in
export const vmsFiles = (dir: string) =>
  readdirSync(dir)
    .filter((f) => /\.vms$/i.test(f))
    .sort()

// Only a name the listing holds, so a request can't reach outside the folder
export const savePath = (dir: string, name: string) => (listSaves(dir).includes(name) ? join(dir, name) : undefined)

// Local time as 2026-12-15T17-32-05: ISO without the zone, and dashes for colons, which Windows won't have in a name
export const stamp = (d = new Date()) => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`
}

export const savesDir = (dir: string): Plugin => ({
  name: 'saves-dir',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__saves', (req, res) => {
      const name = decodeURIComponent((req.url ?? '/').slice(1))
      if (!name && req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json')
        return res.end(JSON.stringify(listSaves(dir)))
      }
      const path = savePath(dir, name)
      if (!path) {
        res.statusCode = 404
        return res.end(`No save called ${name} in ${dir}`)
      }
      if (req.method === 'GET') return res.end(readFileSync(path))
      if (req.method !== 'PUT') {
        res.statusCode = 405
        return res.end()
      }
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () => {
        try {
          const backup = `${path}.${stamp()}.bak`
          // Two saves in the same second keep the older copy, so the original is never lost
          if (!existsSync(backup)) copyFileSync(path, backup, constants.COPYFILE_EXCL)
          writeFileSync(path, Buffer.concat(chunks))
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ path, backup }))
        } catch (e) {
          res.statusCode = 500
          res.end(e instanceof Error ? e.message : String(e))
        }
      })
    })
  },
})
