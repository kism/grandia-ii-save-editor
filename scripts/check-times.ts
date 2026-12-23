// How likely a folder of snapshots is one playthrough, saved in order, with accurate times: the time in each file's name
// against the play time and load count inside. node scripts/check-times.ts [dir] (save-history/ by default)
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openFile } from '../src/file.ts'
import { formatFrames, load } from '../src/save.ts'

const FPS = 30
// The watcher copies a save a second or so after the game writes it
const TOLERANCE = 5

export type Snapshot = { file: string; at: number; play: number; loads: number } // at and play in seconds

const BROKEN = ['date goes back', 'play time goes back', 'load count goes back']
const time = (s: number) => formatFrames(Math.round(s) * FPS)

// What the step from one save to the next says: 'match' (the clock and play time agree), 'break' (more clock than play,
// with a load to explain it), or what's wrong with it
export const step = (a: Snapshot, b: Snapshot) => {
  const clock = b.at - a.at
  const play = b.play - a.play
  if (clock < 0) return BROKEN[0]
  if (play < 0) return BROKEN[1]
  if (b.loads < a.loads) return BROKEN[2]
  if (play > clock + TOLERANCE) return `${time(play - clock)} more play than the clock allows`
  if (clock <= play + TOLERANCE) return 'match'
  return b.loads > a.loads ? 'break' : `${time(clock - play)} gap with no load`
}

// ponytail: a rule of thumb, not a probability; weigh each step if a history ever lands on the wrong side
export const verdict = (steps: string[]) => {
  const count = (kind: string) => steps.filter((s) => s === kind).length
  const fit = (count('match') + count('break')) / steps.length
  if (steps.some((s) => BROKEN.includes(s))) return 'No: something goes backwards'
  // Breaks fit almost any times, so they prove little without steps that match
  if (count('match') < 3) return "Can't tell: too few steps where the clock and play time can be compared"
  return fit >= 0.95 ? 'Very likely' : fit >= 0.8 ? 'Likely' : 'Unlikely'
}

const main = (dir: string) => {
  const saves: Snapshot[] = []
  for (const file of readdirSync(dir).sort()) {
    if (!/\.vms$/i.test(file)) continue
    const at = /(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)\.vms$/i.exec(file)
    if (!at) {
      console.warn(`Skipped, no time in its name: ${file}`)
      continue
    }
    try {
      const view = load(openFile(new Uint8Array(readFileSync(join(dir, file)))).vms)
      saves.push({
        file,
        at: Date.parse(`${at[1]}T${at[2]}:${at[3]}:${at[4]}`) / 1000,
        play: view.getUint32(0x290, true) / FPS,
        loads: view.getUint32(0x2d8, true),
      })
    } catch (error) {
      console.warn(`Skipped, ${error instanceof Error ? error.message : String(error)}: ${file}`)
    }
  }
  if (saves.length < 2) {
    console.error(`Need at least two saves with a time in their names in ${dir}`)
    process.exit(1)
  }
  const steps = saves.slice(1).map((save, i) => step(saves[i], save))
  const count = (kind: string) => steps.filter((s) => s === kind).length
  const fit = count('match') + count('break')
  console.log(`One playthrough, in order, with accurate times? ${verdict(steps)}`)
  console.log(`${fit} of ${steps.length} steps between saves fit (${Math.floor((100 * fit) / steps.length)}%):`)
  console.log(`  ${count('match')} where the clock and play time agree within ${TOLERANCE} s`)
  console.log(`  ${count('break')} with extra clock time after a load (a break, or play not saved)`)
  steps.forEach((s, i) => {
    if (s !== 'match' && s !== 'break') console.log(`  ! ${s}: ${saves[i].file} -> ${saves[i + 1].file}`)
  })
}

if (import.meta.main) main(process.argv[2] ?? 'save-history')
