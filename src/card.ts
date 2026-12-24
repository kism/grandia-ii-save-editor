// A Dreamcast save's VMU window (toolbar VMU): the Grandia II saves on its VMU image, or the one .VMS or .dci, each to
// edit, or to replace with an example save (the Saves window, picking for it) or a file. The replacement keeps the
// target's header and icon (replaceData), and the card reopens at that save with Download lit until it's downloaded
import bundledSaves from 'virtual:bundled-saves'
import { byId, download, make, scrollArrows } from './dom'
import { type Opened, openFile, SLOTS } from './file'
import { isPc, load, readName, replaceData } from './save'
import { t } from './strings'
import { addFile, extract } from './vmu'

// The opened file's VMS, and how to pack the edit back into the same kind of file (file.ts)
// replaced: a save on it was replaced (the VMU window), so it differs from the file even with no field changed
// picking: a VMU image with no save picked yet
export type Original = Opened & { name: string; local?: true; replaced?: boolean; picking?: boolean }

// local: from the SAVES folder. pick: which save on a VMU image. replaced: the file is the card as the VMU window left
// it, so only field edits ask before they're dropped. Returns whether the file loaded
export type OpenOptions = { local?: true; pick?: string; replaced?: boolean }

// What the window needs of main.ts, which hands it over (connectCard) before anything can open the window: the save
// open now, how to open another, and the Saves window
type Host = {
  original: () => Original | undefined
  open: (file: File, options?: OpenOptions) => Promise<boolean>
  openSaves: () => void
}
let host: Host
export const connectCard = (h: Host) => {
  host = h
}

const status = byId<HTMLParagraphElement>('status')
const cardButton = byId<HTMLButtonElement>('card')
const cardDialog = byId<HTMLDialogElement>('card-dialog')
const cardList = byId('card-list')
const cardFile = byId<HTMLInputElement>('card-file')
const cardPick = byId<HTMLButtonElement>('card-pick')
const showCardArrows = scrollArrows(cardList)
// Which save the Saves window is picking a replacement for, while it is
export let replacing: string | undefined
const savesReplacing = byId('saves-replacing')
byId<HTMLDialogElement>('saves-dialog').addEventListener('close', () => {
  replacing = undefined
  savesReplacing.hidden = true
})

// Into an empty slot (card.empty) the save goes as a new file, under its own header if it's a Dreamcast save, else
// under the first Grandia II save's on the card (for the icon)
export async function replaceSave(target: string, source: File) {
  const original = host.original()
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
    if (await host.open(new File([file], name), { local, pick: card && target, replaced: true })) {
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

export function openCard() {
  const original = host.original()
  if (!original) return
  const { card, local, name: fileName, vms, picking } = original
  const button = (text: string, label: string, onClick: () => void, close = true) => {
    const b = make('button', { type: 'button', className: 'change-reset', ariaLabel: label }, text)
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
      const item = make('li', { className: 'change-entry' })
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
        make('span', {
          className: 'change-value',
          textContent: text,
        }),
      )
      // The open save says so where the others have Edit (style.css .card-open lines it up with the buttons)
      if (current) item.append(make('span', { className: 'card-open', textContent: t('(open)') }))
      else if (!empty)
        item.append(
          button(t('Edit'), t('Edit {save}', { save }), () =>
            host.open(new File([card.raw], fileName), { local, pick: save, replaced: host.original()?.replaced }),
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
              download(new Uint8Array(extract(card.raw, save)), `${save}.VMS`)
            },
            false,
          ),
        )
      // What can go into the slot, behind its Replace (Set when empty): on a line of its own under it after the game's
      // hand pointing up (style.css .card-into), one slot's at a time
      const into = make('span', {
        className: 'card-into',
        id: `card-into-${save}`,
        hidden: true,
      })
      into.append(make('i', { ariaHidden: 'true' }))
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
              host.openSaves()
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
