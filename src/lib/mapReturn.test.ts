import { afterEach, describe, expect, it } from 'vitest'
import {
  MAP_RETURN_TTL_MS,
  clearMapReturn,
  mapBackAction,
  mapReturnUrl,
  peekMapReturn,
  rememberMapReturn,
} from './mapReturn'

describe('mapBackAction', () => {
  it('geht zurück, wenn man aus genau dieser Challenge kam', () => {
    expect(mapBackAction({ fromSession: 's1', contextSessionId: 's1', historyIdx: 3 })).toBe('back')
  })

  it('ersetzt, wenn man nicht aus der Challenge kam oder aus einer anderen', () => {
    expect(mapBackAction({ fromSession: undefined, contextSessionId: 's1', historyIdx: 3 })).toBe(
      'replace',
    )
    expect(mapBackAction({ fromSession: 's2', contextSessionId: 's1', historyIdx: 3 })).toBe(
      'replace',
    )
  })

  it('ersetzt, wenn es keinen Eintrag davor gibt (Karte als erste Seite des Tabs)', () => {
    expect(mapBackAction({ fromSession: 's1', contextSessionId: 's1', historyIdx: 0 })).toBe(
      'replace',
    )
    expect(mapBackAction({ fromSession: 's1', contextSessionId: 's1', historyIdx: null })).toBe(
      'replace',
    )
  })
})

describe('mapReturnUrl', () => {
  it('hängt die Karten-Boulder-Id nur an, wenn es eine gibt', () => {
    expect(mapReturnUrl('s1', null)).toBe('/s/s1')
    expect(mapReturnUrl('s1', 'g1')).toBe('/s/s1?boulder=g1')
  })
})

describe('Übergabe beim Zurückgehen', () => {
  afterEach(() => clearMapReturn())

  it('liefert die Boulder-Id nur für die passende Challenge und bis zum Verbrauch', () => {
    rememberMapReturn('s1', 'g1', 1000)
    expect(peekMapReturn('s2', 1000)).toBeNull()
    expect(peekMapReturn('s1', 1000)).toBe('g1')
    // Mehrfaches Lesen verbraucht nicht (StrictMode ruft Initialisierer doppelt auf).
    expect(peekMapReturn('s1', 1000)).toBe('g1')
    clearMapReturn()
    expect(peekMapReturn('s1', 1000)).toBeNull()
  })

  it('verfällt nach kurzer Zeit', () => {
    rememberMapReturn('s1', 'g1', 1000)
    expect(peekMapReturn('s1', 1000 + MAP_RETURN_TTL_MS + 1)).toBeNull()
    expect(peekMapReturn('s1', 1000)).toBeNull()
  })

  it('kennt ohne Session-Id nichts', () => {
    rememberMapReturn('s1', 'g1', 1000)
    expect(peekMapReturn(undefined, 1000)).toBeNull()
  })
})
