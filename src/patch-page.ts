// The /patch page (patch.html): checks the grandia2.exe dropped on it and hands back a patched copy. English only
import { ORIGINAL, PATCHED, patch, SIZE, sha256 } from './patch'

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const drop = byId<HTMLLabelElement>('drop')
const input = byId<HTMLInputElement>('file')
const status = byId('status')
const download = Object.assign(document.createElement('a'), {
  download: 'grandia2-patched.exe',
  textContent: 'Download grandia2-patched.exe',
})
byId('download-row').append(download)
let latest: File | undefined

// Android says Linux too
if (/Linux(?!; Android)/.test(navigator.userAgent)) byId<HTMLInputElement>('guide-linux').checked = true

async function check(file: File) {
  latest = file
  byId('download-row').hidden = true
  URL.revokeObjectURL(download.href)
  status.textContent = `Checking ${file.name}…`
  const say = (text: string) => {
    if (file === latest) status.textContent = text
  }
  try {
    // Nothing is read of a file that can't be it, however big
    if (file.size !== SIZE)
      return say(
        `${file.name} isn't the grandia2.exe this patch is for: it is ${file.size.toLocaleString('en')} bytes, not ${SIZE.toLocaleString('en')}. It may be another version of the game.`,
      )
    const bytes = new Uint8Array(await file.arrayBuffer())
    const hash = await sha256(bytes)
    if (hash === PATCHED) return say('This grandia2.exe is already patched. There is nothing more to do.')
    if (hash !== ORIGINAL)
      return say(
        `${file.name} isn't the grandia2.exe this patch is for. It may be another version, or changed by something else. Its SHA-256 is ${hash}`,
      )
    const patched = await patch(bytes)
    if (file !== latest) return
    download.href = URL.createObjectURL(new Blob([patched], { type: 'application/octet-stream' }))
    byId('download-row').hidden = false
    say('This is the original grandia2.exe, and it can be patched. The patched copy is ready:')
  } catch (e) {
    say(`Couldn't patch ${file.name}: ${e instanceof Error ? e.message : e}`)
  }
}

input.addEventListener('change', () => {
  const file = input.files?.[0]
  if (file) check(file)
  // So the same file can be picked again, once patched
  input.value = ''
})
drop.addEventListener('dragover', (e) => {
  e.preventDefault()
  drop.classList.add('dragging')
})
drop.addEventListener('dragleave', (e) => {
  if (!drop.contains(e.relatedTarget as Node | null)) drop.classList.remove('dragging')
})
drop.addEventListener('drop', (e) => {
  e.preventDefault()
  drop.classList.remove('dragging')
  const file = e.dataTransfer?.files[0]
  if (file) check(file)
})
