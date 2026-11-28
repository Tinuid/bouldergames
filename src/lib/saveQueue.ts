// Speichern je Eingabe-Editor serialisieren (UI-01, CS-04, CS-05).
//
// Jeder Tipp im ResultEditor schreibt einen ABSOLUTEN Stand (status, attempts). Liefen die
// Upserts parallel, könnte ein älterer Stand einen neueren überholen; ein Reload zwischen zwei
// Taps setzte den Zähler zurück. Darum:
// - höchstens ein Request gleichzeitig;
// - was während eines Requests gewünscht wird, merkt sich die Queue – nur der LETZTE Stand wird
//   danach gesendet (Zwischenstände sind überholt);
// - scheitert ein Request, verfällt der gemerkte Stand und `onSettled` meldet den Fehler: der
//   Editor springt auf den Stand aus der Datenbank zurück, statt einen nie gespeicherten Wert
//   anzuzeigen.
// Rein und ohne React, damit die Abläufe testbar sind.

export type SaveSettled = { ok: true } | { ok: false; error: unknown }

export interface SaveQueue<T> {
  // Neuen Wunschstand einreihen.
  push(value: T): void
  // Läuft gerade ein Request (oder steht einer an)? Solange ruht der Abgleich mit den Props.
  readonly busy: boolean
}

export function createSaveQueue<T>(
  send: (value: T) => Promise<unknown>,
  // Wird gerufen, sobald die Queue leer ist: nach dem letzten erfolgreichen Request oder nach
  // dem ersten gescheiterten.
  onSettled: (result: SaveSettled) => void,
): SaveQueue<T> {
  let inFlight = false
  let pending: { value: T } | null = null

  function run(value: T) {
    inFlight = true
    // Über then() gestartet, damit auch ein synchroner Wurf in `send` als Fehler ankommt.
    Promise.resolve()
      .then(() => send(value))
      .then(
        () => {
          if (pending) {
            const next = pending.value
            pending = null
            run(next)
            return
          }
          inFlight = false
          onSettled({ ok: true })
        },
        (error: unknown) => {
          pending = null
          inFlight = false
          onSettled({ ok: false, error })
        },
      )
  }

  return {
    push(value: T) {
      if (inFlight) pending = { value }
      else run(value)
    },
    get busy() {
      return inFlight
    },
  }
}
