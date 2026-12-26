/** @jsxImportSource preact */
// (above: as in saves-list.tsx, which vite.config.ts loads with this)
// One cell of /ui/digits.png, the game's tall grey digits, in CELLS order (style.css .digits i)
const CELLS = 'x0123456789+-/'
export const Digit = ({ c, class: name }: { c: string; class?: string }) => (
  <i class={name} style={{ '--cell': String(CELLS.indexOf(c)) }} />
)
