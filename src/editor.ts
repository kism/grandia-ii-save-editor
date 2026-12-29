// The save being edited, apart from the page: what every field holds, as typed and as loaded, the options, and the rules
// that tie fields together. The page shows these signals and calls these functions; nothing here touches the DOM, so
// Vitest covers it (tests/editor.test.ts). Field i is FIELDS[i] throughout
import { batch, computed, signal } from '@preact/signals'
import { type Opened, openFile } from './file'
import { mark, type Pickup, taken } from './pickups'
import {
  CHARACTERS,
  equipOptions,
  expAgrees,
  FIELDS,
  type Field,
  field,
  fullStat,
  GROWING,
  ITEM_SAVE,
  ITEMS,
  itemByRecord,
  LEVEL_EXP,
  levelFor,
  levelStats,
  limit,
  load,
  metCharacters,
  partyOf,
  read,
  readName,
  remainingExp,
  roomExists,
  roomName,
  roomPosition,
  type SKILL_BONUS,
  skillSlotsFor,
  updateCrc,
  write,
  writeName,
} from './save'
import { t } from './strings'
import { type Unusual, unusual } from './unusual'

// The opened file's VMS, and how to pack the edit back into the same kind of file (file.ts)
// replaced: a save on it was replaced (the VMU window), so it differs from the file even with no field changed
// picking: a VMU image with no save picked yet
export type Original = Opened & { name: string; local?: true; replaced?: boolean; picking?: boolean }

// local: from the SAVES folder. pick: which save on a VMU image. replaced: the file is the card as the VMU window left
// it, so only field edits ask before they're dropped
export type OpenOptions = { local?: true; pick?: string; replaced?: boolean }

// The file that's open, and its save as loaded; no save while a VMU image waits for one to be picked, or after a file
// that wouldn't open
export const original = signal<Original>()
export const save = signal<DataView>()

// What each box holds: text, as a half-typed number is no number. '' is an empty box, and what a damaged save's NaN
// shows as
export const values = FIELDS.map(() => signal(''))
export const loaded = FIELDS.map(() => signal(''))
export const name = signal('')
export const loadedName = signal('')
// The chests and items picked up here, each with what that added: fields, and how much
export const picked = signal<ReadonlyMap<Pickup, [i: number, added: number][]>>(new Map())

// "Allow dangerous edits" allows moving the player and the story and frees "Game rules", which is ticked and locked while
// it's off. Game rules ticked: the game's limits apply
export const dangerous = signal(false)
export const gameRules = signal(true)
export const showEverything = signal(false)
export const hideSpoilers = signal(true)

const indexOf = new Map(FIELDS.map((f, i) => [f, i]))
export const index = (group: string, name: string) => indexOf.get(field(group, name)) as number
export const num = (i: number) => (values[i].value === '' ? Number.NaN : Number(values[i].value))
const set = (i: number, value: number) => {
  values[i].value = Number.isFinite(value) ? String(value) : ''
}

// A field's window. Egg magic and book skills have none of their own: each egg's and book's row opens them. Nor do
// location and story, which are part of Metadata
const WINDOW: Record<string, string> = { 'Mana Egg Magic': 'Eggs', 'Skill Books': 'Books', Location: 'Metadata' }
export const windowOf = (f: Field) => WINDOW[f.group] ?? f.group

// Characters met by the story as loaded
export const met = computed(() => metCharacters(Number(loaded[index('Location', 'Story')].value)))
// and who is in the party, as loaded
const party = computed(() => (save.value ? partyOf(save.value) : []))

// Whether someone has this Eggs field's egg equipped. Only characters met: Millenia's slot holds the Chaos Egg from a new
// game on
export const eggHeld = (f: Field) =>
  f.group === 'Eggs' && met.value.some((c) => num(index(c, 'Mana Egg')) === f.offset - ITEM_SAVE)

// HP, MP or SP when full (save.ts fullStat)
const STATS = ['HP', 'MP', 'SP'] as const
const full = (c: string, stat: keyof typeof SKILL_BONUS) => fullStat((g, n) => num(index(g, n)), c, stat)
export const canRecover = (c: string) => STATS.some((stat) => num(index(c, stat)) < full(c, stat))

const AREA = index('Location', 'Area')
const ROOM = index('Location', 'Room')
export const POSITION = ['X', 'Y', 'Z'].map((axis) => index('Location', axis))

// What's wrong with a field beyond its own limits, for setCustomValidity: '' when nothing is
const problems = new Map<number, () => string>()
export const problem = (i: number) => problems.get(i)?.() ?? ''
// Fields worked out from others, or filled another way, while Game rules is ticked
const fixed = new Map<number, () => boolean>()
export const readOnly = (i: number) => gameRules.value && (fixed.get(i)?.() ?? false)
problems.set(ROOM, () => {
  const asLoaded = values[AREA].value === loaded[AREA].value && values[ROOM].value === loaded[ROOM].value
  return asLoaded || roomExists(num(AREA), num(ROOM)) ? '' : t('The game has no such room in this area')
})

// What follows a field when it's typed in
const follow = new Map<number, () => void>()
// Run when values change any other way (loaded, reset) or Game rules is ticked: what follows a level starts from there
const settle: (() => void)[] = []

// With game limits on, each character's level, EXP, Remaining EXP and Skill Slots stay in step (save.ts LEVEL_EXP,
// skillSlotsFor), as the game keeps them. Typing EXP moves the level to match; typing a level moves EXP to that level's
// start. Remaining EXP is worked out from EXP, so it's read only. A save that loads out of step shows EXP as invalid until
// one is edited. The stats follow too (followLevel), by what the game adds at each level (save.ts levelStats)
for (const [n, c] of CHARACTERS.entries()) {
  const [level, exp, remaining, slots] = ['Level', 'EXP', 'Remaining EXP', 'Skill Slots'].map((name) => index(c, name))
  const slotsFit = () => num(slots) === skillSlotsFor(num(level))
  fixed.set(remaining, () => true)
  // One that loads out of step stays editable, and invalid, until fixed
  fixed.set(slots, slotsFit)
  problems.set(slots, () =>
    gameRules.value && !slotsFit()
      ? t('Level {level} has {n} skill slots', { level: values[level].value, n: skillSlotsFor(num(level)) })
      : '',
  )
  problems.set(exp, () =>
    gameRules.value && !expAgrees(num(level), num(exp), num(remaining))
      ? t("Doesn't fit level {level} and Remaining EXP: change EXP or Level", { level: values[level].value })
      : '',
  )
  // What each stat has beyond its level's (Seeds, or typed) stays on top as the level moves. That, and HP, MP and SP, are
  // as last loaded or typed rather than as last shown, so passing through level 3 on the way to 30 loses nothing to the
  // limits
  const growing = GROWING.map((name) => ({ i: index(c, name), beyond: 0 }))
  const current = STATS.map((stat) => ({ stat, i: index(c, stat), typed: 0 }))
  let grownTo = 0
  growing.forEach((g, k) => {
    follow.set(g.i, () => {
      g.beyond = num(g.i) - levelStats(n, grownTo)[k]
    })
  })
  for (const s of current) {
    // With Game rules, the current value isn't typed: Recover fills it as an inn does
    fixed.set(s.i, () => true)
    follow.set(s.i, () => {
      s.typed = num(s.i)
    })
  }
  settle.push(() => {
    if (inLimits(level)) grownTo = num(level)
    for (const { i } of [...growing, ...current]) follow.get(i)?.()
  })
  const followLevel = () => {
    if (num(level) === grownTo) return
    grownTo = num(level)
    const base = levelStats(n, grownTo)
    growing.forEach(({ i, beyond }, k) => {
      // One left empty stays so
      if (!Number.isNaN(beyond)) set(i, Math.max(0, Math.min(base[k] + beyond, limit(FIELDS[i], gameRules.value))))
    })
    // Not above the new full
    for (const { stat, i, typed } of current) if (!Number.isNaN(typed)) set(i, Math.min(typed, full(c, stat)))
  }
  follow.set(exp, () => {
    const at = num(exp)
    if (!gameRules.value || !Number.isInteger(at) || at < 0) return
    set(level, levelFor(at))
    set(remaining, remainingExp(at))
    set(slots, skillSlotsFor(num(level)))
    followLevel()
  })
  follow.set(level, () => {
    const to = num(level)
    if (!gameRules.value || !Number.isInteger(to) || to < 1 || to > LEVEL_EXP.length) return
    // Keep EXP if it's already within the level
    if (levelFor(num(exp)) !== to) set(exp, LEVEL_EXP[to - 1])
    set(remaining, remainingExp(num(exp)))
    set(slots, skillSlotsFor(to))
    followLevel()
  })
}

// Moving renames the save point to the new room, unless the name was already something other than the old room's, and
// puts the player at the new room's save point, else its entrance: spots the game itself puts you on
let shownRoomName: string | undefined
settle.push(() => {
  shownRoomName = roomName(num(AREA), num(ROOM)) ?? shownRoomName
})
const followRoom = () => {
  const to = roomName(num(AREA), num(ROOM))
  if (to && name.value === shownRoomName) name.value = to
  shownRoomName = to ?? shownRoomName
  // Back in the room the save loaded in: back to the spot it had
  if (values[AREA].value === loaded[AREA].value && values[ROOM].value === loaded[ROOM].value)
    for (const i of POSITION) values[i].value = loaded[i].value
  else
    roomPosition(num(AREA), num(ROOM))?.at.forEach((v, axis) => {
      set(POSITION[axis], v)
    })
}
follow.set(AREA, followRoom)
follow.set(ROOM, followRoom)

// Whether a value is a number its box takes, as the browser's own check of min, max and step has it
function inLimits(i: number) {
  const f = FIELDS[i]
  const value = num(i)
  const whole = f.type === 'f32' || Number.isInteger(value)
  return Number.isFinite(value) && whole && value >= (f.min ?? 0) && value <= limit(f, gameRules.value)
}
export const fits = (i: number) => inLimits(i) && !problem(i)

// Every field with a value that doesn't fit, or a new list if one's changed, as what's wrong with it may have
export const invalid = computed(() => [name.value, ...FIELDS.flatMap((_, i) => (fits(i) ? [] : [i]))])

// Rows and windows that aren't always there. Equipment, moves and magic are set in windows of their own, and items past
// the hand-picked ones show with "Show everything". So do the characters who aren't in the party (as loaded), though with
// Hide spoilers only those the story has reached (one Roan at a time). But one with a value that doesn't fit shows anyway,
// so the browser can point at what blocks the download. That is only looked at on loading and as the options change, so
// nothing vanishes mid-edit
const misfits = signal<ReadonlySet<number>>(new Set())
settle.push(() => {
  misfits.value = new Set(FIELDS.flatMap((_, i) => (fits(i) ? [] : [i])))
})
export const rowShows = (i: number) => {
  const f = FIELDS[i]
  if (f.slot || f.picker) return misfits.value.has(i)
  if (POSITION.includes(i)) return dangerous.value || misfits.value.has(i)
  return !f.extra || showEverything.value || misfits.value.has(i)
}
export const windowShows = (group: string) => {
  if (!CHARACTERS.includes(group) || party.value.includes(group)) return true
  if (showEverything.value && (!hideSpoilers.value || met.value.includes(group))) return true
  return FIELDS.some((f, i) => f.group === group && misfits.value.has(i))
}

// Every field that differs from the loaded save, and whether the name does
export const changed = computed(() => FIELDS.flatMap((_, i) => (values[i].value === loaded[i].value ? [] : [i])))
export const nameChanged = computed(() => name.value !== loadedName.value)
export const edits = computed(() => changed.value.length + (nameChanged.value ? 1 : 0) + picked.value.size)
// Differs from the file: what lights Download
export const pending = computed(() => edits.value > 0 || !!original.value?.replaced)
// Edits not downloaded yet: leaving the page or opening another file asks first. Not the same as pending, as a download
// leaves the edits showing
export const unsaved = signal(false)

// An edit: everything it changes at once, then what it leaves unsaved
const act = (edits: () => void) =>
  batch(() => {
    edits()
    unsaved.value = pending.value
  })

const type = (i: number, value: string) => {
  values[i].value = value
  follow.get(i)?.()
}
export const edit = (i: number, value: string) => act(() => type(i, value))
export const rename = (to: string) =>
  act(() => {
    name.value = to
  })
export const moveTo = (area: number, room: number) =>
  act(() => {
    set(AREA, area)
    set(ROOM, room)
    followRoom()
  })

// With game limits, eggs move between the slot and the items, as in the game: one equipped leaves the count, one taken
// off joins it
export const equip = (i: number, record: number) =>
  act(() => {
    const heldBefore = FIELDS.map(eggHeld)
    set(i, record)
    if (!gameRules.value) return
    FIELDS.forEach((f, egg) => {
      const held = eggHeld(f)
      if (held !== heldBefore[egg]) set(egg, held ? 0 : 1)
    })
  })

// The count field of each item, by save offset
const ITEM_FIELDS = new Map(FIELDS.flatMap((f, i) => (ITEMS[`0x${f.offset.toString(16)}`] ? [[f.offset, i]] : [])))

// The best gear a character has or owns, by what descriptions say it adds ("+20 MOV  +20 DEF"): most ATK for a weapon, DEF
// for armor, headgear and footwear, then the most of everything, then what's already on. An empty accessory slot gets the
// one that adds the most of everything; one that's taken is left alone. Only what the game lets them wear, even without
// Game rules
// ponytail: effects (HP drain, resistances) count for nothing; a weight for each if the numbers alone pick badly
const STAT_GAINS = /([+-]\d+) ((?:ATK|DEF|ACT|MOV)(?:\/(?:ATK|DEF|ACT|MOV))*)/g // "+2 ATK/DEF" is 2 of each
const gearScore = (record: number, slot: number) => {
  const main = slot === 4 ? 'ATK' : slot === 8 ? '' : 'DEF'
  return [...(itemByRecord(record)?.description ?? '').matchAll(STAT_GAINS)]
    .flatMap(([, n, stats]) => stats.split('/').map((stat) => Number(n) * (stat === main ? 1001 : 1)))
    .reduce((sum, n) => sum + n, 0)
}
const countOf = (record: number) => ITEM_FIELDS.get(ITEM_SAVE + record)
// The slots that could be better, each with what should go in it
const upgrades = (c: string) =>
  FIELDS.flatMap((f, i) => {
    const { slot } = f
    const now = num(i)
    if (f.group !== c || !slot || slot > 8 || (slot === 8 && now)) return []
    const [best] = equipOptions(CHARACTERS.indexOf(c), slot, true)
      .filter((record) => record === now || num(countOf(record) as number) > 0)
      .sort((a, b) => gearScore(b, slot) - gearScore(a, slot) || Number(b === now) - Number(a === now))
    return best === undefined || best === now ? [] : [{ i, now, best }]
  })
export const canOptimise = (c: string) => upgrades(c).length > 0
// As in the game, what goes on leaves the items and what comes off joins them
export const optimise = (c: string) =>
  act(() => {
    const add = (record: number, n: number) => {
      const i = countOf(record)
      if (i !== undefined) set(i, Math.min((num(i) || 0) + n, limit(FIELDS[i], gameRules.value)))
    }
    for (const { i, now, best } of upgrades(c)) {
      set(i, best)
      add(best, -1)
      add(now, 1)
    }
  })

// Picking up a chest or an item lying about, as if in the game: it's marked as collected, and what it holds joins the
// items or gold, as far as the limits go. An equipped egg isn't in the count, so another doesn't join it. Putting one back
// takes out what it added; what the save was loaded with stays collected
const GOLD = index('Currency', 'Gold')
export const collected = (p: Pickup) => picked.value.has(p) || (!!save.value && taken(save.value, p))
export const pickUp = (pickups: Pickup[]) =>
  act(() => {
    const now = new Map(picked.value)
    for (const p of pickups.filter((p) => !collected(p))) {
      const gives = p.items.map((record) => [ITEM_FIELDS.get(ITEM_SAVE + record) as number, 1])
      if (p.gold) gives.push([GOLD, p.gold])
      now.set(
        p,
        gives.map(([i, n]) => {
          const had = num(i) || 0
          const room = eggHeld(FIELDS[i]) ? 0 : Math.max(0, limit(FIELDS[i], gameRules.value) - had)
          const added = Math.min(n, room)
          if (added) type(i, String(had + added))
          return [i, added]
        }),
      )
    }
    picked.value = now
  })
export const putBack = (p: Pickup) =>
  act(() => {
    for (const [i, added] of picked.value.get(p) ?? []) if (added) type(i, String(Math.max(0, (num(i) || 0) - added)))
    picked.value = new Map([...picked.value].filter(([other]) => other !== p))
  })

// "Max!": everything in a window at the game's limit, whether or not Game rules is ticked: gold and coins, books and eggs
// owned, a character's level (EXP follows), stats and skill slots, and the level of every move, spell and skill a slot
// holds. Equipment (equipped eggs included), equipped skills and item counts are left alone; a window of only those has
// no Max!
const maxTargets = (group: string) =>
  FIELDS.flatMap((f, i) => {
    if (windowOf(f) !== group || f.slot || f.picker === 'equipped' || f.gameMax === undefined) return []
    const id = f.picker && f.name.endsWith(' Level') ? index(f.group, f.name.slice(0, -' Level'.length)) : undefined
    return [{ f, i, id }]
  })
export const hasMax = (group: string) => maxTargets(group).length > 0
export const max = (group: string) =>
  act(() => {
    for (const { f, i, id } of maxTargets(group))
      if ((!f.extra || showEverything.value) && (id === undefined || num(id)) && !eggHeld(f))
        type(i, String(limit(f, true)))
  })

// HP, MP and SP full, as an inn leaves them: each stored max plus equipped Life Up, Magic Power or Special Power
export const recover = (c: string) =>
  act(() => {
    for (const stat of STATS) type(index(c, stat), String(full(c, stat)))
  })

// Back as loaded: a field as if typed, or a window (the save point's name is Metadata's), or everything
// Area and room go together, as one without the other may be no room at all
export const resetField = (i: number) =>
  i === AREA || i === ROOM ? moveTo(Number(loaded[AREA].value), Number(loaded[ROOM].value)) : edit(i, loaded[i].value)
export const reset = (group?: string) =>
  act(() => {
    FIELDS.forEach((f, i) => {
      if (group === undefined || windowOf(f) === group) values[i].value = loaded[i].value
    })
    if (group === undefined || group === 'Metadata') name.value = loadedName.value
    if (group === undefined) picked.value = new Map()
    for (const s of settle) s()
  })

export const setGameRules = (on: boolean) =>
  batch(() => {
    gameRules.value = on
    for (const s of settle) s()
  })
// Unticking puts location and story back as loaded, so what's hidden can't hold a change, and the rules back on
export const setDangerous = (on: boolean) =>
  batch(() => {
    dangerous.value = on
    if (on) return
    act(() => {
      const story = index('Location', 'Story')
      for (const i of [story, AREA, ROOM]) values[i].value = loaded[i].value
      followRoom()
    })
    setGameRules(true)
  })

// Opens a file's bytes. False for a VMU image, which may hold several saves: nothing shows until one is picked in its VMU
// window. Throws, with a message meant for the user, what isn't a save, and then no save shows
export const openBytes = (
  bytes: Uint8Array<ArrayBuffer>,
  fileName: string,
  { local, pick, replaced }: OpenOptions = {},
) =>
  batch(() => {
    save.value = undefined
    const opened = openFile(bytes, pick)
    if (opened.card && !pick) {
      // So the fields left from the last save count as unchanged (replacing a save asks before discarding changes)
      reset()
      original.value = { ...opened, name: fileName, local, picking: true }
      unsaved.value = false
      return false
    }
    const view = load(opened.vms)
    FIELDS.forEach((f, i) => {
      set(i, read(view, f))
      loaded[i].value = values[i].value
    })
    name.value = loadedName.value = readName(view)
    picked.value = new Map()
    original.value = { ...opened, name: fileName, local, replaced }
    save.value = view
    shownRoomName = undefined
    for (const s of settle) s()
    unsaved.value = !!replaced
    return true
  })

// The edited file. Writes into a copy of the original bytes, so undocumented ones stay as they were. Throws on a value
// that won't fit
export const pack = () => {
  const { vms, pack } = original.value as Original
  const bytes = vms.slice()
  const view = load(bytes)
  FIELDS.forEach((f, i) => {
    write(view, f, num(i), gameRules.value)
  })
  mark(view, picked.value.keys())
  writeName(view, name.value)
  updateCrc(view)
  return pack(bytes)
}
export const downloaded = () => {
  unsaved.value = false
}
// Saved over the file itself (the SAVES folder), which now holds what shows, so nothing differs from it any more
export const savedOver = () =>
  batch(() => {
    FIELDS.forEach((_, i) => {
      loaded[i].value = values[i].value
    })
    loadedName.value = name.value
    if (save.value) mark(save.value, picked.value.keys())
    picked.value = new Map()
    if (original.value) original.value = { ...original.value, replaced: false }
    unsaved.value = false
  })

// Signs that the save as loaded was edited, less what's about characters hidden as spoilers
export const unusualSigns = computed((): Unusual[] =>
  save.value ? unusual(save.value).filter(({ who }) => !who || !hideSpoilers.value || met.value.includes(who)) : [],
)
