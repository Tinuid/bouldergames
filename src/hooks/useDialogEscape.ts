import { useEffect, useRef, type RefObject } from 'react'

/**
 * Schließt einen Dialog/Sheet bei Escape und sperrt solange den Body-Scroll.
 * Zentralisiert das zuvor in ImageLightbox/PlayerDetail duplizierte Muster, damit
 * auch die Bottom-Sheets (AddBoulderDialog, FeedbackDialog, Menü-Sheet) es nutzen.
 *
 * `active` steuert, ob der Effekt greift – wichtig für Komponenten, die dauerhaft
 * gemountet sind und nur über ein `open`-Prop ein-/ausgeblendet werden (sonst würde
 * der Body-Scroll auch im geschlossenen Zustand gesperrt).
 *
 * `closeBlocked` sperrt nur das Schließen per Escape (z.B. solange gespeichert wird), der
 * Body-Scroll bleibt dabei gesperrt. Scrim und „Abbrechen“ sperrt der Dialog selbst (UI-10).
 *
 * `dialogRef` (das Element mit `role="dialog"`, dazu `tabIndex={-1}`) schaltet die
 * Fokusführung ein (UI-16): beim Öffnen springt der Fokus in den Dialog – auf ein Element mit
 * `data-autofocus` oder sonst auf den Dialog selbst; der Hook wählt nie von sich aus ein
 * Textfeld (sonst klappte auf dem Handy bei jedem Sheet die Tastatur auf), ein Dialog, der die
 * Tastatur will (Passwort, Feedback), setzt `autoFocus` selbst –, beim Schließen zurück auf das
 * auslösende Element, sofern es noch im DOM steht (bei `autoFocus` das vorher fokussierte). Eine Fokusfalle gibt es bewusst nicht
 * (siehe docs/akzeptierte-risiken.md).
 *
 * Escape wird auf `window` abgefangen und ignoriert, wenn es schon verarbeitet wurde
 * (`defaultPrevented`): dnd-kit bricht ein Tastatur-Ziehen mit Escape über einen Listener auf
 * `document` ab und ruft `preventDefault` – der läuft vor dem auf `window`, darum schließt
 * Escape dann nicht den ganzen Sortier-Dialog (UI-17).
 */
// Offene Dialoge in Öffnungsreihenfolge: Escape schließt nur den obersten. Sonst schlösse ein
// Escape im Passwort-Sheet über dem Boulder-Dialog (GymMap) beide und verwürfe das Formular.
const openDialogs: symbol[] = []

// Body-Scroll: gesperrt, solange irgendein Dialog offen ist. Gemerkt wird der Wert vor dem
// ersten Dialog, zurückgesetzt erst nach dem letzten – sonst stellte beim gleichzeitigen
// Schließen von Sheet und Lightbox (Zurück auf der Karte) das innere „hidden“ wieder her.
let overflowBeforeDialogs = ''

// Das vorletzte fokussierte Element. Ein Feld mit `autoFocus` (Passwort-Sheets, Feedback) holt
// sich den Fokus schon beim Einhängen, also vor dem Effekt unten – dann ist `activeElement` das
// Feld selbst, und der eigentliche Auslöser steht hier.
let currentFocus: Element | null = null
let previousFocus: Element | null = null
if (typeof document !== 'undefined') {
  document.addEventListener('focusin', (e) => {
    previousFocus = currentFocus
    currentFocus = e.target instanceof Element ? e.target : null
  })
  // Fokus geht ins Leere (Tipp auf eine Fläche, iOS fokussiert Knöpfe nicht): sonst gälte ein
  // längst verlassenes Feld als Auslöser, und das Schließen holte dort die Tastatur hoch.
  document.addEventListener('focusout', (e) => {
    if (!e.relatedTarget) currentFocus = null
  })
}

export function useDialogEscape(
  onClose: () => void,
  active = true,
  closeBlocked = false,
  dialogRef?: RefObject<HTMLElement | null>,
) {
  // Über Refs gelesen: ein Wechsel von closeBlocked oder onClose soll den Effekt (und damit
  // Scroll-Sperre und Stapel-Position) nicht neu aufsetzen.
  const blockedRef = useRef(closeBlocked)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    blockedRef.current = closeBlocked
    onCloseRef.current = onClose
  }, [closeBlocked, onClose])

  useEffect(() => {
    if (!active) return
    const id = Symbol('dialog')
    if (openDialogs.length === 0) overflowBeforeDialogs = document.body.style.overflow
    openDialogs.push(id)
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (openDialogs[openDialogs.length - 1] !== id) return
      if (!blockedRef.current) onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'

    // Fokus: Auslöser merken, in den Dialog springen.
    const dialog = dialogRef?.current ?? null
    const active0 = document.activeElement
    const focusedInside = dialog != null && dialog.contains(active0)
    const candidate = focusedInside ? previousFocus : active0
    const trigger =
      candidate instanceof HTMLElement && candidate !== document.body && !dialog?.contains(candidate)
        ? candidate
        : null
    if (dialog && !focusedInside) {
      const target = dialog.querySelector<HTMLElement>('[data-autofocus]') ?? dialog
      target.focus({ preventScroll: true })
    }

    return () => {
      window.removeEventListener('keydown', onKey)
      const i = openDialogs.indexOf(id)
      if (i >= 0) openDialogs.splice(i, 1)
      if (openDialogs.length === 0) document.body.style.overflow = overflowBeforeDialogs
      // Fokus zurückgeben – nur, wenn er noch im (geschlossenen) Dialog oder nirgends liegt;
      // hat der Nutzer inzwischen woanders hingeklickt, bleibt er dort.
      if (dialog && trigger?.isConnected) {
        const now = document.activeElement
        if (!now || now === document.body || dialog.contains(now)) {
          trigger.focus({ preventScroll: true })
        }
      }
    }
  }, [active, dialogRef])
}
