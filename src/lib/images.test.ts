import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makePreviewBlob, prepareBoulderImage } from './images'

// Die Tests laufen ohne DOM: createImageBitmap und das Canvas werden gestubbt. Geprüft
// wird nur, wie oft verkleinert wird – nicht das Bild selbst.
let decodes = 0
let failNextDecode = false

beforeEach(() => {
  decodes = 0
  failNextDecode = false
  vi.stubGlobal('createImageBitmap', async () => {
    decodes++
    if (failNextDecode) {
      failNextDecode = false
      throw new Error('kaputt')
    }
    return { width: 4000, height: 3000, close() {} }
  })
  vi.stubGlobal('document', {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({ drawImage() {} }),
      toBlob: (cb: (b: Blob) => void) => cb(new Blob(['jpeg'], { type: 'image/jpeg' })),
    }),
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function photo() {
  return new File(['x'], 'foto.jpg', { type: 'image/jpeg' })
}

describe('prepareBoulderImage', () => {
  it('verkleinert dieselbe Datei für Vorschau und Upload nur einmal', async () => {
    const file = photo()
    const preview = await makePreviewBlob(file)
    const upload = await prepareBoulderImage(file)
    expect(upload).toBe(preview)
    expect(decodes).toBe(1)
  })

  it('teilt sich auch eine noch laufende Verkleinerung', async () => {
    const file = photo()
    const [a, b] = await Promise.all([makePreviewBlob(file), prepareBoulderImage(file)])
    expect(a).toBe(b)
    expect(decodes).toBe(1)
  })

  it('verkleinert eine andere Datei neu', async () => {
    await prepareBoulderImage(photo())
    await prepareBoulderImage(photo())
    expect(decodes).toBe(2)
  })

  it('merkt sich keinen Fehlschlag, der nächste Aufruf versucht es erneut', async () => {
    const file = photo()
    failNextDecode = true
    await expect(makePreviewBlob(file)).rejects.toThrow('kaputt')
    await expect(prepareBoulderImage(file)).resolves.toBeInstanceOf(Blob)
    expect(decodes).toBe(2)
  })
})
