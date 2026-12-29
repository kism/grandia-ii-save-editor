// `SAVES=<dir> pnpm dev` (scripts/saves-dir.ts): that folder's saves as buttons, and saving writes back into it
// (files.ts saveEdited). Vite leaves all this out of the build
import { useSignal } from '@preact/signals'
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import { showArrows } from '../arrows'
import { openSave } from '../file'
import { open } from '../files'
import { readName } from '../save'
import { t } from '../strings'
import { onListScroll } from './picker'

const fetchSave = async (name: string) =>
  new File([await (await fetch(`/__saves/${encodeURIComponent(name)}`)).arrayBuffer()], name)

export const LocalSaves = () => {
  // Every save listed at once, each spinning the game's spiral until it is read and its save point name shows
  const names = useSignal<string[]>([])
  const points = useSignal<Record<string, string>>({})
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const read = async () => {
      const res = await fetch('/__saves')
      if (!res.ok || !res.headers.get('Content-Type')?.includes('json')) return
      names.value = await res.json()
      // One after another down the list: slower than all at once, but they fill in in order
      for (const name of names.value) {
        let point = ''
        try {
          point = ` ${readName(openSave(new Uint8Array(await (await fetchSave(name)).arrayBuffer())))}`
        } catch {}
        points.value = { ...points.value, [name]: point }
      }
    }
    read()
  }, [names, points])
  // More than six scroll, with the game's arrows
  useLayoutEffect(() => {
    if (list.current) showArrows(list.current)
  })
  if (!names.value.length) return null
  return (
    <nav id="local-saves" class="window" aria-labelledby="local-saves-name">
      <h2 id="local-saves-name">{t('Saves in the SAVES folder')}</h2>
      <div id="local-saves-list" data-clips-text ref={list} onScroll={onListScroll}>
        {names.value.map((name) => (
          <button key={name} type="button" onClick={async () => open(await fetchSave(name), { local: true })}>
            {name}
            {points.value[name] ?? <i class="loading" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </nav>
  )
}
