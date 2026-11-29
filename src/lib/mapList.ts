// Die Boulder der Karte als Liste für Tastatur und Screenreader (MAP-09).
//
// Eine SVG-Karte ist für einen Screenreader nicht navigierbar; die Liste ist dort der einzige
// Zugang. Darum zwei Dinge, die die reine DB-Reihenfolge nicht leistet:
//  - räumlich sortiert: nach Bereich (Reihenfolge wie HALL_AREAS), darin von links nach rechts;
//  - unterscheidbar: Einträge mit gleichem Text (gleicher Grad, gleiche Farbe, gleicher
//    Bereich) bekommen „2 von 3, von links“ angehängt.

export interface ListDot {
  id: string
  // Beschreibung des Punkts (Grad, Farbe, Bereich, Marken), wie sie auch das SVG nennt.
  aria: string
  // Gespeicherter Bereich (gym_boulders.area) – null, wenn keiner gesetzt ist.
  area: string | null
  x: number
  y: number
}

export interface ListEntry {
  id: string
  label: string
}

export function keyboardListEntries(dots: readonly ListDot[], areaOrder: readonly string[]): ListEntry[] {
  const rank = (area: string | null) => {
    const i = area == null ? -1 : areaOrder.indexOf(area)
    return i < 0 ? areaOrder.length : i
  }
  const sorted = [...dots].sort(
    (a, b) => rank(a.area) - rank(b.area) || a.x - b.x || a.y - b.y || a.id.localeCompare(b.id),
  )

  const total = new Map<string, number>()
  for (const d of sorted) total.set(d.aria, (total.get(d.aria) ?? 0) + 1)

  const seen = new Map<string, number>()
  return sorted.map((d) => {
    const n = total.get(d.aria) ?? 1
    if (n === 1) return { id: d.id, label: d.aria }
    const k = (seen.get(d.aria) ?? 0) + 1
    seen.set(d.aria, k)
    return { id: d.id, label: `${d.aria} – ${k} von ${n}, von links` }
  })
}
