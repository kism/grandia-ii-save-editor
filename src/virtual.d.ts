// scripts/bundled-saves.ts
declare module 'virtual:bundled-saves' {
  const saves: {
    name: string
    url: string
    point: string
    frames: number
    story: number
    level: number
    gold: number
    special: number
    magic: number
    area: number
    room: number
    party: string[]
  }[]
  export default saves
}
