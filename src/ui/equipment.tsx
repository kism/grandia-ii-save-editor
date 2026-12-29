// Equipment: the six slots of a character, and below them what can go in the chosen one (save.ts equipOptions: with game
// limits, only what the game lets that character equip)
import { signal } from '@preact/signals'
import type { ComponentChildren } from 'preact'
import { canOptimise, equip, gameRules, num, optimise } from '../editor'
import { CHARACTERS, equipOptions, FIELDS, itemByRecord } from '../save'
import { t } from '../strings'
import { ItemIcon, onListScroll, Picker } from './picker'

const slotsOf = (c: string) => FIELDS.flatMap((f, i) => (f.group === c && f.slot ? [i] : []))

const equipping = signal<{ who: string; slot: number }>()

// No tooltip: the list shows each item's description under it, and the slot's item is highlighted there
type RowProps = {
  record: number
  children: ComponentChildren
  pressed?: boolean
  current?: boolean
  onClick: () => void
}
const Row = ({ record, children, pressed, current, onClick }: RowProps) => {
  const item = record ? itemByRecord(record) : undefined
  return (
    <button type="button" aria-pressed={pressed} aria-current={current ? 'true' : undefined} onClick={onClick}>
      {item && <ItemIcon icon={item.icon} />}
      {children}
    </button>
  )
}

const Slot = ({ i, pressed, onClick }: { i: number; pressed: boolean; onClick: () => void }) => {
  const record = num(i)
  const slot = t(FIELDS[i].name)
  const item = record ? t(itemByRecord(record)?.name ?? t('item {record}', { record })) : t('nothing')
  // The slot comes first in every language
  const text = t('{slot}: {item}', { slot, item })
  return (
    <Row record={record} pressed={pressed} onClick={onClick}>
      <span>
        <span class="slot-name">{slot}</span>
        {text.slice(slot.length)}
      </span>
    </Row>
  )
}

const Choices = ({ who, slot }: { who: string; slot: number }) => {
  const slots = slotsOf(who)
  const i = slots[slot]
  const records = [0, ...equipOptions(CHARACTERS.indexOf(who), FIELDS[i].slot ?? 0, gameRules.value)]
  return (
    <>
      <div id="equip-slots">
        {slots.map((i, j) => (
          <Slot
            i={i}
            pressed={j === slot}
            onClick={() => {
              equipping.value = { who, slot: j }
            }}
          />
        ))}
      </div>
      <div id="equip-list" class="picker-list" onScroll={onListScroll}>
        {records.map((record) => {
          const item = record ? itemByRecord(record) : undefined
          return (
            <Row key={record} record={record} current={record === num(i)} onClick={() => equip(i, record)}>
              {record ? t(item?.name ?? t('Unknown item {record}', { record })) : t('Nothing')}
              {item?.description && <small>{t(item.description)}</small>}
            </Row>
          )
        })}
      </div>
    </>
  )
}

export const EquipmentWindow = () => {
  const now = equipping.value
  return (
    <Picker
      id="equip"
      title={now ? t("{who}'s equipment", { who: t(now.who) }) : t('Equipment')}
      open={!!now}
      onClose={() => {
        equipping.value = undefined
      }}
      // Only while something could be better
      footer={
        <button
          type="button"
          title={t(
            'The best weapon, armor, headgear and footwear in the items, by ATK and DEF, and an accessory if there is none',
          )}
          hidden={!now || !canOptimise(now.who)}
          onClick={(e) => {
            if (now) optimise(now.who)
            // It hides itself, so focus goes to Close beside it
            e.currentTarget.parentElement?.querySelector<HTMLElement>('.picker-close')?.focus()
          }}
        >
          {t('Optimise')}
        </button>
      }
    >
      {() => now && <Choices {...now} />}
    </Picker>
  )
}

// A character window's button, showing what is equipped
export const EquipmentButton = ({ who }: { who: string }) => (
  <button
    type="button"
    class="equip-open"
    onClick={() => {
      equipping.value = { who, slot: 0 }
    }}
  >
    {t('Equipment')}
    {slotsOf(who).map((i) => {
      const item = num(i) ? itemByRecord(num(i)) : undefined
      return item && <ItemIcon icon={item.icon} />
    })}
  </button>
)
