import type { UploadMarks } from './images'

// VORÜBERGEHEND (Diagnose 1.34.1): Speichern eines Karten-Boulders mit Foto dauert auf
// einem Pixel 7a 10–20 s, der Server braucht laut Logs für Upload und Speichern aber
// zusammen unter 0,5 s, und die Foto-Vorschau erscheint sofort. Diese Messung zeigt nach
// dem Speichern, welcher Schritt auf dem Gerät die Zeit frisst. Nach der Auswertung
// samt Aufrufen in GymMap/MapBoulderDialog/images.ts wieder entfernen.

const LAG_TICK_MS = 50

export function startSaveDiagnosis(submittedAt: number | undefined, file: File) {
  const start = performance.now()
  const marks: UploadMarks = {}

  // Längste Lücke zwischen zwei 50-ms-Ticks: zeigt, ob der Haupt-Thread blockiert ist.
  let last = start
  let worstGap = 0
  const timer = window.setInterval(() => {
    const now = performance.now()
    worstGap = Math.max(worstGap, now - last)
    last = now
  }, LAG_TICK_MS)

  function stop() {
    window.clearInterval(timer)
  }

  function finish() {
    stop()
    const saved = performance.now()
    const ms = (from: number | undefined, to: number | undefined) =>
      from != null && to != null ? `${Math.round(to - from)} ms` : '–'
    const lines = [
      'Messung Speichern mit Foto (bitte Screenshot schicken):',
      `Tipp bis Start: ${ms(submittedAt, start)}`,
      `Foto lesen: ${ms(start, marks.decoded)}`,
      `Verkleinern: ${ms(marks.decoded, marks.drawn)}`,
      `JPEG erzeugen: ${ms(marks.drawn, marks.encoded)}`,
      `Hochladen: ${ms(marks.encoded, marks.uploaded)}`,
      `Speichern: ${ms(marks.uploaded, saved)}`,
      `Gesamt: ${ms(submittedAt ?? start, saved)}`,
      `Längste Blockade: ${Math.round(worstGap)} ms`,
      `Foto: ${(file.size / 1e6).toFixed(1)} MB, ${file.type || '?'}, ${marks.width ?? '?'}×${marks.height ?? '?'}`,
    ]
    // Erst nach dem Schließen des Dialogs zeigen, damit die Meldung nichts aufhält.
    window.setTimeout(() => window.alert(lines.join('\n')), 300)
  }

  return { marks, finish, stop }
}
