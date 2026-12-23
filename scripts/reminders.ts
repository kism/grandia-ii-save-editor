// What watch-save.ts says after each save. First, the big things a player can miss for good, while there is still time: shown for a save whose
// story progress is from `from` up to `until` (story.json's points), until the save has `item`. From the guides in
// dump/gamefaqs; worded to give little away
import {
  BOOK_RECORD,
  BOOKS,
  CHARACTERS,
  equipOptions,
  FIELDS,
  ITEM_SAVE,
  ITEMS,
  itemByRecord,
  read,
  SKILLS,
  storyProgress,
} from '../src/save.ts'

const REMINDERS: { from: number; until: number; item?: string; text: string }[] = [
  {
    from: 23750, // first match with Hemble
    until: 25500, // at the port
    item: 'Glass Slippers', // his fifth and last prize
    text: "Before Captain Bakala's ship leaves Cyrum: beat Hemble at arm wrestling 5 times (Revival Gem, Hero's Elixir, Silver Freeze, Gold Feather, Glass Slippers). No coming back",
  },
  {
    from: 24400, // into the Underground Plant
    until: 25300, // he says goodbye
    text: "Before the Underground Plant's boss: give Roan a cheap weapon. The one he has on is gone for good soon after; the rest of his gear comes back",
  },
  {
    from: 31500, // the morning after the feast
    until: 31630, // in the Great Rift
    item: 'Book of War',
    text: 'Before the Great Rift: replay the walnut game at the Hut of Trials in Nanan, up to 16 nuts for the Book of War (8 for Miracle Scales). No second chance',
  },
  {
    from: 37500, // leaving Cyrum
    until: 39100, // in New Valmar
    item: 'Fairy Egg',
    text: 'Raul Hills has a new optional maze: the Fairy Egg, Soul of a Hero (double EXP) and more. Tough fights, so save first',
  },
  {
    from: 38700,
    until: 39100,
    text: 'The last dungeon is next, and there is no leaving it: finish everything else and stock up first',
  },
]

// In the items, or on someone (equipped things leave the item count)
const has = (view: DataView, name: string) => {
  const offset = Number(Object.keys(ITEMS).find((key) => ITEMS[key].name === name))
  return (
    view.getUint8(offset) > 0 ||
    FIELDS.some(
      (f) => (f.slot || (f.picker === 'equipped' && f.name.endsWith(' Book'))) && read(view, f) === offset - ITEM_SAVE,
    )
  )
}

export const reminders = (view: DataView) => {
  const story = storyProgress(view)
  return REMINDERS.filter((r) => story >= r.from && story < r.until && !(r.item && has(view, r.item))).map(
    (r) => r.text,
  )
}

const some = (names: string[]) =>
  names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ')

// Then, what the party (0xFB4, a bit each from 0x80) has left empty, only where something spare could go in it: gear in
// the items (which leaves out what's equipped) that they can wear, or skills learned from owned books that nobody has
export const gaps = (view: DataView) => {
  const get = (group: string, name: string) => {
    const field = FIELDS.find((f) => f.group === group && f.name === name)
    if (!field) throw new Error(`No field ${group} ${name}`)
    return read(view, field)
  }
  const party = CHARACTERS.filter((_, i) => view.getUint8(0xfb4) & (0x80 >> i))
  const texts: string[] = []

  for (const { name, slot } of FIELDS.filter((f) => f.group === CHARACTERS[0] && f.slot)) {
    const spare = new Set<number>()
    const without = party.filter((who) => {
      if (!slot || get(who, name)) return false
      const fits = equipOptions(CHARACTERS.indexOf(who), slot, true).filter((r) => view.getUint8(ITEM_SAVE + r))
      for (const record of fits) spare.add(record)
      return fits.length > 0
    })
    const names = [...spare].map((record) => itemByRecord(record)?.name ?? '')
    if (without.length) texts.push(`${name} slot empty: ${without.join(', ')}. Spare: ${some(names)}`)
  }

  const used = new Set<string>()
  for (const who of CHARACTERS)
    for (let j = 1; j <= get(who, 'Skill Slots'); j++)
      used.add(`${get(who, `Skill ${j} Book`)}:${get(who, `Skill ${j}`)}`)
  const free = BOOKS.flatMap((book, i) =>
    view.getUint8(ITEM_SAVE + BOOK_RECORD + i)
      ? [0, 1, 2, 3, 4, 5]
          .filter((j) => get('Skill Books', `${book} ${j + 1} Level`) && !used.has(`${BOOK_RECORD + i}:${j}`))
          .map((j) => SKILLS[get('Skill Books', `${book} ${j + 1}`)]?.name ?? '')
      : [],
  )
  const empty = party.flatMap((who) => {
    const n = Array.from({ length: get(who, 'Skill Slots') }, (_, j) => get(who, `Skill ${j + 1} Book`)).filter(
      (book) => !book,
    ).length
    return n ? [`${who} ${n}`] : []
  })
  if (empty.length && free.length) texts.push(`Skill slots empty: ${empty.join(', ')}. Learned and free: ${some(free)}`)
  return texts
}
