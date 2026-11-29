import { useEffect, useId, useRef, useState } from 'react'
import { submitFeedback } from '../lib/api'
import { useAuth } from '../hooks/useAuth'
import { useDialogEscape } from '../hooks/useDialogEscape'
import { errorMessage } from '../lib/errors'

// Dialog zum Abschicken von freiem Feedback (Name + Text). Wird über den
// Floating-Button auf der Startseite geöffnet. Schreibt in die feedback-Tabelle
// (per RLS nur einfügbar, nicht lesbar – siehe 0006_feedback.sql).
export default function FeedbackDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { userId } = useAuth()
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  // Zählt jedes Öffnen: eine späte Antwort aus einem früheren Öffnen wird verworfen (UI-10).
  const openRunRef = useRef(0)

  // Beim Öffnen Felder/Status zurücksetzen.
  useEffect(() => {
    if (!open) return
    openRunRef.current += 1
    setSaving(false)
    setName('')
    setMessage('')
    setError(null)
    setSent(false)
  }, [open])

  // Escape schließt, Body-Scroll sperren – nur solange das Sheet offen ist.
  // Während des Sendens bleibt der Dialog offen (Scrim, Escape, „Abbrechen“ gesperrt).
  const dialogRef = useRef<HTMLFormElement>(null)
  const titleId = useId()
  useDialogEscape(onClose, open, saving, dialogRef)

  if (!open) return null

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return
    if (!message.trim()) {
      setError('Bitte einen Text eingeben.')
      return
    }
    if (!userId) {
      setError('Noch nicht angemeldet – bitte kurz warten und erneut versuchen.')
      return
    }
    setError(null)
    setSaving(true)
    const run = openRunRef.current
    try {
      await submitFeedback({ userId, name, message })
      if (run === openRunRef.current) setSent(true)
    } catch (err) {
      if (run === openRunRef.current) setError(errorMessage(err, 'Senden fehlgeschlagen.'))
    } finally {
      if (run === openRunRef.current) setSaving(false)
    }
  }

  return (
    <div className="sheet-scrim" onClick={saving ? undefined : onClose}>
      <form
        ref={dialogRef}
        className="sheet outline-none"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <div className="sheet-grip" />
        <h2 id={titleId} className="mb-4 font-display text-[21px] font-extrabold tracking-[-0.02em]">
          Feedback
        </h2>

        {sent ? (
          <div className="flex flex-col gap-4">
            <p className="text-muted">Danke für dein Feedback! 🙌</p>
            <button type="button" className="btn-primary" onClick={onClose}>
              Schließen
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-4">
              <div>
                <label className="label" htmlFor="feedback-name">
                  Name (optional)
                </label>
                <input
                  id="feedback-name"
                  type="text"
                  className="input"
                  placeholder="Anonym"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={60}
                />
              </div>
              <div>
                <label className="label" htmlFor="feedback-message">
                  Dein Feedback
                </label>
                <textarea
                  id="feedback-message"
                  className="input min-h-32 resize-y"
                  placeholder="Was läuft gut, was fehlt, was nervt?"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={2000}
                  autoFocus
                />
              </div>
            </div>
            {error && <p className="mt-3 text-sm text-bad">{error}</p>}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                className="btn-ghost flex-1"
                onClick={onClose}
                disabled={saving}
              >
                Abbrechen
              </button>
              <button type="submit" className="btn-primary flex-1" disabled={saving}>
                {saving ? 'Sende …' : 'Senden'}
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  )
}
