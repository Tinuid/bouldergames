import { useEffect, useRef } from 'react'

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
 */
// Offene Dialoge in Öffnungsreihenfolge: Escape schließt nur den obersten. Sonst schlösse ein
// Escape im Passwort-Sheet über dem Boulder-Dialog (GymMap) beide und verwürfe das Formular.
const openDialogs: symbol[] = []

export function useDialogEscape(onClose: () => void, active = true, closeBlocked = false) {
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
    openDialogs.push(id)
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape' || openDialogs[openDialogs.length - 1] !== id) return
      if (!blockedRef.current) onCloseRef.current()
    }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      const i = openDialogs.indexOf(id)
      if (i >= 0) openDialogs.splice(i, 1)
      document.body.style.overflow = prev
    }
  }, [active])
}
