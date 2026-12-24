// Signs that a save was edited: what the game's own tables rule out, and two things normal play is very unlikely to
// give (maxed gold, and EXP far beyond the battles fought). Finding nothing proves nothing, as a careful edit passes. No genuine save may turn up here (tests/unusual.test.ts, all of save-history/).
// Stats above the level's aren't listed, since Seeds add to them, nor the save point name, which is harmless to change
// and may be in another language
import {
  ABILITIES,
  ABILITY_BLOCKS,
  BOOK_RECORD,
  BOOKS,
  CHARACTERS,
  EGGS,
  equipOptions,
  expAgrees,
  FIELDS,
  field,
  GROWING,
  itemByRecord,
  levelStats,
  read,
  roomExists,
  SKILLS,
  STARTING,
  skillSlotsFor,
  storyPoint,
  storyProgress,
} from './save.ts'
import { t } from './strings.ts'

// who: the character a line names, for "Hide spoilers"
export type Unusual = { who?: string; text: string }

// Far above any save seen: those that look genuine have 309 EXP a battle at most, edited ones 40,000 and up. The game
// starts later characters with some, so a few battles' worth is let off
const EXP_PER_BATTLE = 5000

// One line per kind of problem and owner, so a save with everything maxed doesn't list hundreds
const some = (names: string[]) =>
  names.length > 4
    ? t('{names} and {n} more', { names: names.slice(0, 3).join(', '), n: names.length - 3 })
    : names.join(', ')

export function unusual(view: DataView): Unusual[] {
  const found: Unusual[] = []
  const get = (group: string, name: string) => read(view, field(group, name))
  const add = (owner: string, text: string) =>
    found.push({
      who: CHARACTERS.includes(owner) ? owner : undefined,
      text: t('{field}: {problem}', { field: t(owner), problem: text }),
    })
  const addSome = (owner: string, names: string[], text: (names: string) => string) => {
    if (names.length) add(owner, text(some(names)))
  }

  const story = storyProgress(view)
  if (!storyPoint(story)?.exact) add('Story', t("{n} isn't a point the game sets", { n: story }))
  if (!roomExists(get('Location', 'Area'), get('Location', 'Room')))
    add('Location', t('The game has no such room in this area'))

  for (const group of new Set(FIELDS.map((f) => f.group)))
    addSome(
      group,
      FIELDS.filter((f) => f.group === group && !f.slot && read(view, f) > (f.gameMax ?? f.max)).map((f) => t(f.name)),
      (names) => t("over the game's maximum: {names}", { names }),
    )

  const gold = field('Currency', 'Gold')
  if (read(view, gold) === gold.gameMax)
    add('Currency', t('exactly the most Gold there can be, very unlikely in normal play'))

  const battles = view.getUint32(0x2cc, true)
  const equipped = new Set<string>()
  CHARACTERS.forEach((who, i) => {
    const level = get(who, 'Level')
    if (!expAgrees(level, get(who, 'EXP'), get(who, 'Remaining EXP'))) add(who, t("Level and EXP don't match"))
    if (get(who, 'EXP') > EXP_PER_BATTLE * (battles + 1))
      add(who, t('far too much EXP for {n} battles', { n: battles }))
    if (get(who, 'Skill Slots') !== skillSlotsFor(level))
      add(who, t('Level {level} has {n} skill slots', { level, n: skillSlotsFor(level) }))
    const base = levelStats(i, level)
    addSome(
      who,
      GROWING.filter((stat, k) => get(who, stat) < base[k]).map((stat) => t(stat)),
      (names) => t('too low for level {level}: {names}', { level, names }),
    )
    addSome(
      who,
      FIELDS.filter((f) => f.group === who && f.slot).flatMap((f) => {
        const record = read(view, f)
        if (!record || equipOptions(i, f.slot ?? 0, true).includes(record)) return []
        return [t(itemByRecord(record)?.name ?? f.name)]
      }),
      (names) => t("can't equip {names}", { names }),
    )
    // Slots past Skill Slots do nothing, and the game keeps whatever is in them
    const skills: string[] = []
    for (let j = 1; j <= Math.min(get(who, 'Skill Slots'), 6); j++) {
      const record = get(who, `Skill ${j} Book`)
      if (!record) continue
      const book = BOOKS[record - BOOK_RECORD]
      const k = get(who, `Skill ${j}`) + 1
      const known = book && k <= 6 && get('Skill Books', `${book} ${k} Level`) > 0
      // The same book's skill goes to one slot of one character
      if (!known || equipped.has(`${book} ${k}`))
        skills.push(t(SKILLS[book && k <= 6 ? get('Skill Books', `${book} ${k}`) : 0]?.name ?? `Skill ${j}`))
      equipped.add(`${book} ${k}`)
    }
    addSome(who, skills, (names) => t('equipped skills not learned, or used twice: {names}', { names }))
  })

  // Every slot holds the ability a new game puts there, and opens with the story (moves) or its egg's or book's levels
  const owners = { moves: CHARACTERS, magic: EGGS.map((egg) => `${egg} Egg`), skills: BOOKS }
  for (const kind of ['moves', 'magic', 'skills'] as const) {
    const [at, size] = ABILITY_BLOCKS[kind]
    owners[kind].forEach((owner, i) => {
      const start = STARTING[kind][i]
      const slots = Array.from({ length: size / 4 }, (_, j) => {
        const offset = at + size * i + 4 * j
        return {
          id: view.getUint8(offset),
          level: view.getUint8(offset + 1),
          lock: view.getUint16(offset + 2, true),
          own: start[4 * j],
          ownLevel: start[4 * j + 1],
          ownLock: start[4 * j + 2] | (start[4 * j + 3] << 8),
        }
      })
      const name = (id: number) => t((kind === 'skills' ? SKILLS : ABILITIES)[id]?.name ?? 'None')
      const reached = kind === 'moves' ? story : slots.reduce((sum, s) => sum + s.level, 0)
      addSome(
        owner,
        slots.filter((s) => s.id !== s.own || s.lock !== s.ownLock).map((s) => name(s.id)),
        (names) => t('not as the game has them: {names}', { names }),
      )
      addSome(
        owner,
        slots.filter((s) => s.id === s.own && s.level > s.ownLevel && s.ownLock > reached).map((s) => name(s.id)),
        (names) => t('learned too early: {names}', { names }),
      )
    })
  }
  return found
}
