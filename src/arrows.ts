// The game's lists have no scrollbar: a yellow arrow on the top or bottom of the list's window frame, at the right, says
// there is more that way (style.css, on the dialog or window)
export const showArrows = (list: HTMLElement) => {
  const { scrollTop, clientHeight, scrollHeight } = list
  const frame = list.closest('dialog, .window')
  frame?.classList.toggle('more-above', scrollTop > 0)
  frame?.classList.toggle('more-below', scrollTop + clientHeight < scrollHeight - 1)
}
