import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { NETWORK_ERROR_TEXT, isPermanentLoadError, type LoadErrorKind } from '../lib/errors'
import { forgetSession } from '../lib/localHistory'

interface Props {
  sessionId: string | undefined
  kind: LoadErrorKind
  // Anzeigetext aus errorMessage (nur für `other` genutzt).
  message: string | null
  onRetry: () => void
}

/**
 * Fehlerbildschirm, wenn eine Challenge nicht geladen werden kann (SessionView, Rangliste).
 * Unterscheidet „gibt es nicht (mehr)“ von „keine Verbindung“: nur im ersten Fall fliegt der
 * Eintrag aus „Zuletzt gespielt“, sonst gibt es „Erneut versuchen“ (UI-06).
 */
export default function SessionLoadError({ sessionId, kind, message, onRetry }: Props) {
  const permanent = isPermanentLoadError(kind)

  useEffect(() => {
    if (permanent && sessionId) forgetSession(sessionId)
  }, [permanent, sessionId])

  const title =
    kind === 'network'
      ? 'Keine Verbindung'
      : permanent
        ? 'Challenge nicht gefunden'
        : 'Laden fehlgeschlagen'
  const text =
    kind === 'notFound'
      ? 'Diese Challenge gibt es nicht (mehr) – vielleicht wurde sie gelöscht.'
      : kind === 'invalid'
        ? 'Der Link ist ungültig – vielleicht wurde er beim Kopieren abgeschnitten.'
        : kind === 'network'
          ? NETWORK_ERROR_TEXT
          : (message ?? 'Bitte gleich noch einmal versuchen.')

  return (
    <div
      role="alert"
      className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-3 p-6 text-center"
    >
      <h1 className="font-display text-xl font-bold">{title}</h1>
      <p className="text-muted">{text}</p>
      {!permanent && (
        <button type="button" className="btn-primary" onClick={onRetry}>
          Erneut versuchen
        </button>
      )}
      <Link to="/" className={permanent ? 'btn-primary' : 'btn-secondary'}>
        Zur Startseite
      </Link>
    </div>
  )
}
