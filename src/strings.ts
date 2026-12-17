// Every piece of UI text goes through t(), keyed by its English, so the code still reads as English and a string with
// no translation shows in English. Word order differs between languages, so values go in as {name} placeholders:
// t('Loaded {file}', { file }). No DOM, so save.ts and file.ts use it too. index.html's text is marked data-t and
// translated by main.ts (translatePage). Names the game itself has (items, magic, skills, rooms, story) come from each
// disc's data instead, not from here.
// ponytail: English only so far; the first translation adds its table (English -> its text) here, chosen by ?lang=
// and remembered like the Look, before main.ts builds the page
const TABLE: Record<string, string> = {}

export const t = (en: string, vars: Record<string, string | number> = {}) =>
  (TABLE[en] ?? en).replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole))
