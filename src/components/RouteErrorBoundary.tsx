import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

// Fängt Render- und Effekt-Fehler eines Screens ab, damit die installierte PWA nicht als weiße
// Seite ohne Reload-Knopf stehen bleibt (UI-15). Sitzt um <Routes> und wird über
// `key={location.pathname}` bei jedem Screenwechsel zurückgesetzt – „Zur Startseite“ wechselt
// den Pfad und räumt den Fehler damit ab.
export default class RouteErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('Unerwarteter Fehler in der Ansicht', error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div
        role="alert"
        className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-3 p-6 text-center"
      >
        <h1 className="font-display text-xl font-bold">Da ist etwas schiefgelaufen</h1>
        <p className="text-muted">
          Diese Ansicht konnte nicht angezeigt werden. Deine gespeicherten Ergebnisse sind davon
          nicht betroffen.
        </p>
        <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
          Neu laden
        </button>
        <Link to="/" replace className="btn-secondary">
          Zur Startseite
        </Link>
      </div>
    )
  }
}
