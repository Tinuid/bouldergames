import { keyboardListEntries, type ListDot } from './mapList'

const AREAS = ['nord', 'mitte', 'sued']

function dot(id: string, aria: string, area: string | null, x: number, y = 0): ListDot {
  return { id, aria, area, x, y }
}

describe('keyboardListEntries', () => {
  it('sortiert nach Bereich (Reihenfolge der Bereiche), darin von links nach rechts', () => {
    const list = keyboardListEntries(
      [
        dot('a', 'A', 'sued', 10),
        dot('b', 'B', 'nord', 50),
        dot('c', 'C', 'nord', 5),
        dot('d', 'D', 'mitte', 1),
      ],
      AREAS,
    )
    expect(list.map((e) => e.id)).toEqual(['c', 'b', 'd', 'a'])
  })

  it('stellt Boulder ohne oder mit unbekanntem Bereich ans Ende', () => {
    const list = keyboardListEntries(
      [dot('x', 'X', null, 0), dot('y', 'Y', 'gibtsnicht', 0), dot('n', 'N', 'nord', 99)],
      AREAS,
    )
    expect(list[0].id).toBe('n')
    expect(list.slice(1).map((e) => e.id).sort()).toEqual(['x', 'y'])
  })

  it('macht gleichlautende Einträge unterscheidbar, einzelne bleiben unverändert', () => {
    const list = keyboardListEntries(
      [
        dot('r', 'Grad 4, gelb, Nord', 'nord', 30),
        dot('l', 'Grad 4, gelb, Nord', 'nord', 10),
        dot('s', 'Grad 5, rot, Nord', 'nord', 20),
      ],
      AREAS,
    )
    expect(list).toEqual([
      { id: 'l', label: 'Grad 4, gelb, Nord – 1 von 2, von links' },
      { id: 's', label: 'Grad 5, rot, Nord' },
      { id: 'r', label: 'Grad 4, gelb, Nord – 2 von 2, von links' },
    ])
  })

  it('ist bei gleicher Position stabil (nach id)', () => {
    const a = keyboardListEntries([dot('b', 'Z', 'nord', 1), dot('a', 'Z', 'nord', 1)], AREAS)
    expect(a.map((e) => e.id)).toEqual(['a', 'b'])
  })
})
