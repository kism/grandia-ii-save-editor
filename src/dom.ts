// Small DOM helpers, used by main.ts and the modules split from it

// A new element with these properties and children
export const make = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
) => {
  const element = document.createElement(tag)
  Object.assign(element, props)
  element.append(...children)
  return element
}

export const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

// Sets an input as if typed: through its input event, so what follows it (and the download button) sees the change
export const setInput = (input: HTMLInputElement, value: string) => {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

export const download = (bytes: Uint8Array<ArrayBuffer>, name: string) => {
  const a = make('a', { href: URL.createObjectURL(new Blob([bytes])), download: name })
  a.click()
  // Once the click has been handled, so the browser has the file
  setTimeout(() => URL.revokeObjectURL(a.href))
}

// The game's lists have no scrollbar: a yellow arrow on the top or bottom of the list's window frame, at the right,
// says there is more that way (style.css, on the dialog or window). Returns the update, for after the list changes or its dialog
// opens
export const scrollArrows = (list: HTMLElement) => {
  const show = () => {
    const { scrollTop, clientHeight, scrollHeight } = list
    const frame = list.closest('dialog, .window')
    frame?.classList.toggle('more-above', scrollTop > 0)
    frame?.classList.toggle('more-below', scrollTop + clientHeight < scrollHeight - 1)
  }
  list.addEventListener('scroll', show)
  return show
}
