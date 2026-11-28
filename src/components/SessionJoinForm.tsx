import { useState } from 'react'
import { errorMessage } from '../lib/errors'

// Beitritt direkt in der Challenge – für einen geteilten Link ohne vorherigen Beitritt und
// nach „Verlassen“ (UI-03, CS-09). Wer schon einmal dabei war, bekommt seinen alten Namen
// vorgeschlagen; das Feld bleibt trotzdem leerbar.
export default function SessionJoinForm({
  sessionName,
  formerName,
  onJoin,
}: {
  sessionName: string
  // Name aus einer früheren (verlassenen) Teilnahme, sonst null.
  formerName: string | null
  // Tritt bei; muss bei einem Fehler ablehnen.
  onJoin: (name: string) => Promise<void>
}) {
  // null = noch nicht angefasst ⇒ der alte Name steht im Feld. Ein leerer String bleibt leer
  // (früher füllte ein `||`-Fallback beim Löschen sofort wieder den alten Namen ein).
  const [name, setName] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const value = name ?? formerName ?? ''

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (joining) return
    if (!value.trim()) {
      setError('Bitte gib deinen Namen ein.')
      return
    }
    setJoining(true)
    setError(null)
    try {
      await onJoin(value)
    } catch (err) {
      console.error('Beitreten fehlgeschlagen', err)
      setError(errorMessage(err, 'Beitreten fehlgeschlagen – bitte erneut versuchen.'))
    } finally {
      setJoining(false)
    }
  }

  return (
    <div className="animate-screen-in mx-auto flex min-h-full max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="font-display text-[34px] font-extrabold tracking-[-0.025em]">{sessionName}</h1>
      <p className="text-muted">
        {formerName != null
          ? 'Du hast diese Challenge verlassen. Tritt wieder bei – deine Ergebnisse sind noch da.'
          : 'Tritt der Challenge bei, um mitzumachen.'}
      </p>
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <div>
          <label className="label" htmlFor="join-name">
            Dein Name
          </label>
          <input
            id="join-name"
            className="input"
            placeholder="z.B. Alex"
            value={value}
            onChange={(e) => setName(e.target.value)}
            autoComplete="nickname"
            autoFocus
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        )}
        <button className="btn-primary" disabled={joining}>
          {joining ? 'Trete bei …' : formerName != null ? 'Wieder beitreten' : 'Beitreten'}
        </button>
      </form>
    </div>
  )
}
