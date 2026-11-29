import { describe, it, expect } from 'vitest'
import {
  DOT_DAMPING,
  DOUBLE_TAP_MS,
  DOUBLE_TAP_SLOP,
  LABEL_DAMPING,
  MAX_ZOOM,
  MIN_ZOOM,
  TAP_MAX_MS,
  TAP_SLOP,
  clampView,
  classifyPointerUp,
  coverView,
  dotRadius,
  fitView,
  labelOpacity,
  labelSize,
  nearestDot,
  PAN_MARGIN,
  pinchStep,
  quantizeZoom,
  separateOverlaps,
  screenToUser,
  zoomAround,
  zoomOf,
  type ViewRect,
} from './mapGeometry'
import { LAGEPLAN_VIEWBOX } from './areas'

const CONTENT: ViewRect = { ...LAGEPLAN_VIEWBOX }

// Hochformat-Handy (390×700) und Querformat-Desktop – die beiden Extreme.
const PORTRAIT = 390 / 700
const LANDSCAPE = 1200 / 700

describe('fitView', () => {
  it('enthält den Grundriss vollständig und zentriert ihn', () => {
    for (const aspect of [PORTRAIT, LANDSCAPE, CONTENT.w / CONTENT.h]) {
      const fit = fitView(CONTENT, aspect)
      expect(fit.w).toBeGreaterThanOrEqual(CONTENT.w - 1e-9)
      expect(fit.h).toBeGreaterThanOrEqual(CONTENT.h - 1e-9)
      expect(fit.w / fit.h).toBeCloseTo(aspect, 9)
      // gleiche Mitte wie der Grundriss
      expect(fit.x + fit.w / 2).toBeCloseTo(CONTENT.x + CONTENT.w / 2, 9)
      expect(fit.y + fit.h / 2).toBeCloseTo(CONTENT.y + CONTENT.h / 2, 9)
    }
  })

  it('ergibt Zoom 1 für sich selbst', () => {
    const fit = fitView(CONTENT, PORTRAIT)
    expect(zoomOf(fit, fit)).toBeCloseTo(1, 9)
  })
})

describe('coverView', () => {
  it('liegt vollständig im Grundriss und füllt den Container', () => {
    for (const aspect of [PORTRAIT, LANDSCAPE]) {
      const cover = coverView(CONTENT, aspect)
      expect(cover.w / cover.h).toBeCloseTo(aspect, 9)
      expect(cover.w).toBeLessThanOrEqual(CONTENT.w + 1e-9)
      expect(cover.h).toBeLessThanOrEqual(CONTENT.h + 1e-9)
      // Eine der beiden Achsen schöpft den Grundriss genau aus.
      const füllt = Math.abs(cover.w - CONTENT.w) < 1e-9 || Math.abs(cover.h - CONTENT.h) < 1e-9
      expect(füllt).toBe(true)
    }
  })

  it('ist hochkant näher dran als der eingepasste Ausschnitt', () => {
    const fit = fitView(CONTENT, PORTRAIT)
    const cover = coverView(CONTENT, PORTRAIT)
    expect(zoomOf(fit, cover)).toBeGreaterThan(1)
  })

  it('überschreitet den maximalen Zoom nicht', () => {
    const fit = fitView(CONTENT, PORTRAIT)
    expect(zoomOf(fit, coverView(CONTENT, PORTRAIT))).toBeLessThanOrEqual(MAX_ZOOM)
  })
})

describe('clampView', () => {
  const fit = fitView(CONTENT, PORTRAIT)

  it('begrenzt den Zoom auf [MIN_ZOOM, MAX_ZOOM]', () => {
    const tooFarOut = clampView({ ...fit, w: fit.w * 10, h: fit.h * 10 }, CONTENT, fit, PORTRAIT)
    expect(zoomOf(fit, tooFarOut)).toBeCloseTo(MIN_ZOOM, 9)

    const tooFarIn = clampView(
      { x: 500, y: 400, w: fit.w / 100, h: fit.h / 100 },
      CONTENT,
      fit,
      PORTRAIT,
    )
    expect(zoomOf(fit, tooFarIn)).toBeCloseTo(MAX_ZOOM, 9)
  })

  it('lässt etwas weiter heraus als die eingepasste Ansicht', () => {
    // Die Gesamtansicht selbst ist kein Anschlag mehr – sie bleibt unverändert …
    expect(MIN_ZOOM).toBeLessThan(1)
    const same = clampView(fit, CONTENT, fit, PORTRAIT)
    expect(same.w).toBeCloseTo(fit.w, 9)
    // … und ein Stück darüber hinaus geht es noch.
    const wider = clampView({ ...fit, w: fit.w * 1.2, h: fit.h * 1.2 }, CONTENT, fit, PORTRAIT)
    expect(wider.w).toBeCloseTo(fit.w * 1.2, 9)
  })

  it('hält das Seitenverhältnis des Containers', () => {
    const v = clampView({ x: 300, y: 300, w: 400, h: 999 }, CONTENT, fit, PORTRAIT)
    expect(v.w / v.h).toBeCloseTo(PORTRAIT, 9)
  })

  it('lässt PAN_MARGIN Ausschnittsbreiten über den Kartenrand hinaus', () => {
    const w = fit.w / 4
    const h = w / PORTRAIT

    const left = clampView({ x: -99999, y: 0, w, h }, CONTENT, fit, PORTRAIT)
    expect(left.x).toBeCloseTo(CONTENT.x - w * PAN_MARGIN, 9)

    const right = clampView({ x: 99999, y: 0, w, h }, CONTENT, fit, PORTRAIT)
    expect(right.x).toBeCloseTo(CONTENT.x + CONTENT.w - w + w * PAN_MARGIN, 9)
  })

  it('erlaubt es auf JEDER Zoomstufe, jede Ecke in die Bildschirmmitte zu holen', () => {
    const corners = [
      [CONTENT.x, CONTENT.y],
      [CONTENT.x + CONTENT.w, CONTENT.y],
      [CONTENT.x, CONTENT.y + CONTENT.h],
      [CONTENT.x + CONTENT.w, CONTENT.y + CONTENT.h],
    ]
    // Auch komplett herausgezoomt (MIN_ZOOM), wo der Plan ganz sichtbar ist.
    for (const zoom of [MIN_ZOOM, 2, 4, MAX_ZOOM]) {
      const w = fit.w / zoom
      const h = w / PORTRAIT
      for (const [px, py] of corners) {
        const v = clampView({ x: px - w / 2, y: py - h / 2, w, h }, CONTENT, fit, PORTRAIT)
        expect(v.x + v.w / 2).toBeCloseTo(px, 6)
        expect(v.y + v.h / 2).toBeCloseTo(py, 6)
      }
    }
  })

  it('erlaubt auch das obere Drittel, damit das Sheet den Punkt nicht verdeckt', () => {
    // focusOn holt den ausgewählten Punkt auf 32 % der Höhe – das braucht mehr
    // Spielraum als das bloße Zentrieren.
    const bias = 0.32
    const w = fit.w / 2
    const h = w / PORTRAIT
    const py = CONTENT.y + CONTENT.h // unterste Kante
    const v = clampView({ x: fit.x, y: py - bias * h, w, h }, CONTENT, fit, PORTRAIT)
    expect(v.y + v.h * bias).toBeCloseTo(py, 6)
  })

  it('ist idempotent', () => {
    const once = clampView({ x: 400, y: 200, w: fit.w / 3, h: fit.h / 3 }, CONTENT, fit, PORTRAIT)
    const twice = clampView(once, CONTENT, fit, PORTRAIT)
    expect(twice).toEqual(once)
  })
})

describe('zoomAround', () => {
  it('hält den Ankerpunkt an derselben relativen Stelle', () => {
    const view: ViewRect = { x: 100, y: 100, w: 400, h: 800 }
    const anchor = { x: 200, y: 300 }
    const before = { fx: (anchor.x - view.x) / view.w, fy: (anchor.y - view.y) / view.h }

    const next = zoomAround(view, 200, view.w / view.h, anchor)
    const after = { fx: (anchor.x - next.x) / next.w, fy: (anchor.y - next.y) / next.h }

    expect(after.fx).toBeCloseTo(before.fx, 9)
    expect(after.fy).toBeCloseTo(before.fy, 9)
  })
})

describe('screenToUser', () => {
  const rect = { left: 20, top: 40, width: 390 }

  it('bildet die Ecken des Containers auf die Ecken des Ausschnitts ab', () => {
    const view: ViewRect = { x: 90, y: 10, w: 390, h: 700 }
    expect(screenToUser(view, rect, 20, 40)).toEqual({ x: 90, y: 10 })
    expect(screenToUser(view, rect, 410, 40).x).toBeCloseTo(480, 9)
  })

  it('ist die Umkehrung der Skalierung', () => {
    const view: ViewRect = { x: 90, y: 10, w: 960, h: 1723 }
    const p = screenToUser(view, rect, 215, 400)
    const s = rect.width / view.w
    expect((p.x - view.x) * s + rect.left).toBeCloseTo(215, 9)
  })
})

describe('Größen', () => {
  it('lässt Punkte wachsen, aber langsamer als die Karte', () => {
    const r1 = dotRadius(1)
    const r4 = dotRadius(4)
    // User-Radius schrumpft …
    expect(r4).toBeLessThan(r1)
    // … aber auf dem Bildschirm (r × zoom) wird der Punkt größer …
    expect(r4 * 4).toBeGreaterThan(r1 * 1)
    // … und zwar weniger als proportional zum Zoom.
    expect(r4 * 4).toBeLessThan(r1 * 4)
  })

  it('hält Beschriftungen auf dem Bildschirm nahezu konstant', () => {
    const s1 = labelSize(1) * 1
    const s8 = labelSize(8) * 8
    expect(s8).toBeGreaterThan(s1)
    expect(s8 / s1).toBeLessThan(2)
  })

  it('blendet Beschriftungen beim Hineinzoomen aus', () => {
    expect(labelOpacity(1)).toBe(1)
    expect(labelOpacity(3)).toBe(1)
    expect(labelOpacity(4)).toBeLessThan(1)
    expect(labelOpacity(5)).toBeCloseTo(0.35, 9)
    expect(labelOpacity(8)).toBeCloseTo(0.35, 9)
  })

  it('quantisiert den Zoom in feste, logarithmisch verteilte Stufen (MAP-08)', () => {
    expect(quantizeZoom(1)).toBe(1)
    expect(quantizeZoom(1.012)).toBe(1)
    expect(quantizeZoom(2)).toBeCloseTo(2, 9)
    expect(quantizeZoom(MAX_ZOOM)).toBeCloseTo(MAX_ZOOM, 9)
    // Eine Stufe = Faktor 2^(1/6) ≈ 1,12.
    expect(quantizeZoom(1.1)).toBeCloseTo(2 ** (1 / 6), 9)
  })

  it('ist idempotent und monoton', () => {
    let prev = 0
    for (let z = MIN_ZOOM; z <= MAX_ZOOM; z *= 1.01) {
      const q = quantizeZoom(z)
      expect(quantizeZoom(q)).toBeCloseTo(q, 9)
      expect(q).toBeGreaterThanOrEqual(prev - 1e-12)
      // Nie weiter als eine halbe Stufe vom echten Zoom entfernt.
      expect(Math.abs(Math.log2(q / z))).toBeLessThanOrEqual(1 / 12 + 1e-9)
      prev = q
    }
  })

  it('kommt über den ganzen Zoombereich mit wenigen Stufen aus', () => {
    const steps = new Set<number>()
    for (let z = MIN_ZOOM; z <= MAX_ZOOM; z *= 1.005) steps.add(quantizeZoom(z))
    expect(steps.size).toBeGreaterThanOrEqual(20)
    expect(steps.size).toBeLessThanOrEqual(25)
  })

  it('ändert Punkt- und Label-Größe je Stufe spürbar, aber gedämpft', () => {
    const a = quantizeZoom(3)
    const b = quantizeZoom(a * 2 ** (1 / 6))
    // Benachbarte Stufen: Punkte im Kartenmaßstab gut 8 % kleiner, Labels gut 9 %.
    expect(dotRadius(b) / dotRadius(a)).toBeCloseTo(2 ** (-DOT_DAMPING / 6), 9)
    expect(labelSize(b) / labelSize(a)).toBeCloseTo(2 ** (-LABEL_DAMPING / 6), 9)
  })
})

describe('nearestDot', () => {
  const dots = [
    { id: 'a', x: 100, y: 100, r: 20 },
    { id: 'b', x: 130, y: 100, r: 20 },
    { id: 'c', x: 900, y: 800, r: 20 },
  ]

  it('findet den nächstgelegenen Punkt in Reichweite', () => {
    expect(nearestDot(dots, { x: 105, y: 102 }, 10)?.id).toBe('a')
    expect(nearestDot(dots, { x: 126, y: 100 }, 10)?.id).toBe('b')
  })

  it('gibt null zurück, wenn nichts in Reichweite liegt', () => {
    expect(nearestDot(dots, { x: 500, y: 500 }, 10)).toBeNull()
  })

  it('berücksichtigt den Radius jedes Punktes einzeln', () => {
    const mixed = [
      { id: 'klein', x: 0, y: 0, r: 5 },
      { id: 'gross', x: 60, y: 0, r: 30 },
    ]
    // 35 Einheiten vom kleinen entfernt (außer Reichweite), 25 vom großen (drin).
    expect(nearestDot(mixed, { x: 35, y: 0 }, 0)?.id).toBe('gross')
  })

  it('lässt bei Gleichstand den zuletzt gezeichneten Punkt gewinnen', () => {
    const overlapping = [
      { id: 'unten', x: 200, y: 200, r: 20 },
      { id: 'oben', x: 200, y: 200, r: 20 },
    ]
    expect(nearestDot(overlapping, { x: 200, y: 200 }, 10)?.id).toBe('oben')
  })
})

describe('separateOverlaps', () => {
  function minPairDistance(pos: Map<string, { x: number; y: number }>): number {
    const all = [...pos.values()]
    let min = Infinity
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        min = Math.min(min, Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y))
      }
    }
    return min
  }

  it('zieht dicht beieinander liegende Punkte auseinander', () => {
    // Der reale Fall: zwei Boulder vier Einheiten auseinander.
    const dots = [
      { id: 'a', x: 646, y: 690 },
      { id: 'b', x: 649, y: 694 },
    ]
    const out = separateOverlaps(dots, 20)
    expect(minPairDistance(out)).toBeGreaterThanOrEqual(20 - 1e-6)
  })

  it('trennt auch exakt deckungsgleiche Punkte', () => {
    const dots = [
      { id: 'a', x: 500, y: 500 },
      { id: 'b', x: 500, y: 500 },
      { id: 'c', x: 500, y: 500 },
    ]
    const out = separateOverlaps(dots, 15)
    expect(minPairDistance(out)).toBeGreaterThan(0)
  })

  it('lässt weit auseinanderliegende Punkte unangetastet', () => {
    const dots = [
      { id: 'a', x: 100, y: 100 },
      { id: 'b', x: 900, y: 800 },
    ]
    const out = separateOverlaps(dots, 20)
    expect(out.get('a')).toEqual({ x: 100, y: 100 })
    expect(out.get('b')).toEqual({ x: 900, y: 800 })
  })

  it('ist deterministisch', () => {
    const dots = [
      { id: 'a', x: 300, y: 300 },
      { id: 'b', x: 302, y: 301 },
      { id: 'c', x: 300, y: 300 },
    ]
    expect(separateOverlaps(dots, 25)).toEqual(separateOverlaps(dots, 25))
  })

  it('verschiebt so wenig wie möglich', () => {
    const dots = [
      { id: 'a', x: 400, y: 400 },
      { id: 'b', x: 418, y: 400 },
    ]
    const out = separateOverlaps(dots, 20)
    // Fehlen 2 Einheiten, wandert jeder Punkt nur je eine.
    expect(Math.abs(out.get('a')!.x - 399)).toBeLessThan(0.01)
    expect(Math.abs(out.get('b')!.x - 419)).toBeLessThan(0.01)
  })
})

describe('pinchStep', () => {
  // 200×400 px Container über einem 400×800-Ausschnitt: 0,5 px pro User-Einheit.
  const view: ViewRect = { x: 0, y: 0, w: 400, h: 800 }
  const rect = { left: 10, top: 20, width: 200, height: 400 }
  const userAt = (v: ViewRect, px: { x: number; y: number }) => screenToUser(v, rect, px.x, px.y)

  it('verschiebt die Karte beim parallelen Zug zweier Finger (MAP-01)', () => {
    const next = pinchStep(
      view,
      { x: 60, y: 120 },
      { x: 160, y: 120 },
      { x: 80, y: 150 },
      { x: 180, y: 150 },
      rect,
    )
    expect(next.w).toBeCloseTo(400, 9)
    expect(next.h).toBeCloseTo(800, 9)
    // 20 px nach rechts, 30 px nach unten ⇒ der Ausschnitt wandert um 40/60 Einheiten zurück.
    expect(next.x).toBeCloseTo(-40, 9)
    expect(next.y).toBeCloseTo(-60, 9)
  })

  it('hält den Plan unter den Fingern: alte Mitte landet unter der neuen', () => {
    const prevA = { x: 40, y: 100 }
    const prevB = { x: 120, y: 260 }
    const a = { x: 30, y: 140 }
    const b = { x: 170, y: 300 }
    const next = pinchStep(view, prevA, prevB, a, b, rect)
    const before = userAt(view, { x: (prevA.x + prevB.x) / 2, y: (prevA.y + prevB.y) / 2 })
    const after = userAt(next, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
    expect(after.x).toBeCloseTo(before.x, 9)
    expect(after.y).toBeCloseTo(before.y, 9)
  })

  it('zoomt um die Fingermitte, wenn beide Finger symmetrisch auseinandergehen', () => {
    const mid = { x: 110, y: 220 }
    const anchor = userAt(view, mid)
    const next = pinchStep(
      view,
      { x: 100, y: 220 },
      { x: 120, y: 220 },
      { x: 90, y: 220 },
      { x: 130, y: 220 },
      rect,
    )
    // Doppelter Abstand ⇒ halbe Breite (doppelter Zoom), Seitenverhältnis bleibt.
    expect(next.w).toBeCloseTo(200, 9)
    expect(next.w / next.h).toBeCloseTo(view.w / view.h, 9)
    const after = userAt(next, mid)
    expect(after.x).toBeCloseTo(anchor.x, 9)
    expect(after.y).toBeCloseTo(anchor.y, 9)
  })

  it('begrenzt die Breite vor dem Verankern – kein Wegdriften am Zoom-Anschlag', () => {
    const mid = { x: 110, y: 220 }
    const anchor = userAt(view, mid)
    const next = pinchStep(
      view,
      { x: 105, y: 220 },
      { x: 115, y: 220 },
      { x: 10, y: 220 },
      { x: 210, y: 220 },
      rect,
      { minW: 300, maxW: 1000 },
    )
    expect(next.w).toBeCloseTo(300, 9)
    const after = userAt(next, mid)
    expect(after.x).toBeCloseTo(anchor.x, 9)
    expect(after.y).toBeCloseTo(anchor.y, 9)
  })

  it('lässt den Ausschnitt bei Fingerabstand 0 unverändert', () => {
    const p = { x: 50, y: 50 }
    expect(pinchStep(view, p, p, { x: 60, y: 60 }, { x: 70, y: 70 }, rect)).toBe(view)
  })
})

describe('classifyPointerUp', () => {
  const quick = { everMulti: false, maxMove: 0, durationMs: 80 }
  const up = { x: 100, y: 100, t: 1000 }

  it('erkennt Ziehen, Mehrfinger-Gesten und zu langes Drücken nicht als Tipp', () => {
    expect(classifyPointerUp({ ...quick, maxMove: TAP_SLOP + 1 }, up, null)).toBe('none')
    expect(classifyPointerUp({ ...quick, everMulti: true }, up, null)).toBe('none')
    expect(classifyPointerUp({ ...quick, durationMs: TAP_MAX_MS }, up, null)).toBe('none')
  })

  it('wertet einen einzelnen Tipp als Tipp', () => {
    expect(classifyPointerUp(quick, up, null)).toBe('tap')
  })

  it('wertet einen schnellen zweiten Tipp nach einem Fehltipp als Doppeltipp', () => {
    const prev = { x: 110, y: 95, t: up.t - DOUBLE_TAP_MS + 1, consumed: false }
    expect(classifyPointerUp(quick, up, prev)).toBe('double')
  })

  it('wertet den zweiten Tipp als eigenen Tipp, wenn der erste einen Punkt traf (MAP-12)', () => {
    const prev = { x: 110, y: 95, t: up.t - 100, consumed: true }
    expect(classifyPointerUp(quick, up, prev)).toBe('tap')
  })

  it('wertet zu späte oder zu weit entfernte zweite Tipps als eigene Tipps', () => {
    expect(
      classifyPointerUp(quick, up, { x: 100, y: 100, t: up.t - DOUBLE_TAP_MS, consumed: false }),
    ).toBe('tap')
    expect(
      classifyPointerUp(quick, up, {
        x: 100 + DOUBLE_TAP_SLOP,
        y: 100,
        t: up.t - 50,
        consumed: false,
      }),
    ).toBe('tap')
  })
})
