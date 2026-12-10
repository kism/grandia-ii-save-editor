import { FIELDS, load, read, readName, write, writeName } from './save'

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const form = byId<HTMLFormElement>('editor')
const fileInput = byId<HTMLInputElement>('file')
const drop = byId<HTMLLabelElement>('drop')
const status = byId<HTMLParagraphElement>('status')
const nameInput = byId<HTMLInputElement>('name')

// One fieldset per group, one number input per field
const inputs = FIELDS.map((f) => {
  let group = form.querySelector<HTMLFieldSetElement>(`fieldset[data-group="${f.group}"]`)
  if (!group) {
    group = document.createElement('fieldset')
    group.dataset.group = f.group
    group.append(Object.assign(document.createElement('legend'), { textContent: f.group }))
    form.querySelector('button')?.before(group)
  }
  const input = Object.assign(document.createElement('input'), {
    type: 'number',
    min: '0',
    max: String(f.max),
    required: true,
  })
  const label = document.createElement('label')
  label.append(f.name, input)
  group.append(label)
  return input
})

let original: { bytes: Uint8Array; name: string } | undefined

async function open(file: File) {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const view = load(bytes)
    FIELDS.forEach((f, i) => {
      inputs[i].value = String(read(view, f))
    })
    nameInput.value = readName(view)
    original = { bytes, name: file.name }
    form.hidden = false
    status.textContent = `Loaded ${file.name}`
  } catch (e) {
    form.hidden = true
    status.textContent = e instanceof Error ? e.message : String(e)
  }
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  if (file) open(file)
})
drop.addEventListener('dragover', (e) => e.preventDefault())
drop.addEventListener('drop', (e) => {
  e.preventDefault()
  const file = e.dataTransfer?.files[0]
  if (file) open(file)
})

form.addEventListener('submit', (e) => {
  e.preventDefault()
  if (!original) return
  const bytes = original.bytes.slice()
  const view = load(bytes)
  FIELDS.forEach((f, i) => {
    write(view, f, inputs[i].valueAsNumber)
  })
  writeName(view, nameInput.value)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([bytes]))
  a.download = original.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href))
})
