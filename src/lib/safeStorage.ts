// localStorage ohne Absturz (CS-08). Bei gesperrten Website-Daten wirft schon der ZUGRIFF auf
// `localStorage` (SecurityError), im Privatmodus mancher Browser auch setItem (Quota). Der
// gerätelokale Speicher ist hier überall Bequemlichkeit – ohne ihn läuft die App weiter, nur
// ohne Gedächtnis.

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

// Wert lesen; null, wenn nichts gespeichert oder der Speicher gesperrt ist.
export function safeGet(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null
  } catch {
    return null
  }
}

// Wert schreiben; false, wenn der Speicher gesperrt oder voll ist.
export function safeSet(key: string, value: string): boolean {
  try {
    const s = storage()
    if (!s) return false
    s.setItem(key, value)
    return true
  } catch {
    return false
  }
}

export function safeRemove(key: string): void {
  try {
    storage()?.removeItem(key)
  } catch {
    /* gesperrt: nichts zu entfernen */
  }
}
