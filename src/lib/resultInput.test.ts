import { describe, it, expect } from 'vitest'
import { addMiss, missesOf, removeMiss, tapStatus, type ResultInput } from './resultInput'
import { normalizeResult } from './scoring'

// Wie der ResultEditor: jeder Übergang wird normalisiert gespeichert.
const step = (r: ResultInput) => normalizeResult(r.status, r.attempts)
const OPEN: ResultInput = { status: 'open', attempts: 0 }

describe('tapStatus – Rundreisen', () => {
  it('ohne Versuchszähler: offen → Top → Top = offen (UI-18)', () => {
    const top = step(tapStatus(OPEN, 'top', false))
    expect(top).toEqual({ status: 'top', attempts: 2 })
    expect(step(tapStatus(top, 'top', false))).toEqual({ status: 'open', attempts: 0 })
  })

  it('ohne Versuchszähler: offen → Flash → Flash = offen', () => {
    const flash = step(tapStatus(OPEN, 'flash', false))
    expect(flash).toEqual({ status: 'flash', attempts: 1 })
    expect(step(tapStatus(flash, 'flash', false))).toEqual({ status: 'open', attempts: 0 })
  })

  it('mit Versuchszähler bleibt das bewusste Verhalten: offen → Top → Top = 1 Fehlversuch', () => {
    const top = step(tapStatus(OPEN, 'top', true))
    expect(step(tapStatus(top, 'top', true))).toEqual({ status: 'fail', attempts: 1 })
  })

  it('mit Versuchszähler: Fail(n) → Top → Top = Fail(n)', () => {
    for (const n of [1, 2, 5]) {
      const fail: ResultInput = { status: 'fail', attempts: n }
      const top = step(tapStatus(fail, 'top', true))
      expect(top).toEqual({ status: 'top', attempts: n + 1 })
      expect(step(tapStatus(top, 'top', true))).toEqual(fail)
    }
  })

  it('ohne Versuchszähler führt auch ein altes Top mit Fehlversuchen zurück auf offen', () => {
    expect(step(tapStatus({ status: 'top', attempts: 4 }, 'top', false))).toEqual(OPEN)
  })

  it('Flash ⇄ Top wechselt direkt', () => {
    const flash: ResultInput = { status: 'flash', attempts: 1 }
    expect(step(tapStatus(flash, 'top', true))).toEqual({ status: 'top', attempts: 2 })
    expect(step(tapStatus({ status: 'top', attempts: 3 }, 'flash', true))).toEqual(flash)
  })
})

describe('Versuchszähler', () => {
  it('+ zählt Fehlversuche hoch und − wieder zurück bis offen', () => {
    let r: ResultInput = OPEN
    r = step(addMiss(r))
    r = step(addMiss(r))
    r = step(addMiss(r))
    expect(r).toEqual({ status: 'fail', attempts: 3 })
    expect(missesOf(r.status, r.attempts)).toBe(3)
    r = step(removeMiss(r))
    r = step(removeMiss(r))
    r = step(removeMiss(r))
    expect(r).toEqual(OPEN)
  })

  it('beim Top zählt + den Gesamtversuch hoch, − nicht unter 1 Fehlversuch', () => {
    const top: ResultInput = { status: 'top', attempts: 2 }
    expect(step(addMiss(top))).toEqual({ status: 'top', attempts: 3 })
    expect(step(removeMiss(top))).toEqual(top)
  })

  it('+ auf einem Flash löst ihn in einen Fehlversuch auf', () => {
    expect(step(addMiss({ status: 'flash', attempts: 1 }))).toEqual({
      status: 'fail',
      attempts: 1,
    })
  })
})
