import css from '../index.css?raw'
import {
  BOULDER_COLORS,
  INK_HEX,
  colorInk,
  colorInkHalo,
  colorStops,
  contrastRatio,
} from './colors'

const WHITE = '#ffffff'
const AA = 4.5

describe('contrastRatio', () => {
  it('rechnet nach WCAG (Schwarz/Weiß = 21, gleich = 1)', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5)
    // Bekannter Referenzwert: #767676 auf Weiß ≈ 4,54
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2)
  })
})

describe('colorInk', () => {
  it('wählt für jede Hallen-Farbe die kontraststärkere Ziffer (schlechtester Stop zählt)', () => {
    for (const c of BOULDER_COLORS) {
      const stops = colorStops(c.name)
      const ink = Math.min(...stops.map((s) => contrastRatio(INK_HEX, s)))
      const white = Math.min(...stops.map((s) => contrastRatio(WHITE, s)))
      const expected = ink >= white ? 'var(--ink)' : WHITE
      expect(colorInk(c.name), c.name).toBe(expected)
    }
  })

  it('gibt Grün und Orange dunkle Ziffern (früher weiß mit ≈ 2,8:1)', () => {
    expect(colorInk('grün')).toBe('var(--ink)')
    expect(colorInk('orange')).toBe('var(--ink)')
    expect(colorInk('rot')).toBe('var(--ink)')
    expect(colorInk('gelb')).toBe('var(--ink)')
  })

  it('gibt dunklen Farben weiße Ziffern', () => {
    expect(colorInk('blau')).toBe(WHITE)
    expect(colorInk('schwarz')).toBe(WHITE)
  })

  it('bewertet Zweiton-Farben nach dem schlechteren Stop, nicht nach dem Mittel', () => {
    // Grün-Blau: Weiß hätte über der grünen Hälfte nur ≈ 2,8:1, Tinte über Blau ≈ 3,5:1.
    expect(colorInk('grün-blau')).toBe('var(--ink)')
    // Holz-Schwarz: Tinte verschwände auf der schwarzen Hälfte (≈ 1:1).
    expect(colorInk('holz-schwarz')).toBe(WHITE)
  })

  it('verstärkt den Halo, wenn die Ziffer selbst nicht trägt', () => {
    expect(colorInkHalo('grün')).toBe(WHITE)
    expect(colorInkHalo('schwarz')).toBe('rgba(0,0,0,0.35)')
    expect(colorInkHalo('holz-schwarz')).toBe('rgba(0,0,0,0.6)')
  })

  it('fällt bei unbekannten Namen auf das neutrale Grau zurück', () => {
    expect(colorInk('gibtsnicht')).toBe(colorInk('grau'))
  })
})

// ─── Token-Kontraste aus src/index.css ───────────────────────────────────────

function tokens(): Record<string, string> {
  const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')))
  const out: Record<string, string> = {}
  for (const m of root.matchAll(/--([\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim()
  return out
}

function toHex(rgb: number[]): string {
  return '#' + rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')
}

function parseRgb(hex: string): number[] {
  const h = hex.replace('#', '')
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
}

// rgba(…)-Token über eine deckende Fläche legen.
function composite(rgba: string, bgHex: string): string {
  const m = rgba.match(/rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)/)
  if (!m) throw new Error(`kein rgba: ${rgba}`)
  const a = Number(m[4])
  const bg = parseRgb(bgHex)
  return toHex([1, 2, 3].map((i, k) => Number(m[i]) * a + bg[k] * (1 - a)))
}

describe('Design-Tokens (index.css)', () => {
  const t = tokens()
  const surfaces = ['bg', 'surface', 'surface-2', 'surface-3'].map((k) => [k, t[k]] as const)
  const softOn = (k: 'bg' | 'surface') => composite(t['accent-soft'], t[k])

  it('hält --ink und INK_HEX gleich', () => {
    expect(t.ink.toLowerCase()).toBe(INK_HEX)
  })

  it('--muted erreicht 4,5:1 auf allen Flächen-Tokens', () => {
    for (const [k, bg] of surfaces) {
      expect(contrastRatio(t.muted, bg), `muted auf ${k}`).toBeGreaterThanOrEqual(AA)
    }
    expect(contrastRatio(t.muted, softOn('bg'))).toBeGreaterThanOrEqual(AA)
    expect(contrastRatio(t.muted, softOn('surface'))).toBeGreaterThanOrEqual(AA)
  })

  it('--accent-text erreicht 4,5:1 auf allen Flächen und auf der Akzent-Tönung', () => {
    for (const [k, bg] of surfaces) {
      expect(contrastRatio(t['accent-text'], bg), `accent-text auf ${k}`).toBeGreaterThanOrEqual(AA)
    }
    expect(contrastRatio(t['accent-text'], softOn('bg'))).toBeGreaterThanOrEqual(AA)
    expect(contrastRatio(t['accent-text'], softOn('surface'))).toBeGreaterThanOrEqual(AA)
  })

  it('Weiß auf --accent (Primär-Buttons, aktive Segmente) erreicht 4,5:1', () => {
    expect(t['accent-ink'].toLowerCase()).toBe(WHITE)
    expect(contrastRatio(WHITE, t.accent)).toBeGreaterThanOrEqual(AA)
  })

  it('Section-Labels, Panel-Titel und Placeholder nutzen --muted statt --faint', () => {
    expect(css).toMatch(/\.section-label\s*\{[^}]*text-muted/)
    expect(css).toMatch(/placeholder:text-muted/)
  })
})

// Akzent als Schrift läuft über text-accent-text; ein nacktes text-accent nutzte den helleren
// Flächen-Ton und fiele unter 4,5:1.
describe('Akzent als Schriftfarbe', () => {
  const sources = import.meta.glob('../**/*.tsx', { query: '?raw', import: 'default', eager: true })

  it('kein nacktes text-accent in Komponenten', () => {
    const offenders = Object.entries(sources)
      .filter(([, src]) => /text-accent(?![-\w/])/.test(String(src)))
      .map(([path]) => path)
    expect(offenders).toEqual([])
  })
})
