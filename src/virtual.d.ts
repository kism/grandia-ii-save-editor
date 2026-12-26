// scripts/bundled-saves.ts
declare module 'virtual:bundled-saves' {
  const saves: ({
    name: string
    url: string
  } & import('./saves-list').SaveInfo)[]
  export default saves
}
