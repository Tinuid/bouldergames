// Entscheidung, ob „Speichern“ im Einstellungsdialog die Punkte aller Ergebnisse neu
// berechnet (UI-02, CS-01, UI-20). Rein, damit die Fälle testbar sind.
import type { ScoringConfig } from '../types'

// Wirkt sich eine Änderung auf die Punktevergabe aus? Name, Sichtbarkeit und die Haken tun
// das nicht.
export function scoringChanged(a: ScoringConfig, b: ScoringConfig): boolean {
  return (
    a.gameMode !== b.gameMode ||
    a.mode !== b.mode ||
    a.flashPoints !== b.flashPoints ||
    a.topPoints !== b.topPoints ||
    a.attemptCost !== b.attemptCost ||
    a.penaltyMode !== b.penaltyMode
  )
}

export function willRecompute(params: {
  // Regeln beim ÖFFNEN des Dialogs (eingefroren – ein Realtime-Update der Session nach einem
  // halb gelungenen Speichern darf den Vergleich nicht verschieben).
  initial: ScoringConfig
  // Regeln im Formular.
  values: ScoringConfig
  // Challenge beendet: Regeln werden nicht gesendet, also auch nichts neu berechnet.
  ended: boolean
  // Anzahl eingetragener Ergebnisse – ohne Ergebnisse gibt es nichts zu rechnen.
  resultCount: number
  // Ein früheres Speichern hat die Regeln geschrieben, die Neuberechnung ist aber gescheitert.
  pending: boolean
}): boolean {
  if (params.ended || params.resultCount === 0) return false
  return params.pending || scoringChanged(params.initial, params.values)
}
