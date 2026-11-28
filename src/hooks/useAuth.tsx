import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { ensureAnonymousSession } from '../lib/supabase'
import { errorMessage } from '../lib/errors'

interface AuthState {
  userId: string | null
  loading: boolean
  error: string | null
}

// Anzeigetext für einen gescheiterten Auth-Bootstrap. Auth-Fehler tragen einen sprechenden
// Code (z.B. anonymous_provider_disabled) – der hilft beim Einrichten, darum hängt er am Text.
function authErrorText(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code
  const suffix = typeof code === 'string' && code ? ` (${code})` : ''
  return errorMessage(err, `Anmeldung fehlgeschlagen${suffix}.`)
}

const AuthContext = createContext<AuthState>({ userId: null, loading: true, error: null })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ userId: null, loading: true, error: null })

  useEffect(() => {
    let cancelled = false
    ensureAnonymousSession()
      .then((userId) => {
        if (!cancelled) setState({ userId, loading: false, error: null })
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setState({
            userId: null,
            loading: false,
            error: authErrorText(err),
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>
}

// Provider + zugehöriger Hook bewusst in einer Datei (gängiges Context-Muster). Die
// Fast-Refresh-Regel greift nur beim Hot-Reload dieser einen Datei – akzeptiert.
// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  return useContext(AuthContext)
}
