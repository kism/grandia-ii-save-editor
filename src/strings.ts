// Every piece of UI text goes through t(), keyed by its English, so the code still reads as English and a string with
// no translation shows in English. Word order differs between languages, so values go in as {name} placeholders:
// t('Loaded {file}', { file }). No DOM until loadLanguage(), so save.ts and file.ts use it too. index.html's text is
// marked data-t and translated by translatePage.
// A language's table is two halves: the game's own text (src/i18n/<lang>.json, item, magic and skill names and
// descriptions, rooms and areas, ripped from the PC version by scripts/extract-assets.py) and the editor's own
// (src/i18n/ui-<lang>.ts, written by hand). tests/strings.test.ts checks every t() key has a translation.

// Each in its own language, for the Language menu
export const LANGUAGES = { en: 'English', fr: 'Français', de: 'Deutsch', ja: '日本語' }
export type Language = keyof typeof LANGUAGES

// What loadLanguage picked; English until then, and in Node
export let language: Language = 'en'
let table: Record<string, string> = {}

// Numbered fields (Holy Egg 3, Holy Egg 3 Level, Skill 2 Book) share one key per pattern ({name} {n} Level), with the
// name translated on its own
const NUMBERED = /^(.+?) (\d+)( \w+)?$/

export const t = (en: string, vars: Record<string, string | number> = {}): string => {
  const numbered = !(en in table) && NUMBERED.exec(en)
  if (numbered) return t(`{name} {n}${numbered[3] ?? ''}`, { name: t(numbered[1]), n: numbered[2] })
  return (table[en] ?? en).replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole))
}

const isLanguage = (lang: string | null): lang is Language => !!lang && lang in LANGUAGES

// The page's language: ?lang= (a link to one), else the one picked before (remembered), else the browser's first that
// we have, else English. Loads its table (only that one, so English loads none) and sets <html lang>
export async function loadLanguage() {
  const asked = new URLSearchParams(location.search).get('lang')
  const lang =
    [asked, localStorage.getItem('lang'), ...navigator.languages.map((l) => l.slice(0, 2))].find(isLanguage) ?? 'en'
  language = lang
  document.documentElement.lang = lang
  if (lang !== 'en') {
    const [game, ui] = await Promise.all([import(`./i18n/${lang}.json`), import(`./i18n/ui-${lang}.ts`)])
    table = { ...game.default, ...ui.default }
  }
}

// The page's own text (index.html, and maps.html in the editor's window) in its language: each [data-t] element's content, inline markup and all, keyed
// by its English with the spacing collapsed, and every title, placeholder and aria-label. Touches only what has a
// translation.
export const translatePage = () => {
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
