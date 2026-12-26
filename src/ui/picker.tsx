// The editor's windows: modal dialogs that share their look, their closing and the game's arrows in place of scrollbars
import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { t } from '../strings'

// An item's menu icon: cell `icon` of /ui/items.png (style.css .item-icon)
export const ItemIcon = ({ icon }: { icon: number }) => (
  <span
    class="item-icon"
    aria-hidden="true"
    style={{ '--icon-x': String(icon % 9), '--icon-y': String(Math.floor(icon / 9)) }}
  />
)

// The game's lists have no scrollbar: a yellow arrow on the top or bottom of the list's window frame, at the right, says
// there is more that way (style.css, on the dialog or window)
export const showArrows = (list: HTMLElement) => {
  const { scrollTop, clientHeight, scrollHeight } = list
  const frame = list.closest('dialog, .window')
  frame?.classList.toggle('more-above', scrollTop > 0)
  frame?.classList.toggle('more-below', scrollTop + clientHeight < scrollHeight - 1)
}

type PickerProps = {
  id: string
  open: boolean
  onClose: () => void
  // Its title bar, or for a window without one its name
  title?: string
  label?: string
  class?: string
  close?: string
  // Close has the focus on opening, not the first thing in the window
  closeFirst?: boolean
  // Beside Close
  footer?: ComponentChildren
  // As a function, built only while the window is open, afresh each time: long lists, and what should start over
  children: ComponentChildren | (() => ComponentChildren)
}
// Closes from its Close button, Esc, or a click on the backdrop (which lands on the dialog itself)
export const Picker = ({
  id,
  open,
  onClose,
  title,
  label,
  class: extra,
  close,
  closeFirst,
  footer,
  children,
}: PickerProps) => {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    if (open) dialog.current?.showModal()
    else dialog.current?.close()
  }, [open])
  // After any change, as an opening list or a filtered one is only measurable once shown
  useLayoutEffect(() => {
    if (open) for (const list of dialog.current?.querySelectorAll<HTMLElement>('.picker-list') ?? []) showArrows(list)
  })
  const button = (
    <button type="button" class="picker-close" autofocus={closeFirst} onClick={onClose}>
      {close ?? t('Close')}
    </button>
  )
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc is the key for it
    <dialog
      id={`${id}-dialog`}
      ref={dialog}
      class={`window picker ${extra ?? ''}`}
      aria-labelledby={title === undefined ? undefined : `${id}-title`}
      aria-label={label}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {title !== undefined && <h2 id={`${id}-title`}>{title}</h2>}
      {typeof children === 'function' ? open && children() : children}
      {footer ? (
        <div class="info-footer">
          {button}
          {footer}
        </div>
      ) : (
        button
      )}
    </dialog>
  )
}

// The list in a window, its arrows following its scrolling
export const onListScroll = (e: { currentTarget: HTMLElement }) => showArrows(e.currentTarget)

// A search box over a list of buttons (Search locations, Search story, Saves): every word typed must appear in a row (its
// aria-label, else its text); Enter picks the first match. between: what goes under the box
type SearchProps = {
  id: string
  placeholder: string
  tools?: ComponentChildren
  between?: ComponentChildren
  children: ComponentChildren
}
export const SearchList = ({ id, placeholder, tools, between, children }: SearchProps) => {
  const list = useRef<HTMLDivElement>(null)
  const rows = () => [...(list.current?.children ?? [])] as HTMLElement[]
  const search = (
    <input
      id={`${id}-search`}
      type="search"
      placeholder={placeholder}
      autocomplete="off"
      onInput={(e) => {
        const words = e.currentTarget.value.toLowerCase().split(/\s+/).filter(Boolean)
        for (const row of rows())
          row.hidden = !words.every((w) => (row.ariaLabel ?? row.textContent ?? '').toLowerCase().includes(w))
        if (list.current) showArrows(list.current)
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return
        e.preventDefault()
        rows()
          .find((row) => !row.hidden)
          ?.click()
      }}
    />
  )
  return (
    <>
      {tools ? (
        <div class="saves-tools">
          {search}
          {tools}
        </div>
      ) : (
        search
      )}
      {between}
      <div id={`${id}-list`} class="picker-list" ref={list} onScroll={onListScroll}>
        {children}
      </div>
    </>
  )
}

// Text whose translation has markup in it: only ever our own (src/i18n), never anything from a save
export const Markup = ({ html, class: name }: { html: string; class?: string }) => (
  <p class={name} dangerouslySetInnerHTML={{ __html: html }} />
)
