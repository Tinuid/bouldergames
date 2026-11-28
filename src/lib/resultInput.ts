// Übergänge der Ergebnis-Eingabe im ResultEditor – reine Funktionen, damit Rundreisen
// (Tippen und Zurücknehmen) testbar sind. Das Ergebnis wird beim Speichern noch über
// normalizeResult (scoring.ts) gezogen.
import type { ResultStatus } from '../types'

export interface ResultInput {
  status: ResultStatus
  // GESAMTversuche inklusive des erfolgreichen Zugs (wie results.attempts).
  attempts: number
}

// Fehlversuche aus dem gespeicherten Ergebnis: ein Flash hat definitionsgemäß keinen
// Fehlversuch, beim Top zählt der erfolgreiche Zug nicht mit, beim Fail jeder Versuch.
export function missesOf(status: ResultStatus, attempts: number): number {
  if (status === 'flash' || status === 'open') return 0
  return status === 'top' ? Math.max(0, attempts - 1) : Math.max(0, attempts)
}

/**
 * Tipp auf „Flash“ oder „Top“.
 *
 * Nochmaliges Tippen nimmt den Erfolg zurück. Ist der Versuchszähler sichtbar
 * (`countsMisses`), bleiben die gezählten Fehlversuche dabei stehen – sonst wäre ein Fehlgriff
 * auf „Top“ nicht zu korrigieren; ein Top hat aber mindestens einen Fehlversuch, darum wird
 * aus offen → Top → Top bewusst „nicht geschafft“ mit 1 (über „−“ korrigierbar). Ohne
 * sichtbaren Zähler (keine Versuchskosten) ließe sich dieser Fehlversuch nie entfernen: dann
 * führt das Zurücknehmen immer auf „offen“ (UI-18).
 */
export function tapStatus(
  current: ResultInput,
  tapped: 'flash' | 'top',
  countsMisses: boolean,
): ResultInput {
  const misses = missesOf(current.status, current.attempts)
  if (tapped === current.status) {
    if (!countsMisses) return { status: 'open', attempts: 0 }
    return misses > 0 ? { status: 'fail', attempts: misses } : { status: 'open', attempts: 0 }
  }
  if (tapped === 'flash') return { status: 'flash', attempts: 1 }
  // Die bereits gezählten Fehlversuche bleiben stehen, der erfolgreiche Zug kommt dazu.
  // Ein Top hat mindestens 1 Fehlversuch (0 Fehlversuche wäre ein Flash) ⇒ attempts ≥ 2.
  return { status: 'top', attempts: Math.max(2, misses + 1) }
}

// „+ Versuch“.
export function addMiss(current: ResultInput): ResultInput {
  if (current.status === 'top') return { status: 'top', attempts: current.attempts + 1 }
  // Ein Flash verträgt keinen Fehlversuch – der Zähler löst ihn auf.
  if (current.status === 'flash') return { status: 'fail', attempts: 1 }
  return { status: 'fail', attempts: missesOf(current.status, current.attempts) + 1 }
}

// „− Versuch“. Ein Top braucht seinen einen Fehlversuch; darunter geht der Zähler nicht.
export function removeMiss(current: ResultInput): ResultInput {
  if (current.status === 'top')
    return { status: 'top', attempts: Math.max(2, current.attempts - 1) }
  const misses = missesOf(current.status, current.attempts)
  if (misses <= 1) return { status: 'open', attempts: 0 }
  return { status: 'fail', attempts: misses - 1 }
}
