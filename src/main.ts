import bundledSaves from 'virtual:bundled-saves'
import { version } from '../package.json'
import { start as startBitmapText, stop as stopBitmapText } from './bitmapText'
import boringCss from './boring.css?inline'
import { type Opened, openFile, SLOTS } from './file'
import { LANGUAGES, loadLanguage, t } from './strings'
import { addFile, extract } from './vmu'
import './tooltip'
import {
  ABILITIES,
  AREAS,
  abilityOptions,
  BOOK_RECORD,
  BOOKS,
  CHARACTERS,
  crcMatches,
  EGGS,
  equipOptions,
  expAgrees,
  FIELDS,
  type Field,
  formatFrames,
  fullStat,
  GROWING,
  ITEM_SAVE,
  ITEMS,
  icon,
  isPc,
  itemByRecord,
  LEVEL_EXP,
  levelFor,
  levelStats,
  limit,
  load,
  metCharacters,
  ROOMS,
  read,
  readName,
  remainingExp,
  replaceData,
  roomExists,
  roomName,
  roomPosition,
  SKILL_BONUS,
  SKILLS,
  STORY,
  skillSlotsFor,
  storyPoint,
  updateCrc,
  write,
  writeName,
} from './save'

// Top right, the Look menu: a picker window of looks, from the game's own to the plainest (style.css html[data-look]).
// Picking one applies it at once, so the page shows it behind the window. The window background drifts and the
// pickers' scroll arrows bob in all but reduce-motion (and not if the system asks for less motion); boring swaps the
// game theme and bitmapText.ts's font for the pre-theme boring.css, kept in ?css=boring. Remembered; ?css=boring
// starts it boring.
// A boring load is kept hidden until here by index.html's inline script, so the game theme doesn't flash first
// index.html's text in the page's language (strings.ts): each [data-t] element's content, inline markup and all, keyed
// by its English with the spacing collapsed, and every title, placeholder and aria-label. Touches only what has a
// translation. Before anything below reads them (the options copy their titles)
// Before anything is built: the page's language and its text (strings.ts)
const language = await loadLanguage()
const translatePage = () => {
  document.title = t(document.title)
  for (const el of document.querySelectorAll('[data-t]')) {
    const en = el.innerHTML.trim().replace(/\s+/g, ' ')
    if (t(en) !== en) el.innerHTML = t(en)
  }
  for (const el of document.querySelectorAll('[title], [placeholder], [aria-label]'))
    for (const name of ['title', 'placeholder', 'aria-label']) {
      const en = el.getAttribute(name)
      if (en && t(en) !== en) el.setAttribute(name, t(en))
    }
}
translatePage()
const LOOKS = [
  { id: 'faithful', name: t('Faithful'), note: t('Buttons are bare words, as the game draws them') },
  { id: 'borders', name: t('Buttons with borders'), note: t('Filled and outlined in yellow') },
  { id: 'reduce-motion', name: t('Reduce motion'), note: t('Outlined, and the background holds still') },
  { id: 'boring', name: t('Boring CSS'), note: t('A plain page in the system font') },
]
// Beside it, the Language menu, the same kind of picker. Picking one reloads the page in it (the page is built once, in
// one language), remembered and in the URL so a link keeps it. Leaving with edits not downloaded asks first
// (beforeunload, below)
const languageList = document.getElementById('language-list') as HTMLElement
for (const [code, name] of Object.entries(LANGUAGES)) {
  const radio = Object.assign(document.createElement('input'), {
    type: 'radio',
    name: 'language',
    value: code,
    checked: code === language,
  })
  radio.addEventListener('change', () => {
    localStorage.setItem('lang', code)
    const url = new URL(location.href)
    url.searchParams.set('lang', code)
    location.assign(url)
  })
  const label = Object.assign(document.createElement('label'), { className: 'option', lang: code })
  label.append(radio, Object.assign(document.createElement('span'), { textContent: name }))
  languageList.append(label)
}
const languageDialog = document.getElementById('language-dialog') as HTMLDialogElement
document.getElementById('language')?.addEventListener('click', () => languageDialog.showModal())
const lookDialog = document.getElementById('look-dialog') as HTMLDialogElement
const lookRadios = LOOKS.map(({ id, name, note }, i) => {
  const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'look', value: id })
  radio.addEventListener('change', () => {
    localStorage.setItem('look', id)
    applyLook(i)
  })
  const text = document.createElement('span')
  text.append(name, Object.assign(document.createElement('small'), { textContent: note }))
  const label = Object.assign(document.createElement('label'), { className: 'option' })
  label.append(radio, text)
  document.getElementById('look-list')?.append(label)
  return radio
})
document.getElementById('look')?.addEventListener('click', () => lookDialog.showModal())
const boringStyle = Object.assign(document.createElement('style'), { textContent: boringCss })
let boring: boolean | undefined
function applyCss(on: boolean) {
  if (on === boring) return
  boring = on
  const url = new URL(location.href)
  if (on) url.searchParams.set('css', 'boring')
  else url.searchParams.delete('css')
  history.replaceState(null, '', url)
  // The game sheet is a <link> once built, Vite's <style> in dev
  for (const el of document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>(
    'link[rel=stylesheet], style[data-vite-dev-id]',
  ))
    if (el.sheet) el.sheet.disabled = on
  if (on) {
    document.head.append(boringStyle)
  } else boringStyle.remove()
  pixelText.disabled = on
  applyPixelText()
}
// "Pixel-perfect text": bitmapText.ts's canvas, with the game theme only. Remembered; off by default
const pixelText = document.getElementById('pixel-text') as HTMLInputElement
pixelText.checked = localStorage.getItem('pixel-text') === '1'
function applyPixelText() {
  if (pixelText.checked && !boring) startBitmapText()
  else stopBitmapText()
}
pixelText.addEventListener('change', () => {
  localStorage.setItem('pixel-text', pixelText.checked ? '1' : '0')
  applyPixelText()
})
// A text box is :focus-visible however it was focused, so html[data-keys] tells Tab from a click: a clicked box shows
// no focus box, only the bar on the row pointed at; one reached from the keyboard keeps it (style.css)
addEventListener('pointerdown', () => delete document.documentElement.dataset.keys)
addEventListener('keydown', (e) => {
  if (e.key === 'Tab') document.documentElement.dataset.keys = ''
})
// Clicking into a box selects all of it, so typing replaces the value. The click's mouseup would collapse the
// selection focus made, so it selects again then; a click in a box that already has focus places the caret as usual
let justFocused: EventTarget | null = null
const selectable = (t: EventTarget | null): t is HTMLInputElement =>
  t instanceof HTMLInputElement && ['number', 'text', 'search'].includes(t.type)
addEventListener('focusin', (e) => {
  if (!selectable(e.target)) return
  e.target.select()
  justFocused = e.target
})
addEventListener('click', (e) => {
  if (e.target === justFocused && selectable(e.target)) e.target.select()
  justFocused = null
})
function applyLook(i: number) {
  lookRadios[i].checked = true
  document.documentElement.dataset.look = LOOKS[i].id
  applyCss(LOOKS[i].id === 'boring')
}
const lookIndex = (id: string | null) => LOOKS.findIndex((look) => look.id === id)
const savedLook = lookIndex(localStorage.getItem('look'))
applyLook(
  new URLSearchParams(location.search).get('css') === 'boring'
    ? lookIndex('boring')
    : savedLook >= 0
      ? savedLook
      : lookIndex('faithful'),
)
document.documentElement.style.visibility = ''

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const form = byId<HTMLFormElement>('editor')
const fileInput = byId<HTMLInputElement>('file')
const drop = byId<HTMLLabelElement>('drop')
const status = byId<HTMLParagraphElement>('status')
const nameInput = byId<HTMLInputElement>('name')
const downloadButton = byId<HTMLButtonElement>('download')
const resetButton = byId<HTMLButtonElement>('reset')
const changesButton = byId<HTMLButtonElement>('changes')
const changesDialog = byId<HTMLDialogElement>('changes-dialog')
const changesList = byId<HTMLUListElement>('changes-list')
const issuesButton = byId<HTMLButtonElement>('issues')
const issuesList = byId<HTMLUListElement>('issues-list')

// Per-field UI that follows the input's value. Setting .value from code fires no event, so open() and the option
// checkboxes run these after they do
const refresh: (() => void)[] = []
const refreshAll = () => {
  for (const r of refresh) r()
}
// Sets an input as if typed: through its input event, so what follows it (and the download button) sees the change
const setInput = (input: HTMLInputElement, value: string) => {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
// Each option's detail is its label's tooltip; on the checkbox too, so screen readers say it
for (const option of document.querySelectorAll<HTMLLabelElement>('.option'))
  if (option.control) option.control.title = option.title
// "Allow dangerous edits": shows the Location and Story window and frees "Game rules", which is ticked and locked
// while it's off. Game rules ticked: the game's limits apply
const dangerous = byId<HTMLInputElement>('dangerous')
const gameRules = byId<HTMLInputElement>('game-rules')
const allItems = byId<HTMLInputElement>('all-items')
const hideSpoilers = byId<HTMLInputElement>('hide-spoilers')

// One cell of /ui/digits.png, the game's tall grey digits, in DIGIT_CELLS order (digitSprites, style.css .digits i)
const DIGIT_CELLS = 'x0123456789+-/'
const digitCell = (cell: number) => {
  const i = document.createElement('i')
  i.style.setProperty('--cell', String(cell))
  return i
}

// An item's menu icon: cell `icon` of /ui/items.png (style.css .item-icon)
const itemIcon = (icon: number) => {
  const span = Object.assign(document.createElement('span'), { className: 'item-icon' })
  span.ariaHidden = 'true'
  span.style.setProperty('--icon-x', String(icon % 9))
  span.style.setProperty('--icon-y', String(Math.floor(icon / 9)))
  return span
}
// The corner menus' icons, from the item menu's: a book for Info, the map for Language, a gem for Look
byId('info').prepend(itemIcon(51))
byId('translation-note').hidden = language === 'en'
byId('version').textContent = `v${version}`
byId('info').addEventListener('click', () => byId<HTMLDialogElement>('info-dialog').showModal())
byId('language').prepend(itemIcon(45))
byId('look').prepend(itemIcon(46))

// The game's lists have no scrollbar: a yellow arrow on the top or bottom of the list's window frame, at the right,
// says there is more that way (style.css, on the dialog or window). Returns the update, for after the list changes or its dialog
// opens
const scrollArrows = (list: HTMLElement) => {
  const show = () => {
    const { scrollTop, clientHeight, scrollHeight } = list
    const frame = list.closest('dialog, .window')
    frame?.classList.toggle('more-above', scrollTop > 0)
    frame?.classList.toggle('more-below', scrollTop + clientHeight < scrollHeight - 1)
  }
  list.addEventListener('scroll', show)
  return show
}
// A picker with a search box over a fixed list of rows (Search locations, Search story): every word typed must appear
// in a row (its aria-label, else its text); Enter picks the first match. Rows close the dialog themselves when picked.
// Returns the opener, which marks the rows isCurrent says hold the value now
const searchPicker = (id: string, rows: HTMLButtonElement[], isCurrent: (i: number) => boolean) => {
  const dialog = byId<HTMLDialogElement>(`${id}-dialog`)
  const search = byId<HTMLInputElement>(`${id}-search`)
  const list = byId(`${id}-list`)
  list.append(...rows)
  const showArrows = scrollArrows(list)
  const filter = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean)
    for (const row of rows)
      row.hidden = !words.every((w) => (row.ariaLabel ?? row.textContent)?.toLowerCase().includes(w))
    showArrows()
  }
  search.addEventListener('input', filter)
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    rows.find((row) => !row.hidden)?.click()
  })
  return () => {
    search.value = ''
    filter()
    rows.forEach((row, i) => {
      row.ariaCurrent = isCurrent(i) ? 'true' : null
    })
    dialog.showModal()
    showArrows() // only measurable once shown
    search.focus()
  }
}
// Every picker dialog closes from its Close button, or a click on the backdrop (which lands on the dialog itself)
for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog.picker')) {
  dialog.querySelector('.picker-close')?.addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close()
  })
}
const showChangesArrows = scrollArrows(changesList)
// One fieldset per group, one number input per field. Egg magic and book skills have no window of their own: their
// rows are hidden (set through pickers), and each egg's and book's row in the Eggs and Books windows opens them
const WINDOW: Record<string, string> = { 'Mana Egg Magic': 'Eggs', 'Skill Books': 'Books' }
const windowOf = (f: Field) => WINDOW[f.group] ?? f.group
let lastLabel: HTMLLabelElement | undefined
const inputs = FIELDS.map((f, i) => {
  let group = form.querySelector<HTMLFieldSetElement>(`fieldset[data-group="${windowOf(f)}"]`)
  if (!group) {
    group = document.createElement('fieldset')
    group.dataset.group = windowOf(f)
    const legend = Object.assign(document.createElement('legend'), { textContent: t(windowOf(f)) })
    // style.css shows the character's portrait from the game beside the name; King Roan is Roan's face
    if (CHARACTERS.includes(f.group)) legend.dataset.face = f.group.split(' ').at(-1)?.toLowerCase()
    // and the name as the game draws it, row n of /ui/names.png; King Roan, who has none, keeps the text
    const row = CHARACTERS.indexOf(f.group)
    // (the English names: a Japanese page shows the name as text)
    if (row >= 0 && row < 6 && language !== 'ja') legend.style.setProperty('--name-row', String(row))
    group.append(legend)
    form.append(group)
  }
  const input = Object.assign(document.createElement('input'), {
    id: `field-${i}`,
    type: 'number',
    min: String(f.min ?? 0),
    max: String(limit(f, true)),
    // A float keeps every digit it was read with, so an untouched one writes back byte for byte
    step: f.type === 'f32' ? 'any' : '1',
    required: true,
  })
  // Sized to the widest value it can hold (style.css): 2 digits for items, 7 for gold, 10 for positions; while Game rules
  // is ticked, the widest the game allows (applyRules)
  input.style.setProperty('--digits', f.type === 'f32' ? '10' : String(String(limit(f, true)).length))
  // "Max HP" and the like join the row before (HP) as "HP value / max". Both get their own names, as the label's would
  // take in the slash and the values
  if (f.name.startsWith('Max ') && lastLabel) {
    const value = lastLabel.querySelector('input') as HTMLInputElement
    const pair = Object.assign(document.createElement('span'), { className: 'pair' })
    value.replaceWith(pair)
    value.setAttribute('aria-label', t(FIELDS[i - 1].name))
    input.setAttribute('aria-label', t(f.name))
    // The slash as the status screen draws it, in the digits' grey (style.css .slash)
    const slash = Object.assign(document.createElement('span'), { className: 'slash' })
    slash.append(' / ', digitCell(DIGIT_CELLS.indexOf('/')))
    pair.append(value, slash, input)
    // With Game rules, the current value isn't typed: the window's Recover fills it as an inn does
    refresh.push(() => {
      value.readOnly = gameRules.checked
    })
    // Under what the stat does, the one skill that raises it
    const { skill } = SKILL_BONUS[FIELDS[i - 1].name as keyof typeof SKILL_BONUS]
    lastLabel.title += `\n${t('Max is before equipped {skill}', { skill: t(SKILLS[skill].name) })}`
    return input
  }
  const label = document.createElement('label')
  lastLabel = label
  // The game's own item description (items.json) as a tooltip, and its menu icon: cell `icon` of /ui/items.png
  const item = ITEMS[`0x${f.offset.toString(16)}`]
  if (item) {
    label.title = t(item.description)
    // Its count as the item menu shows it, "x99" (digitSprites)
    input.dataset.prefix = 'x'
  }
  // What each stat does (dump/gamefaqs, AJoshua's Battle FAQ), as t() literals so tests/strings.test.ts sees them
  const tip = {
    HP: t('At 0, this character falls'),
    MP: t('Spent on magic'),
    SP: t('Spent on moves, refilled by hitting and being hit'),
    Level: t('Rises with EXP. The stats below follow it, as in the game'),
    EXP: t('All the experience earned so far; it sets the level'),
    'Remaining EXP': t('Experience left to the next level'),
    'Skill Slots': t('How many skills can be equipped: one, and another every 10 levels, up to 6'),
    Strength: t('Damage dealt by physical attacks'),
    Vitality: t('Defense: less damage taken from physical attacks'),
    Agility: t('How fast the icon moves along the IP bar in battle, so how often this character acts'),
    Speed: t('How fast and how far this character runs in battle'),
    Magic: t('Power of magic: more damage, more healing'),
    Mentality: t('Magic defense: less damage taken from magic'),
  }[f.name]
  if (tip) label.title = tip
  const text = document.createTextNode(t(f.name))
  // HP, MP and SP in the status screen's coloured letters, where the page's word is the game's (style.css .stat)
  if (['HP', 'MP', 'SP'].includes(f.name) && t(f.name) === f.name) {
    const stat = Object.assign(document.createElement('span'), { className: `stat stat-${f.name.toLowerCase()}` })
    stat.append(text)
    label.append(stat, input)
  } else label.append(text, input)
  if (item?.icon) label.prepend(itemIcon(item.icon))
  // Equipment, moves and magic are set through pickers below, so their number rows stay hidden: unless the value is
  // invalid (on load, or when the browser blocks a download over it), so it can be seen and fixed
  if (f.slot || f.picker) {
    label.hidden = true
    refresh.push(() => {
      label.hidden = input.validity.valid
    })
    input.addEventListener('invalid', () => {
      label.hidden = false
    })
  }
  group.append(label)
  if (f.frames) {
    const show = () => {
      text.data = input.validity.valid
        ? t('{name} ({time})', { name: t(f.name), time: formatFrames(input.valueAsNumber) })
        : t(f.name)
    }
    input.addEventListener('input', show)
    refresh.push(show)
  }
  // Items past the hand-picked ones show with "Show every item", or when the save holds an invalid value, so the
  // browser can point at what blocks the download. Only on load and toggling, so a row doesn't vanish mid-edit
  if (f.extra)
    refresh.push(() => {
      label.hidden = !allItems.checked && input.validity.valid
    })
  // Hard Mode always, books and eggs while game limits are on: a have-it-or-not checkbox. The number input stays the
  // value that is read and written; it comes back for a save that holds more than one, so that shows as invalid, not
  // clamped
  if (f.max === 1 || f.gameMax === 1) {
    const box = Object.assign(document.createElement('input'), { id: `field-${i}-box`, type: 'checkbox' })
    label.append(box)
    const sync = () => {
      const useBox = limit(f, gameRules.checked) === 1 && Number(input.value) <= 1
      box.hidden = !useBox
      input.hidden = useBox
      // An equipped egg isn't in the item count, but it is owned: ticked, and only unequipping changes that
      box.disabled = eggHeld(f)
      box.checked = box.disabled || input.value === '1'
      // The label names (and clicking it toggles) whichever is showing
      label.htmlFor = useBox ? box.id : input.id
    }
    box.addEventListener('change', () => setInput(input, box.checked ? '1' : '0'))
    input.addEventListener('input', sync)
    // Any change of equipment too. Not the box's own input event, which comes before the change event that stores its tick
    if (f.group === 'Eggs')
      form.addEventListener('input', (e) => {
        if (e.target !== box) sync()
      })
    refresh.push(sync)
  }
  return input
})

// Whole numbers as the game's menus draw them, right-aligned in its tall grey digits (digitCell), item counts led by
// its x ("x99"). Sprites in the page over the input's see-through text, so they scroll with it rather than being drawn
// on bitmapText.ts's canvas. data-digits marks an input showing them (style.css); anything else (being typed: "", "-",
// "1e") shows as text. Values set from code fire no event, so the input's own value setter redraws them too.
// A move, magic or skill level (data-stars) shows as the magic and skill menus do: a star a level, the fifth with
// "MAX" (/ui/star.png, star-max.png), and 0 as a white -. Past 5 (Game rules off), digits again
const sprite = (className: string) => Object.assign(document.createElement('i'), { className })
const digitSprites = (input: HTMLInputElement) => {
  const sprites = Object.assign(document.createElement('span'), { className: 'digits' })
  sprites.ariaHidden = 'true'
  const show = () => {
    // An item count as the item menu shows it: its x, then the number right-aligned in two digits ("x 5", "x14")
    const value = input.dataset.prefix ? input.value.padStart(2, ' ') : input.value
    const text = /^\d+$/.test(input.value) ? (input.dataset.prefix ?? '') + value : ''
    input.toggleAttribute('data-digits', text !== '')
    if (sprites.dataset.shown === text) return
    sprites.dataset.shown = text
    const level = input.dataset.stars !== undefined && /^[0-5]$/.test(text) ? Number(text) : -1
    if (level === 0) sprites.replaceChildren(Object.assign(digitCell(DIGIT_CELLS.indexOf('-')), { className: 'none' }))
    else if (level > 0)
      sprites.replaceChildren(...Array.from({ length: level }, (_, i) => sprite(i === 4 ? 'star-max' : 'star')))
    else
      sprites.replaceChildren(
        ...[...text].map((c) => (c === ' ' ? sprite('blank') : digitCell(DIGIT_CELLS.indexOf(c)))),
      )
  }
  const own = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value') as PropertyDescriptor
  Object.defineProperty(input, 'value', {
    get: () => own.get?.call(input),
    set: (v: string) => {
      own.set?.call(input, v)
      show()
    },
  })
  input.addEventListener('input', show)
  // With game limits a level isn't typed (style.css): only - +, or the arrow and page keys. Chrome reports their steps
  // as typing ("insertText 2"), so what tells them apart is the key that was pressed
  let stepping = false
  input.addEventListener('keydown', (e) => {
    stepping = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key)
  })
  input.addEventListener('beforeinput', (e) => {
    if (input.dataset.stars !== undefined && gameRules.checked && !stepping) e.preventDefault()
  })
  show()
  return sprites
}

// The game font's - and + beside each whole-number input, in place of the browser's spin buttons (style.css hides
// those and draws these, as CSS content so the label's text stays just the name; boring.css hides these instead).
// Stepped as if typed, so limits, the EXP link and change marks follow; held, they repeat. Out of the tab order and hidden from screen
// readers: the input itself is still a spin button, arrow keys included. Also the pickers' level boxes (openSlots)
const spinButtons = (input: HTMLInputElement) => {
  const spin = Object.assign(document.createElement('span'), { className: 'spin' })
  const step = (by: 1 | -1) => {
    const button = Object.assign(document.createElement('button'), {
      type: 'button',
      className: `spin-step ${by > 0 ? 'up' : 'down'}`,
      tabIndex: -1,
    })
    button.ariaHidden = 'true'
    const once = () => {
      if (input.readOnly) return
      if (by > 0) input.stepUp()
      else input.stepDown()
      setInput(input, input.value)
    }
    // Held: one step at once, then after a pause repeating, a little faster each time. Captured, so it stops on
    // release wherever the pointer is
    let timer: ReturnType<typeof setTimeout> | undefined
    button.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      button.setPointerCapture(e.pointerId)
      once()
      let delay = 120
      const repeat = () => {
        once()
        delay = Math.max(30, delay * 0.9)
        timer = setTimeout(repeat, delay)
      }
      timer = setTimeout(repeat, 400)
    })
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      button.addEventListener(type, () => clearTimeout(timer))
    return button
  }
  input.replaceWith(spin)
  spin.append(input, digitSprites(input), step(-1), step(1))
  return spin
}
// Money's SC, MC or G after the amount, as the Power Up menu draws it (style.css .spin > .money)
const MONEY: Record<string, string> = { 'Special Coins': 'sc', 'Magic Coins': 'mc', Gold: 'g' }
for (const [i, input] of inputs.entries()) {
  const f = FIELDS[i]
  if (f.picker && f.name.endsWith(' Level')) input.dataset.stars = ''
  if (f.type === 'f32') continue
  const spin = spinButtons(input)
  if (f.group === 'Currency' && MONEY[f.name]) {
    const unit = Object.assign(document.createElement('i'), { className: `money money-${MONEY[f.name]}` })
    unit.ariaHidden = 'true'
    spin.append(unit)
  }
}

// With game limits on, each character's level, EXP, Remaining EXP and Skill Slots stay in step (save.ts LEVEL_EXP,
// skillSlotsFor), as the game keeps them. Typing EXP moves the level to match; typing a level moves EXP to that level's start. Remaining EXP is
// worked out from EXP, so it's read only. A save that loads out of step shows EXP as invalid until one is edited.
// The stats follow too (followLevel), by what the game adds at each level (save.ts levelStats)
const inputFor = (group: string, name: string) => inputs[FIELDS.findIndex((f) => f.group === group && f.name === name)]
// Whether someone has this Eggs field's egg equipped. Only characters met: Millenia's slot holds the Chaos Egg from a new
// game on
const eggHeld = (f: Field) =>
  f.group === 'Eggs' &&
  metCharacters(Number(inputFor('Location', 'Story').defaultValue)).some(
    (c) => inputFor(c, 'Mana Egg').valueAsNumber === f.offset - ITEM_SAVE,
  )
// HP, MP or SP when full (save.ts fullStat)
const STATS = ['HP', 'MP', 'SP'] as const
const full = (c: string, stat: (typeof STATS)[number]) => fullStat((g, n) => inputFor(g, n).valueAsNumber, c, stat)
for (const [n, c] of CHARACTERS.entries()) {
  const level = inputFor(c, 'Level')
  const exp = inputFor(c, 'EXP')
  const remaining = inputFor(c, 'Remaining EXP')
  // Skill Slots follow the level, read only; one that loads out of step stays editable and invalid until fixed
  const slots = inputFor(c, 'Skill Slots')
  const check = () => {
    remaining.readOnly = gameRules.checked
    const fits = slots.valueAsNumber === skillSlotsFor(level.valueAsNumber)
    slots.readOnly = gameRules.checked && fits
    slots.setCustomValidity(
      gameRules.checked && !fits
        ? t('Level {level} has {n} skill slots', { level: level.value, n: skillSlotsFor(level.valueAsNumber) })
        : '',
    )
    const agrees = expAgrees(level.valueAsNumber, exp.valueAsNumber, remaining.valueAsNumber)
    exp.setCustomValidity(
      gameRules.checked && !agrees
        ? t("Doesn't fit level {level} and Remaining EXP: change EXP or Level", { level: level.value })
        : '',
    )
  }
  // What each stat has beyond its level's (Seeds, or typed) stays on top as the level moves. That, and HP, MP and SP, are
  // as last loaded or typed rather than as last shown, so passing through level 3 on the way to 30 loses nothing to the
  // limits
  const growing = GROWING.map((name) => ({ input: inputFor(c, name), beyond: 0 }))
  const current = STATS.map((stat) => ({ stat, input: inputFor(c, stat), typed: 0 }))
  let grownTo = 0
  const notes = [
    ...growing.map((g, k) => () => {
      g.beyond = g.input.valueAsNumber - levelStats(n, grownTo)[k]
    }),
    ...current.map((s) => () => {
      s.typed = s.input.valueAsNumber
    }),
  ]
  ;[...growing, ...current].forEach(({ input }, i) => {
    input.addEventListener('input', notes[i])
  })
  refresh.push(() => {
    if (level.validity.valid) grownTo = level.valueAsNumber
    for (const note of notes) note()
  })
  const followLevel = () => {
    if (level.valueAsNumber === grownTo) return
    grownTo = level.valueAsNumber
    const base = levelStats(n, grownTo)
    growing.forEach(({ input, beyond }, k) => {
      // One left empty stays so
      if (!Number.isNaN(beyond)) input.value = String(Math.max(0, Math.min(base[k] + beyond, Number(input.max))))
    })
    // Not above the new full
    for (const { stat, input, typed } of current)
      if (!Number.isNaN(typed)) input.value = String(Math.min(typed, full(c, stat)))
  }
  const set = (n: number) => {
    exp.value = String(n)
    remaining.value = String(remainingExp(n))
  }
  exp.addEventListener('input', () => {
    if (gameRules.checked && Number.isInteger(exp.valueAsNumber) && exp.valueAsNumber >= 0) {
      level.value = String(levelFor(exp.valueAsNumber))
      remaining.value = String(remainingExp(exp.valueAsNumber))
      slots.value = String(skillSlotsFor(level.valueAsNumber))
      followLevel()
    }
    check()
  })
  slots.addEventListener('input', check)
  level.addEventListener('input', () => {
    const n = level.valueAsNumber
    if (gameRules.checked && Number.isInteger(n) && n >= 1 && n <= LEVEL_EXP.length) {
      // Keep EXP if it's already within the level
      if (levelFor(exp.valueAsNumber) !== n) set(LEVEL_EXP[n - 1])
      else remaining.value = String(remainingExp(exp.valueAsNumber))
      slots.value = String(skillSlotsFor(n))
      followLevel()
    }
    check()
  })
  refresh.push(check)
}

// Location: area and room in hex, as the guide and the disc's map files name them, each with its name. Changing
// them to a room the disc has no map for is invalid (the room a save loads in is left alone). The window shows only
// while "Allow dangerous edits" is ticked; unticking it puts both back as the save had them. Moving also renames the save
// point to the new room, unless the name was already something other than the old room's
const area = inputFor('Location', 'Area')
const room = inputFor('Location', 'Room')
const locationGroup = form.querySelector('fieldset[data-group="Location"]') as HTMLFieldSetElement
const labelText = (input: HTMLInputElement) => input.labels?.[0].firstChild as Text
const hex = (n: number) => (Number.isInteger(n) ? `0x${n.toString(16).toUpperCase().padStart(2, '0')}` : '?')
// "Search locations": a modal <dialog> (centred, Esc closes, the page behind it inert) with a search box over every
// room (searchPicker). Many rooms share a name, so each row also has its area and the numbers as in the boxes, then in
// hex. Picking sets Area and Room through their input events
const locationDialog = byId<HTMLDialogElement>('location-dialog')
// A room's name, with its area's when the name doesn't already say it ("CARBO INN, Carbo Village")
const placeName = (a: number, r: number) => {
  const name = roomName(a, r) && t(roomName(a, r) as string)
  const areaName = AREAS[a] && t(AREAS[a])
  if (!name) return areaName ? t('{area}, unnamed room', { area: areaName }) : t('Unnamed room')
  return areaName && !name.toLowerCase().includes(areaName.toLowerCase())
    ? t('{room}, {area}', { room: name, area: areaName })
    : name
}
// Area and Room through their input events, so the name and position follow (followRoom)
const moveTo = (a: number, r: number) => {
  area.value = String(a)
  setInput(room, String(r))
}
const roomButtons = ROOMS.map((r) => {
  const button = Object.assign(document.createElement('button'), {
    type: 'button',
    textContent: `${placeName(r.area, r.room)} (${r.area}:${r.room}, ${hex(r.area)}:${hex(r.room)})`,
  })
  // A room with a position to put the player at (followRoom) shows its kind's icon; the kind is still searchable and
  // read out
  const position = roomPosition(r.area, r.room)
  if (position) {
    button.classList.add(position.kind.replace(' ', '-'))
    button.ariaLabel = t('{room}, {kind}', { room: button.textContent, kind: t(position.kind) })
  }
  button.addEventListener('click', () => {
    moveTo(r.area, r.room)
    locationDialog.close()
  })
  return { ...r, button }
})
byId('location-open').addEventListener(
  'click',
  searchPicker(
    'location',
    roomButtons.map((r) => r.button),
    (i) => roomButtons[i].area === area.valueAsNumber && roomButtons[i].room === room.valueAsNumber,
  ),
)
const showLocation = () => {
  const areaName = AREAS[area.valueAsNumber]
  const name = roomName(area.valueAsNumber, room.valueAsNumber)
  labelText(area).data = t('Area ({name})', { name: areaName ? t(areaName) : t('unnamed') })
  labelText(room).data = t('Room ({name})', { name: name ? t(name) : t('no name') })
  const asLoaded = area.value === area.defaultValue && room.value === room.defaultValue
  room.setCustomValidity(
    asLoaded || roomExists(area.valueAsNumber, room.valueAsNumber) ? '' : t('The game has no such room in this area'),
  )
}
let shownRoomName: string | undefined
// The player goes to the new room's save point, else its entrance: spots the game itself puts you on
const position = ['X', 'Y', 'Z'].map((axis) => inputFor('Location', axis))
const followRoom = () => {
  const name = roomName(area.valueAsNumber, room.valueAsNumber)
  if (name && nameInput.value === shownRoomName) nameInput.value = name
  shownRoomName = name ?? shownRoomName
  // Back in the room the save loaded in (as unticking does): back to the spot it had
  if (area.value === area.defaultValue && room.value === room.defaultValue)
    for (const input of position) input.value = input.defaultValue
  else
    roomPosition(area.valueAsNumber, room.valueAsNumber)?.at.forEach((v, i) => {
      position[i].value = String(v)
    })
}
for (const input of [area, room])
  input.addEventListener('input', () => {
    followRoom()
    showLocation()
  })
// Unticking "Allow dangerous edits" puts location and story back as loaded, so the hidden window can't hold a change
const revertLocation = () => {
  for (const name of ['Story', 'Area', 'Room', 'X', 'Y', 'Z']) {
    const input = inputFor('Location', name)
    input.value = input.defaultValue
  }
  // Through the input handlers too: the save point name follows, and the download button forgets the change
  setInput(area, area.defaultValue)
}
refresh.push(showLocation, () => {
  shownRoomName = roomName(area.valueAsNumber, room.valueAsNumber)
  locationGroup.hidden = !dangerous.checked
})

// Equipment: each character window's Equipment button (showing what is equipped) opens a picker like Search
// locations: the six slots, and below them what can go in the chosen one (save.ts equipOptions: with game limits, only
// what the game lets that character equip). Picking sets the slot's hidden number input to the item's record number
const equipDialog = byId<HTMLDialogElement>('equip-dialog')
const equipSlots = byId('equip-slots')
const equipList = byId('equip-list')
const showEquipArrows = scrollArrows(equipList)
type Slot = { field: (typeof FIELDS)[number]; input: HTMLInputElement }
let equipping = { character: 0, slots: [] as Slot[], slot: 0 }
const itemRow = (record: number, text?: string) => {
  const item = itemByRecord(record)
  text ??= item ? t(item.name) : t('Unknown item {record}', { record })
  // No tooltip: the list shows each item's description under it, and the slot's item is highlighted there
  const button = Object.assign(document.createElement('button'), { type: 'button' })
  button.append(...(item ? [itemIcon(item.icon)] : []), text)
  return button
}
const showSlots = () =>
  equipSlots.replaceChildren(
    ...equipping.slots.map(({ field, input }, j) => {
      const record = input.valueAsNumber
      const button = itemRow(
        record,
        t('{slot}: {item}', {
          slot: t(field.name),
          item: record ? t(itemByRecord(record)?.name ?? t('item {record}', { record })) : t('nothing'),
        }),
      )
      button.ariaPressed = String(j === equipping.slot)
      button.addEventListener('click', () => {
        equipping.slot = j
        showSlots()
        showItems()
      })
      return button
    }),
  )
const showItems = () => {
  const { field, input } = equipping.slots[equipping.slot]
  const records = [0, ...equipOptions(equipping.character, field.slot ?? 0, gameRules.checked)]
  equipList.replaceChildren(
    ...records.map((record) => {
      const button = record ? itemRow(record) : itemRow(0, t('Nothing'))
      const description = record ? t(itemByRecord(record)?.description ?? '') : ''
      if (description) button.append(Object.assign(document.createElement('small'), { textContent: description }))
      button.ariaCurrent = record === input.valueAsNumber ? 'true' : null
      button.addEventListener('click', () => {
        const heldBefore = FIELDS.map(eggHeld)
        setInput(input, String(record))
        // With game limits, eggs move between the slot and the items, as in the game: one equipped leaves the count,
        // one taken off joins it
        if (gameRules.checked)
          FIELDS.forEach((f, i) => {
            const held = eggHeld(f)
            if (held !== heldBefore[i]) setInput(inputs[i], held ? '0' : '1')
          })
        showSlots()
        showItems()
      })
      return button
    }),
  )
  showEquipArrows()
}
for (const [n, c] of CHARACTERS.entries()) {
  const slots = FIELDS.flatMap((field, i) => (field.group === c && field.slot ? [{ field, input: inputs[i] }] : []))
  const open = Object.assign(document.createElement('button'), { type: 'button', className: 'equip-open' })
  const summary = () => {
    const icons = slots.flatMap(({ input }) => {
      const item = itemByRecord(input.valueAsNumber)
      return item && input.valueAsNumber ? [itemIcon(item.icon)] : []
    })
    open.replaceChildren(t('Equipment'), ...icons)
  }
  open.addEventListener('click', () => {
    equipping = { character: n, slots, slot: 0 }
    byId('equip-title').textContent = t("{who}'s equipment", { who: t(c) })
    showSlots()
    showItems()
    equipDialog.showModal()
    equipList.scrollTop = 0
    showEquipArrows() // only measurable once shown
    ;(equipSlots.firstElementChild as HTMLElement | null)?.focus()
  })
  for (const { input } of slots) input.addEventListener('input', summary)
  refresh.push(summary)
  form.querySelector(`fieldset[data-group="${c}"]`)?.append(open)
}

// Moves, Mana Egg magic and skill books: a picker of slots, each an ability (save.ts ABILITIES or SKILLS) chosen from a
// list, and its level. They stand in for the slots' hidden id and level inputs, which they set through their input
// events. A character's equipped skills use the same dialog, one list per slot
const slotsDialog = byId<HTMLDialogElement>('slots-dialog')
const slotsList = byId('slots-list')
const showSlotsArrows = scrollArrows(slotsList)
type Names = Record<string, { name: string; description: string }>
// A labelled select of [value, text, tooltip] choices, plus the current value if it isn't one of them
const choiceSelect = (
  label: string,
  choices: [string, string, string][],
  current: string,
  onChange: (v: string) => void,
) => {
  const select = document.createElement('select')
  select.ariaLabel = label
  if (!choices.some(([v]) => v === current)) choices.push([current, t('Unknown ({value})', { value: current }), ''])
  select.append(
    ...choices.map(([value, textContent, title]) =>
      Object.assign(document.createElement('option'), { value, textContent, title }),
    ),
  )
  select.value = current
  select.addEventListener('change', () => onChange(select.value))
  return select
}
// Narrow for an egg's or a book's (short names, one level each: style.css .narrow); full width for moves and equipped
// skills, whose lists run longer
const showSlotsDialog = (title: string, rows: HTMLElement[], narrow = false) => {
  byId('slots-title').textContent = title
  slotsDialog.classList.toggle('narrow', narrow)
  slotsList.replaceChildren(...rows)
  slotsDialog.showModal()
  slotsList.scrollTop = 0
  showSlotsArrows() // only measurable once shown
}
const slotRow = (...children: (Node | string)[]) => {
  const row = Object.assign(document.createElement('div'), { className: 'slot-row' })
  row.append(...children)
  return row
}
// With game limits, a slot's list holds just the ability the game puts there, so it is shown but can't change (and
// one the game wouldn't put there is labelled as such). Without, any ability of the kind
const openSlots = (title: string, group: string, prefix: string, kind: 'moves' | 'magic' | 'skills', n: number) => {
  const names: Names = kind === 'skills' ? SKILLS : ABILITIES
  const label = (a: number) => (a ? t(names[a]?.name ?? t('Unknown ({value})', { value: a })) : t('None'))
  const ids = FIELDS.flatMap((f, i) =>
    f.group === group && f.picker && f.name.startsWith(`${prefix} `) && !f.name.endsWith(' Level')
      ? [{ name: f.name, id: inputs[i], level: inputFor(group, `${f.name} Level`) }]
      : [],
  )
  showSlotsDialog(
    title,
    ids.map(({ name, id, level }, j) => {
      const options = abilityOptions(kind, n, j, gameRules.checked)
      const choices = options.map((a): [string, string, string] => [
        String(a),
        label(a),
        t(names[a]?.description ?? ''),
      ])
      const current = id.valueAsNumber
      if (!options.includes(current))
        choices.push([String(current), t("{name} (not the game's)", { name: label(current) }), ''])
      const select = choiceSelect(t(name), choices, id.value, (v) => setInput(id, v))
      select.disabled = choices.length === 1
      const levelBox = Object.assign(document.createElement('input'), {
        type: 'number',
        min: '0',
        max: level.max,
        value: level.value,
        required: true,
      })
      levelBox.ariaLabel = t('{name} level', { name: t(name) })
      levelBox.dataset.stars = ''
      levelBox.addEventListener('input', () => setInput(level, levelBox.value))
      const row = slotRow(select, t('Lv'), levelBox)
      spinButtons(levelBox)
      return row
    }),
    kind !== 'moves',
  )
}
// A character's six equipped skills: each a book slot and which of the book's skills, picked together from every
// book's skills (with game limits, only those learned: level 1 or more). Read when opened, so book edits show.
// With game limits, only the first Skill Slots slots: the game ignores the rest (neither shows nor uses them, but keeps
// them when it saves). A later slot holding a skill still shows, so it can be emptied. And each book's skill goes to one
// slot of one character (the same skill from another book is a separate one): one held elsewhere is disabled, saying
// whose it is, unless it's the slot's own
const skillSlots = CHARACTERS.flatMap((who) =>
  Array.from({ length: 6 }, (_, j) => ({
    who,
    j,
    book: inputFor(who, `Skill ${j + 1} Book`),
    which: inputFor(who, `Skill ${j + 1}`),
  })),
)
const openSkills = (c: string) => {
  const slots = inputFor(c, 'Skill Slots').valueAsNumber
  const choices: [string, string, string][] = [['0:0', t('None'), '']]
  BOOKS.forEach((book, i) => {
    for (let j = 0; j < 6; j++) {
      const skill = SKILLS[inputFor('Skill Books', `${book} ${j + 1}`).value]
      const level = inputFor('Skill Books', `${book} ${j + 1} Level`).valueAsNumber
      if (skill && (level > 0 || !gameRules.checked))
        choices.push([
          `${BOOK_RECORD + i}:${j}`,
          t('{skill} Lv {level} ({book})', { skill: t(skill.name), level, book: t(book) }),
          t(skill.description),
        ])
    }
  })
  // An empty slot's "which" byte may be anything
  const held = (s: (typeof skillSlots)[number]) => (s.book.valueAsNumber ? `${s.book.value}:${s.which.value}` : '0:0')
  const selects: { j: number; select: HTMLSelectElement }[] = []
  const mark = () => {
    for (const { j, select } of selects)
      for (const option of select.options) {
        const other = skillSlots.find(
          (s) => (s.who !== c || s.j !== j) && option.value !== '0:0' && held(s) === option.value,
        )
        option.dataset.text ??= option.textContent ?? ''
        option.disabled = gameRules.checked && !!other && !option.selected
        option.textContent = other
          ? t('{skill}, {holder}', {
              skill: option.dataset.text,
              holder: other.who === c ? t('Skill {n}', { n: other.j + 1 }) : t("{who}'s", { who: t(other.who) }),
            })
          : option.dataset.text
      }
  }
  showSlotsDialog(
    t("{who}'s skills", { who: t(c) }),
    Array.from({ length: 6 }, (_, j) => {
      const book = inputFor(c, `Skill ${j + 1} Book`)
      const which = inputFor(c, `Skill ${j + 1}`)
      const unused = j >= slots
      if (unused && gameRules.checked && !book.valueAsNumber) return []
      const select = choiceSelect(t('Skill {n}', { n: j + 1 }), [...choices], held({ who: c, j, book, which }), (v) => {
        const [b, s] = v.split(':')
        setInput(book, b)
        setInput(which, s)
        mark()
      })
      selects.push({ j, select })
      return [unused ? slotRow(select, ` ${t('unused: past Skill Slots')}`) : slotRow(select)]
    }).flat(),
  )
  mark()
}
const pickerButton = (text: string, onClick: () => void) => {
  const button = Object.assign(document.createElement('button'), { type: 'button', className: 'picker-open' })
  button.append(text)
  button.addEventListener('click', onClick)
  return button
}
// "Max": everything in a window at the game's limit, whether or not Game rules is ticked: gold and coins, books and
// eggs owned, a character's level (EXP follows), stats and skill slots, and the level of every move, spell and skill a
// slot holds. Equipment (equipped eggs included), equipped skills and item counts (no Max in the item windows) are left alone. Set as if typed,
// so the change marks, Reset all and the level/EXP link all follow
const maxButton = (group: string) => {
  const targets = FIELDS.flatMap((f, i) => {
    if (windowOf(f) !== group || f.slot || f.picker === 'equipped') return []
    if (f.gameMax === undefined) return []
    const id = f.picker && f.name.endsWith(' Level') ? inputFor(f.group, f.name.slice(0, -' Level'.length)) : undefined
    return [{ f, input: inputs[i], id }]
  })
  if (!targets.length) return []
  const button = pickerButton(t('Max!'), () => {
    for (const { f, input, id } of targets)
      if ((!f.extra || allItems.checked) && (!id || id.valueAsNumber) && !eggHeld(f))
        setInput(input, String(limit(f, true)))
  })
  button.title = t("Everything in this window at the game's limit")
  button.ariaLabel = t('Max {window}', { window: t(group) })
  return [button]
}
// A character's "Recover": HP, MP and SP full, as an inn leaves them (save.ts fullStat: each stored max plus equipped
// Life Up, Magic Power or Special Power). Shown only while one is below that (showRecover, from showChanges)
const recoverButton = (c: string) => {
  if (!CHARACTERS.includes(c)) return []
  const button = pickerButton(t('Recover'), () => {
    for (const stat of STATS) setInput(inputFor(c, stat), String(full(c, stat)))
    // Recover hides itself, so focus stays in the window
    button.closest('fieldset')?.querySelector<HTMLElement>('.window-actions button:not([hidden])')?.focus()
  })
  button.classList.add('window-recover')
  button.dataset.character = c
  button.hidden = true
  button.title = t(
    'HP, MP and SP full, as an inn leaves them: each max plus equipped Life Up, Magic Power or Special Power',
  )
  button.ariaLabel = t('Recover {window}', { window: t(c) })
  return [button]
}
const showRecover = () => {
  for (const button of form.querySelectorAll<HTMLButtonElement>('.window-recover')) {
    const c = button.dataset.character ?? ''
    button.hidden = !STATS.some((stat) => inputFor(c, stat).valueAsNumber < full(c, stat))
  }
}
// Each character's Equipment, then Moves and Skills on a row under it
for (const [n, c] of CHARACTERS.entries()) {
  const group = form.querySelector(`fieldset[data-group="${c}"]`) as HTMLFieldSetElement
  const row = Object.assign(document.createElement('div'), { className: 'button-row' })
  row.append(
    pickerButton(t('Moves'), () => openSlots(t("{who}'s moves", { who: t(c) }), c, 'Move', 'moves', n)),
    pickerButton(t('Skills'), () => openSkills(c)),
  )
  group.append(group.querySelector('.equip-open') as HTMLButtonElement, row)
}
// Top right of every window, by its title: Max! where there is something to max, and Reset while anything in the
// window differs from the loaded save (showChanges shows it). Reset puts the window's values back as Reset all does
for (const group of form.querySelectorAll<HTMLFieldSetElement>('fieldset[data-group]')) {
  const name = group.dataset.group ?? ''
  const reset = pickerButton(t('Reset'), () => {
    for (const input of [nameInput, ...inputs]) if (group.contains(input)) input.value = input.defaultValue
    refreshAll()
    unsaved = showChanges()
    // Reset hides itself, so focus stays in the window
    group.querySelector<HTMLElement>('.window-actions button:not([hidden])')?.focus()
  })
  reset.classList.add('window-reset')
  reset.hidden = true
  reset.title = t('Everything in this window back as loaded')
  reset.ariaLabel = t('Reset {window}', { window: t(name) })
  const actions = Object.assign(document.createElement('div'), { className: 'window-actions' })
  actions.append(reset, ...recoverButton(name), ...maxButton(name))
  group.querySelector('legend')?.after(actions)
}
// Each egg's magic (18 spell slots) and each book's skills (6) from a button on its row. The row's inputs keep just the
// item's name, which the label would otherwise take the button's into
const rowButton = (group: string, item: string, text: string, onClick: () => void) => {
  const input = inputFor(group, item)
  for (const control of input.labels?.[0].querySelectorAll('input') ?? []) control.ariaLabel = t(item)
  const button = Object.assign(document.createElement('button'), { type: 'button', className: 'row-open' })
  button.textContent = t(text)
  button.ariaLabel = t('{item} {what}', { item: t(item), what: t(text).toLowerCase() })
  button.addEventListener('click', onClick)
  // Before the input's - and + wrapper, not inside it
  ;(input.closest('.spin') ?? input).before(button)
}
for (const [i, egg] of EGGS.entries())
  rowButton('Eggs', `${egg} Egg`, 'Magic', () =>
    openSlots(t('{egg} magic', { egg: t(`${egg} Egg`) }), 'Mana Egg Magic', `${egg} Egg`, 'magic', i),
  )
for (const [i, book] of BOOKS.entries())
  rowButton('Books', book, 'Skills', () => openSlots(t(book), 'Skill Books', book, 'skills', i))

// Story progress: shown in Metadata as the last story point reached, named by the guide where it can be, and the room
// that sets it (only ever what the player has seen, so no spoiler). Editable in the Location and Story window
const storyOutput = byId<HTMLOutputElement>('story')
const storyInput = inputFor('Location', 'Story')
const storyCurrent = byId<HTMLOutputElement>('story-current')
// "Elena joined the party at CARBO VILLAGE (3200)": the last story point reached, the guide's words where it has them
// With allRooms, every room that sets it ("at X or Y"), for the Search story rows; else only the first, which is
// where the player was
const storyLabel = (at: number, allRooms = false) => {
  const point = storyPoint(at)
  const rooms = point?.rooms.slice(0, allRooms ? undefined : 1) ?? []
  const where = rooms.length ? rooms.map((r) => placeName(...r)).join(t(' or ')) : t('no room')
  const event = point?.event ?? t('A scene')
  const text = !point
    ? t('Before the story')
    : point.exact
      ? t('{event} at {where}', { event, where })
      : t('After: {event} at {where}', { event, where })
  return t('{text} ({hex})', { text, hex: at.toString(16).toUpperCase().padStart(4, '0') })
}
// Top right, Saves: the saves shipped with the site (scripts/bundled-saves.ts), what each holds read at build time,
// in a search picker. A row reads "room · story event" (the event without its place, which the room already says),
// then play time and Ryudo's level; More info (remembered) adds who has joined as the battle meter's heads, the
// location as the location search words it, and the money. A row opens its save as if dropped, so unsaved edits ask
// first
const savesDialog = byId<HTMLDialogElement>('saves-dialog')
const savesMore = byId<HTMLInputElement>('saves-more')
const storyEvent = (at: number) => {
  const point = storyPoint(at)
  if (!point) return t('Before the story')
  const event = point.event ?? t('A scene')
  return point.exact ? event : t('After: {event}', { event })
}
const bundledFile = async ({ url, name }: (typeof bundledSaves)[number]) =>
  new File([await (await fetch(url)).arrayBuffer()], name)
const saveRows = bundledSaves.map((save) => {
  const button = Object.assign(document.createElement('button'), { type: 'button', className: 'saves-row' })
  const cell = (text: string, className = '') =>
    Object.assign(document.createElement('span'), { textContent: text, className })
  const name = roomName(save.area, save.room)
  const more = cell('', 'saves-more')
  for (const c of metCharacters(save.story)) {
    const head = cell('', 'party-icon')
    head.title = t(c)
    head.style.setProperty('--i', String(CHARACTERS.indexOf(c)))
    more.append(head)
  }
  // An amount, then the game's own label for it (public/ui/money-*.png), named for screen readers
  // An amount as the game's Power Up menu shows money: its tall grey digits (digitCell) with the label against the
  // last. The number stays as text, for screen readers and the boring look (style.css hides it)
  const money = (v: number, label: string, name: string) => {
    const span = cell('', 'money-amount')
    const digits = cell('', 'money-digits')
    digits.ariaHidden = 'true'
    digits.append(...[...String(v)].map((c) => digitCell(DIGIT_CELLS.indexOf(c))))
    const img = cell('', `money money-${label}`)
    img.role = 'img'
    img.ariaLabel = t(name)
    span.append(cell(`${v.toLocaleString(language)} `, 'money-text'), digits, img)
    return span
  }
  more.append(
    cell(`(${save.area}:${save.room}, ${hex(save.area)}:${hex(save.room)})`),
    money(save.gold, 'g', 'Gold'),
    money(save.special, 'sc', 'Special Coins'),
    money(save.magic, 'mc', 'Magic Coins'),
  )
  button.append(
    cell(`${name ? t(name) : save.point} · ${storyEvent(save.story)}`),
    cell(formatFrames(save.frames)),
    cell(String(save.level)),
    more,
  )
  button.addEventListener('click', async () => {
    const target = replacing
    savesDialog.close()
    const file = await bundledFile(save)
    if (target) replaceSave(target, file)
    else open(file)
  })
  return button
})
const openSaves = searchPicker('saves', saveRows, (i) => original?.name === bundledSaves[i].name)
const savesList = byId('saves-list')
const showSavesMore = () => {
  savesDialog.classList.toggle('more', savesMore.checked)
  savesList.dispatchEvent(new Event('scroll')) // the arrows (scrollArrows) follow the taller rows
}
savesMore.checked = localStorage.getItem('saves-more') === '1'
savesMore.addEventListener('change', () => {
  localStorage.setItem('saves-more', savesMore.checked ? '1' : '0')
  showSavesMore()
})
showSavesMore()
byId('saves').hidden = !bundledSaves.length
// The title screen's quill, not a menu item: its own image over item-icon's box (style.css)
const quill = itemIcon(0)
quill.classList.add('saves-icon')
byId('saves').prepend(quill)
byId('saves').addEventListener('click', openSaves)

// A Dreamcast save's VMU window (toolbar VMU): the Grandia II saves on its VMU image, or the one .VMS or .dci, each to
// edit, or to replace with an example save (the Saves window, picking for it) or a file. The replacement keeps the
// target's header and icon (replaceData), and the card reopens at that save with Download lit until it's downloaded
const cardButton = byId<HTMLButtonElement>('card')
const cardDialog = byId<HTMLDialogElement>('card-dialog')
const cardList = byId('card-list')
const cardFile = byId<HTMLInputElement>('card-file')
const cardPick = byId<HTMLButtonElement>('card-pick')
// A VMU image open with no save picked yet (open)
let picking = false
const showCardArrows = scrollArrows(cardList)
// Which save the Saves window is picking a replacement for, while it is
let replacing: string | undefined
const savesReplacing = byId('saves-replacing')
savesDialog.addEventListener('close', () => {
  replacing = undefined
  savesReplacing.hidden = true
})

// Into an empty slot (card.empty) the save goes as a new file, under its own header if it's a Dreamcast save, else
// under the first Grandia II save's on the card (for the icon)
async function replaceSave(target: string, source: File) {
  if (!original) return
  const { card, local, name } = original
  const fresh = !!card?.empty.includes(target)
  try {
    const from = openFile(new Uint8Array(await source.arrayBuffer())).vms
    let file: Uint8Array<ArrayBuffer>
    if (card && fresh) {
      file = card.raw.slice()
      addFile(file, target, replaceData(isPc(load(from)) ? openFile(card.raw, card.saves[0]).vms : from, from))
    } else {
      const into = card ? openFile(card.raw, target) : original
      file = into.pack(replaceData(into.vms, from))
    }
    if (await open(new File([file], name), { local, pick: card && target, replaced: true })) {
      status.textContent = fresh
        ? t('Put {file} in {save}. Download to keep it', { save: target, file: source.name })
        : t('Replaced {save} with {file}. Download to keep it', { save: target, file: source.name })
      // Still open after File or an example save: show the slot's new save point
      if (cardDialog.open) openCard()
    }
  } catch (e) {
    // The VMU window stays open after File or an example save; close it so the reason shows
    cardDialog.close()
    const reason = e instanceof Error ? e.message : String(e)
    status.textContent = fresh
      ? t('Could not put {file} in {save}: {reason}', { save: target, file: source.name, reason })
      : t('Could not replace {save}: {reason}', { save: target, reason })
  }
}

function openCard() {
  if (!original) return
  const { card, local, name: fileName, vms } = original
  const button = (text: string, label: string, onClick: () => void, close = true) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'change-reset' })
    b.textContent = text
    b.ariaLabel = label
    b.addEventListener('click', () => {
      if (close) cardDialog.close()
      onClick()
    })
    return b
  }
  // A card's saves and empty slots in slot order
  const rows = card ? [...card.saves, ...card.empty].sort() : [fileName]
  cardList.replaceChildren(
    ...rows.map((save) => {
      const item = Object.assign(document.createElement('li'), { className: 'change-entry' })
      const empty = !!card?.empty.includes(save)
      const current = !card || (!picking && save === card.name)
      // As the game's save menu numbers it, and its save point name as its load menu shows it
      const slot = SLOTS.indexOf(save)
      const label = slot < 0 ? save : t('Slot {n} ({save})', { n: slot + 1, save })
      let point = ''
      try {
        if (!empty) point = readName(load(card ? openFile(card.raw, save).vms : vms))
      } catch {}
      const text = empty
        ? t('{save}: empty', { save: label })
        : point
          ? t('{save}: {point}', { save: label, point })
          : label
      item.append(
        Object.assign(document.createElement('span'), {
          className: 'change-value',
          textContent: text,
        }),
      )
      // The open save says so where the others have Edit (style.css .card-open lines it up with the buttons)
      if (current)
        item.append(Object.assign(document.createElement('span'), { className: 'card-open', textContent: t('(open)') }))
      else if (!empty)
        item.append(
          button(t('Edit'), t('Edit {save}', { save }), () =>
            open(new File([card.raw], fileName), { local, pick: save, replaced: original?.replaced }),
          ),
        )
      // The card's copy, as a .VMS: what this editor opens, and what the VMU window can put back in a slot.
      // ponytail: the open save's edits aren't in it; the toolbar's Download has them
      if (card && !empty)
        item.append(
          button(
            t('Download'),
            t('Download {save}', { save }),
            () => {
              const a = document.createElement('a')
              a.href = URL.createObjectURL(new Blob([new Uint8Array(extract(card.raw, save))]))
              a.download = `${save}.VMS`
              a.click()
              URL.revokeObjectURL(a.href)
            },
            false,
          ),
        )
      // What can go into the slot, behind its Replace (Set when empty): on a line of its own under it after the game's
      // hand pointing up (style.css .card-into), one slot's at a time
      const into = Object.assign(document.createElement('span'), {
        className: 'card-into',
        id: `card-into-${save}`,
        hidden: true,
      })
      const arrow = document.createElement('i')
      arrow.ariaHidden = 'true'
      into.append(arrow)
      const toggle = button(
        empty ? t('Set') : t('Replace'),
        empty ? t('Set {save}', { save }) : t('Replace {save}', { save }),
        () => {
          const show = into.hidden
          for (const other of cardList.querySelectorAll<HTMLElement>('.card-into')) other.hidden = true
          for (const other of cardList.querySelectorAll('[aria-controls^="card-into-"]'))
            other.setAttribute('aria-expanded', 'false')
          into.hidden = !show
          toggle.setAttribute('aria-expanded', String(show))
          showCardArrows()
        },
        false,
      )
      toggle.setAttribute('aria-expanded', 'false')
      toggle.setAttribute('aria-controls', into.id)
      item.append(toggle, into)
      if (bundledSaves.length)
        into.append(
          button(
            t('Example save'),
            empty ? t('Put an example save in {save}', { save }) : t('Replace {save} with an example save', { save }),
            () => {
              openSaves()
              replacing = save
              savesReplacing.textContent = empty
                ? t('Pick the save to put in {save}', { save })
                : t('Pick the save to put in place of {save}', { save })
              savesReplacing.hidden = false
            },
            // The Saves window opens over this one, which then shows the slot's new save, as after File
            false,
          ),
        )
      into.append(
        button(
          t('File'),
          empty ? t('Put a file in {save}', { save }) : t('Replace {save} with a file', { save }),
          () => {
            cardFile.dataset.target = save
            cardFile.value = ''
            cardFile.click()
          },
          false,
        ),
      )
      return item
    }),
  )
  // Already open after a replacement (File and Example save keep the window open): just its list redrawn
  if (!cardDialog.open) cardDialog.showModal()
  showCardArrows()
}
cardButton.addEventListener('click', openCard)
cardPick.addEventListener('click', openCard)
cardFile.addEventListener('change', () => {
  const file = cardFile.files?.[0]
  if (file && cardFile.dataset.target) replaceSave(cardFile.dataset.target, file)
})
// "Search story", under "Allow dangerous edits": any point the scripts set, in order (searchPicker).
// ponytail: a loaded value that isn't one of them has no row; Reset all brings it back
const storyDialog = byId<HTMLDialogElement>('story-dialog')
const storyButtons = STORY.map(({ at }) => {
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: storyLabel(at, true) })
  button.addEventListener('click', () => {
    setInput(storyInput, String(at))
    storyDialog.close()
    offerRooms()
  })
  return button
})
byId('story-open').addEventListener(
  'click',
  searchPicker('story', storyButtons, (i) => STORY[i].at === storyInput.valueAsNumber),
)
// After picking a story point, a popup offers to move to a room that sets it: the one room/story pairing the game is
// known to produce. Not when the save is in one already
const storyMoveDialog = byId<HTMLDialogElement>('story-move-dialog')
const offerRooms = () => {
  const rooms = storyPoint(storyInput.valueAsNumber)?.rooms ?? []
  if (!rooms.length || rooms.some(([a, r]) => a === area.valueAsNumber && r === room.valueAsNumber)) return
  byId('story-rooms').replaceChildren(
    ...rooms.map(([a, r]) => {
      const button = Object.assign(document.createElement('button'), {
        type: 'button',
        textContent: t('Go to {place}', { place: placeName(a, r) }),
      })
      button.addEventListener('click', () => {
        moveTo(a, r)
        storyMoveDialog.close()
      })
      return button
    }),
  )
  storyMoveDialog.showModal()
}
const showStory = () => {
  storyOutput.value = storyCurrent.value = storyLabel(storyInput.valueAsNumber)
}
storyInput.addEventListener('input', showStory)
refresh.push(showStory)

// Spoiler protection: a character's window shows once the story (as loaded) has reached them (one Roan at a time),
// unless unticked. A window holding an invalid value shows anyway, so the browser can point at what blocks the download
refresh.push(() => {
  const met = metCharacters(Number(storyInput.defaultValue))
  for (const c of CHARACTERS) {
    const group = form.querySelector(`fieldset[data-group="${c}"]`) as HTMLFieldSetElement
    group.hidden = hideSpoilers.checked && !met.includes(c) && !group.querySelector(':invalid')
  }
})

// Game limits, while "Game rules" is ticked: fields with a gameMax (books, eggs) cap at what regular play allows. The
// native max flags values over it and blocks the download; write() checks again
const applyRules = () => {
  FIELDS.forEach((f, i) => {
    inputs[i].max = String(limit(f, gameRules.checked))
    if (f.type === 'f32') return
    inputs[i].style.setProperty('--digits', String(inputs[i].max.length))
  })
  refreshAll()
  showIssues()
}
dangerous.addEventListener('change', () => {
  // Ticking it says what it risks, in a popup (index.html); unticking puts the rules back on
  if (dangerous.checked) byId<HTMLDialogElement>('dangerous-dialog').showModal()
  else {
    revertLocation()
    gameRules.checked = true
  }
  gameRules.disabled = !dangerous.checked
  applyRules()
})
gameRules.addEventListener('change', applyRules)
// As the page loads, in case the browser restored the checkboxes
if (!dangerous.checked) gameRules.checked = true
gameRules.disabled = !dangerous.checked
for (const box of [allItems, hideSpoilers]) box.addEventListener('change', refreshAll)
refreshAll()

// The tab shows the loaded save's own icon (save.ts icon()), and the site's (Ryudo) otherwise
const favicon = document.querySelector('link[rel=icon]') as HTMLLinkElement
const siteIcon = favicon.href
function showIcon(view?: DataView) {
  if (!view || isPc(view)) {
    favicon.href = siteIcon
    return
  }
  const canvas = Object.assign(document.createElement('canvas'), { width: 32, height: 32 })
  canvas.getContext('2d')?.putImageData(new ImageData(icon(view), 32), 0, 0)
  favicon.href = canvas.toDataURL()
}

// The opened file's VMS, and how to pack the edit back into the same kind of file (file.ts)
// replaced: a save on it was replaced (the VMU window), so it differs from the file even with no field changed
let original: (Opened & { name: string; local?: true; replaced?: boolean }) | undefined

// local: from the SAVES folder. pick: which save on a VMU image. replaced: the file is the card as the VMU window left
// it, so only field edits ask before they're dropped. Returns whether the file loaded
type OpenOptions = { local?: true; pick?: string; replaced?: boolean }
async function open(file: File, { local, pick, replaced }: OpenOptions = {}) {
  const fieldsChanged = [nameInput, ...inputs].some((input) => input.value !== input.defaultValue)
  if (
    (replaced ? fieldsChanged : unsaved) &&
    !confirm(t("Discard your changes to {file}? They haven't been downloaded.", { file: original?.name ?? '' }))
  ) {
    fileInput.value = ''
    return false
  }
  try {
    const opened = openFile(new Uint8Array(await file.arrayBuffer()), pick)
    // A VMU image may hold several saves: nothing shows until one is picked in its VMU window (Pick a save reopens it)
    picking = !!opened.card && !pick
    cardPick.hidden = !picking
    if (picking) {
      // So the fields left from the last save count as unchanged (replaceSave asks before discarding changes)
      for (const input of [nameInput, ...inputs]) input.value = input.defaultValue
      original = { ...opened, name: file.name, local }
      unsaved = false
      showIcon()
      form.hidden = true
      status.textContent = t('Pick a save on {file}', { file: file.name })
      openCard()
      return true
    }
    const view = load(opened.vms)
    // defaultValue is what the file had, so the form can tell when something differs from it
    FIELDS.forEach((f, i) => {
      inputs[i].defaultValue = inputs[i].value = String(read(view, f))
    })
    nameInput.defaultValue = nameInput.value = readName(view)
    original = { ...opened, name: file.name, local, replaced }
    refreshAll()
    unsaved = showChanges()
    // A span a letter, each a step along the rainbow it cycles while edits are pending (style.css)
    downloadButton.replaceChildren(
      ...[...(local ? t('Save to the SAVES folder') : t('Download edited save'))].map((c, i) => {
        const span = Object.assign(document.createElement('span'), { textContent: c })
        span.style.setProperty('--i', String(i))
        return span
      }),
    )
    showIcon(view)
    form.hidden = false
    status.textContent = t('Loaded {file}', { file: opened.source ?? file.name })
    // The download takes the same name, so it's easy to save over the only copy
    if (!local) status.textContent += t('. Keep a copy of the original: the download has the same name')
    if (!crcMatches(view))
      status.textContent += t(". Warning: its checksum doesn't match, so the file may be damaged. Downloading fixes it")
    // A Dreamcast save has the VMU window, which opens by itself for a fresh VMU image: it may hold several
    cardButton.hidden = isPc(view)
    return true
  } catch (e) {
    showIcon()
    form.hidden = true
    cardPick.hidden = true
    status.textContent = e instanceof Error ? e.message : String(e)
    return false
  } finally {
    // Where saves live, until one is open
    byId('help').hidden = !form.hidden
  }
}

// What differs from the loaded save: each changed row, the windows holding one (style.css; a picker's values have no
// visible row, so its window is what shows), the Download button, and Reset. Returns whether anything does
const fieldName = (input: HTMLInputElement) => {
  const name = input.ariaLabel || input.labels?.[0]?.textContent?.trim().replace(/\s+/g, ' ') || input.id
  const character = input.closest('fieldset')?.dataset.group
  return character && CHARACTERS.includes(character) ? t('{who} {field}', { who: t(character), field: name }) : name
}
function showChanges() {
  const changed = new Set<Element>()
  const changedInputs = [nameInput, ...inputs].filter((input) => input.value !== input.defaultValue)
  for (const input of changedInputs) {
    const label = input.closest('label')
    if (label) changed.add(label)
  }
  for (const label of form.querySelectorAll('fieldset label')) label.classList.toggle('changed', changed.has(label))
  for (const group of form.querySelectorAll('fieldset')) {
    group.classList.toggle('changed', group.querySelector('label.changed') !== null)
    const reset = group.querySelector<HTMLButtonElement>('.window-reset')
    if (reset) reset.hidden = !group.classList.contains('changed')
  }
  showRecover()
  const pending = changed.size > 0 || !!original?.replaced
  downloadButton.classList.toggle('changed', pending)
  downloadButton.toggleAttribute('data-own-text', pending)
  resetButton.disabled = changed.size === 0
  changesButton.hidden = changedInputs.length === 0
  changesButton.textContent = t('Changes ({n})', { n: changedInputs.length })
  if (!changedInputs.length && changesDialog.open) changesDialog.close()
  if (changesDialog.open) {
    changesList.replaceChildren(
      ...changedInputs.map((input, i) => {
        const label = fieldName(input)
        const value = document.createElement('span')
        value.className = 'change-value'
        value.textContent = t('{field}: {from} -> {to}', { field: label, from: input.defaultValue, to: input.value })
        const button = Object.assign(document.createElement('button'), {
          type: 'button',
          className: 'change-reset',
          textContent: t('Reset'),
        })
        button.ariaLabel = t('Reset {field}', { field: label })
        // The list is rebuilt, so focus goes to the row that took this one's place (or Close)
        button.addEventListener('click', () => {
          setInput(input, input.defaultValue)
          ;(
            changesList.querySelectorAll('button')[i] ?? changesDialog.querySelector<HTMLElement>('.picker-close')
          )?.focus()
        })
        const item = Object.assign(document.createElement('li'), { className: 'change-entry' })
        item.append(value, button)
        return item
      }),
    )
    showChangesArrows()
  }
  showIssues()
  return pending
}
function showIssues() {
  const invalid = [...form.querySelectorAll<HTMLInputElement>(':invalid')].filter((input) => input.willValidate)
  issuesButton.hidden = invalid.length === 0
  issuesButton.textContent = t('Issues ({n})', { n: invalid.length })
  if (!invalid.length) {
    issuesList.hidden = true
    issuesButton.ariaExpanded = 'false'
  }
  if (issuesList.hidden) return
  issuesList.replaceChildren(
    ...invalid.map((input) => {
      const label = fieldName(input)
      const button = Object.assign(document.createElement('button'), {
        type: 'button',
        className: 'issue-entry',
        textContent: t('{field}: {problem}', { field: label, problem: input.validationMessage }),
      })
      button.addEventListener('click', () => {
        issuesList.hidden = true
        issuesButton.ariaExpanded = 'false'
        input.closest('label')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        input.focus({ preventScroll: true })
      })
      const item = document.createElement('li')
      item.append(button)
      return item
    }),
  )
}
issuesButton.addEventListener('click', () => {
  issuesList.hidden = !issuesList.hidden
  issuesButton.ariaExpanded = String(!issuesList.hidden)
  if (!issuesList.hidden) showIssues()
})
changesButton.addEventListener('click', () => {
  changesDialog.showModal()
  showChanges()
})
// Edits not downloaded yet: leaving the page or opening another file asks first
let unsaved = false
form.addEventListener('input', () => {
  unsaved = showChanges()
})
resetButton.addEventListener('click', () => {
  for (const input of [nameInput, ...inputs]) input.value = input.defaultValue
  refreshAll()
  unsaved = showChanges()
})
addEventListener('beforeunload', (e) => {
  if (unsaved) e.preventDefault()
})

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  if (file) open(file)
})
drop.addEventListener('dragover', (e) => {
  e.preventDefault()
  drop.classList.add('dragging')
})
// dragleave also fires when moving over the label's own children, so only clear it on really leaving
drop.addEventListener('dragleave', (e) => {
  if (!drop.contains(e.relatedTarget as Node | null)) drop.classList.remove('dragging')
})
drop.addEventListener('drop', (e) => {
  e.preventDefault()
  drop.classList.remove('dragging')
  const file = e.dataTransfer?.files[0]
  if (file) open(file)
})

// Writes into a copy of the original bytes, so undocumented ones stay as they were
form.addEventListener('submit', (e) => {
  e.preventDefault()
  if (!original) return
  try {
    const bytes = original.vms.slice()
    const view = load(bytes)
    FIELDS.forEach((f, i) => {
      write(view, f, inputs[i].valueAsNumber, gameRules.checked)
    })
    writeName(view, nameInput.value)
    updateCrc(view)
    if (import.meta.env.DEV && original.local) return saveLocal(original.name, original.pack(bytes))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([original.pack(bytes)]))
    a.download = original.name
    a.click()
    unsaved = false
    setTimeout(() => URL.revokeObjectURL(a.href))
  } catch (err) {
    status.textContent = t('Could not save: {reason}', { reason: err instanceof Error ? err.message : String(err) })
  }
})

// `SAVES=<dir> pnpm dev` (scripts/saves-dir.ts): that folder's saves as buttons, and saving writes back into it.
// Vite leaves all this out of the build
if (import.meta.env.DEV) {
  fetch('/__saves').then(async (res) => {
    if (!res.ok || !res.headers.get('Content-Type')?.includes('json')) return
    // Every save listed at once, each spinning the game's spiral until it is read and its save point name shows, read
    // one after another down the list (slower than all at once, but they fill in in order). More than six scroll,
    // with the game's arrows
    const list = byId<HTMLElement>('local-saves-list')
    const showArrows = scrollArrows(list)
    const names = (await res.json()) as string[]
    const url = (name: string) => `/__saves/${encodeURIComponent(name)}`
    const spinners = names.map((name) => {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: name })
      const loading = Object.assign(document.createElement('i'), { className: 'loading' })
      loading.ariaHidden = 'true'
      button.append(loading)
      button.addEventListener('click', async () =>
        open(new File([await (await fetch(url(name))).arrayBuffer()], name), { local: true }),
      )
      list.append(button)
      return loading
    })
    byId('local-saves').hidden = false
    showArrows()
    for (const [i, name] of names.entries()) {
      try {
        const bytes = new Uint8Array(await (await fetch(url(name))).arrayBuffer())
        spinners[i].replaceWith(` ${readName(load(openFile(bytes).vms))}`)
      } catch {
        spinners[i].remove()
      }
    }
  })
}

async function saveLocal(name: string, bytes: Uint8Array<ArrayBuffer>) {
  const res = await fetch(`/__saves/${encodeURIComponent(name)}`, { method: 'PUT', body: new Blob([bytes]) })
  if (!res.ok) {
    status.textContent = t('Could not save: {reason}', { reason: await res.text() })
    return
  }
  const { path, backup } = await res.json()
  // The file now holds what the form shows, so nothing differs from it any more
  for (const input of [nameInput, ...inputs]) input.defaultValue = input.value
  if (original) original.replaced = false
  unsaved = showChanges()
  status.textContent = t('Saved over {path} (the original is in {backup})', { path, backup })
}

// "Open in editor" on the /saves page (scripts/saves-page.ts): ?save=<file name> opens that bundled save
const asked = bundledSaves.find((s) => s.name === new URLSearchParams(location.search).get('save'))
if (asked) open(await bundledFile(asked))
