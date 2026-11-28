import { describe, it, expect } from 'vitest'
import { scoringChanged, willRecompute } from './recompute'
import { DEFAULT_SCORING, type ScoringConfig } from '../types'

const base: ScoringConfig = { ...DEFAULT_SCORING }
const more: ScoringConfig = { ...DEFAULT_SCORING, flashPoints: DEFAULT_SCORING.flashPoints + 10 }

describe('scoringChanged', () => {
  it('erkennt jede wertungsrelevante Änderung', () => {
    expect(scoringChanged(base, { ...base })).toBe(false)
    expect(scoringChanged(base, more)).toBe(true)
    expect(scoringChanged(base, { ...base, topPoints: base.topPoints + 1 })).toBe(true)
    expect(scoringChanged(base, { ...base, attemptCost: base.attemptCost + 1 })).toBe(true)
    expect(scoringChanged(base, { ...base, mode: 'multiplier' })).toBe(true)
    expect(scoringChanged(base, { ...base, penaltyMode: 'strict' })).toBe(true)
    expect(scoringChanged(base, { ...base, gameMode: 'flash_only' })).toBe(true)
  })
})

describe('willRecompute', () => {
  const p = { initial: base, values: more, ended: false, resultCount: 3, pending: false }

  it('rechnet bei geänderten Regeln und vorhandenen Ergebnissen', () => {
    expect(willRecompute(p)).toBe(true)
  })

  it('ohne Änderung nicht', () => {
    expect(willRecompute({ ...p, values: base })).toBe(false)
  })

  it('ohne Ergebnisse nicht', () => {
    expect(willRecompute({ ...p, resultCount: 0 })).toBe(false)
  })

  it('nach einer gescheiterten Neuberechnung auch ohne Regeländerung (UI-02)', () => {
    expect(willRecompute({ ...p, values: base, pending: true })).toBe(true)
  })

  it('nach Spielende nie – die Regeln werden dann nicht gesendet (UI-20)', () => {
    expect(willRecompute({ ...p, ended: true })).toBe(false)
    expect(willRecompute({ ...p, ended: true, pending: true })).toBe(false)
  })

  it('der eingefrorene Ausgangsstand hält den Unterschied, auch wenn die Session schon die neuen Regeln hat', () => {
    // Speichern schrieb `more`, Realtime liefert die Session mit `more` – verglichen wird
    // weiter mit dem Stand beim Öffnen.
    expect(willRecompute({ ...p, initial: base, values: more })).toBe(true)
  })
})
