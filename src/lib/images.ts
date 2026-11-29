import { supabase } from './supabase'
import { toError } from './errors'

// Storage-Bucket für Boulder-Fotos (siehe supabase/migrations/0002_boulder_images.sql).
const BUCKET = 'boulder-images'

// Boulder-Fotos sind oft Handy-Aufnahmen mit mehreren MB. Vor dem Upload
// client-seitig auf eine sinnvolle Kantenlänge verkleinern und als JPEG
// komprimieren – spart Bandbreite, Storage und macht Thumbnails schnell.
const MAX_EDGE = 1600
const JPEG_QUALITY = 0.82

// VORÜBERGEHEND (Diagnose: Speichern mit Foto auf der Karte dauert 10–20 s):
// Zeitstempel (performance.now()) der einzelnen Upload-Schritte plus Bildmaße.
export interface UploadMarks {
  decoded?: number
  drawn?: number
  encoded?: number
  uploaded?: number
  width?: number
  height?: number
}

/**
 * Verkleinert ein Bild via Canvas auf max. MAX_EDGE (längere Kante) und gibt
 * einen JPEG-Blob zurück. Lässt kleinere Bilder in der Auflösung unangetastet
 * (komprimiert sie aber dennoch zu JPEG).
 */
async function downscaleToJpeg(file: File, marks?: UploadMarks): Promise<Blob> {
  const bitmap = await loadBitmap(file)
  if (marks) {
    marks.decoded = performance.now()
    marks.width = bitmap.width
    marks.height = bitmap.height
  }
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
    const width = Math.round(bitmap.width * scale)
    const height = Math.round(bitmap.height * scale)

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas-Kontext nicht verfügbar.')
    ctx.drawImage(bitmap, 0, 0, width, height)
    if (marks) marks.drawn = performance.now()

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY),
    )
    if (!blob) throw new Error('Bild konnte nicht verarbeitet werden.')
    if (marks) marks.encoded = performance.now()
    return blob
  } finally {
    // ImageBitmap freigeben, falls genutzt.
    if ('close' in bitmap && typeof bitmap.close === 'function') bitmap.close()
  }
}

// createImageBitmap respektiert standardmäßig die EXIF-Orientierung nicht
// überall gleich – mit Option erzwingen, damit Hochformat-Fotos korrekt sind.
async function loadBitmap(file: File): Promise<ImageBitmap> {
  return await createImageBitmap(file, { imageOrientation: 'from-image' })
}

// Zufällige UUID v4.
//
// crypto.randomUUID() gibt es NUR in sicheren Kontexten (https bzw. localhost) –
// beim Testen über das lokale Netz per http fehlt die Funktion und der Upload bräche
// mit "crypto.randomUUID is not a function" ab. crypto.getRandomValues() ist dagegen
// überall verfügbar (und wird in codes.ts schon genauso genutzt), also bauen wir die
// UUID im Zweifel selbst.
function randomUuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()

  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40 // Version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80 // Variante 1
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-')
}

/**
 * Verkleinerte Vorschau zu einem frisch gewählten Foto – in derselben Größe, die
 * später hochgeladen wird, die Vorschau zeigt also genau das Ergebnis.
 *
 * Warum nicht einfach URL.createObjectURL(file)? Ein Kamerabild hat schnell 4000 px
 * Kantenlänge (~30 MB als dekodierte Bitmap). Chrome Android gibt diesen Grafik-
 * speicher frei, solange die App im Hintergrund ist – und die Kamera schickt sie
 * genau dorthin. Beim Zurückkehren musste das Riesenbild neu aufgebaut werden, und
 * der ganze Bildschirm flackerte (siehe BUGREPORT-foto-flackern.md).
 */
export function makePreviewBlob(file: File): Promise<Blob> {
  return downscaleToJpeg(file)
}

/**
 * Verkleinert das Bild und lädt es in den Storage-Bucket. Der Pfad beginnt mit
 * der user_id (von der Storage-RLS verlangt), gefolgt von einer zufälligen UUID.
 * Gibt den Objekt-Pfad zurück, der in boulders.image_path persistiert wird.
 */
export async function uploadBoulderImage(
  file: File,
  userId: string,
  marks?: UploadMarks,
): Promise<string> {
  const blob = await downscaleToJpeg(file, marks)
  const path = `${userId}/${randomUuid()}.jpg`
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, {
    contentType: 'image/jpeg',
    // Der Pfad ist eine frische uuid und wird nie überschrieben (upsert: false) – das Foto
    // darf darum ein Jahr im Browser-Cache bleiben (Default von storage-js: 1 Stunde).
    cacheControl: '31536000',
    upsert: false,
  })
  if (error) throw toError(error)
  if (marks) marks.uploaded = performance.now()
  return path
}

/**
 * Löscht ein Boulder-Bild aus dem Storage (best-effort). Die Storage-RLS erlaubt
 * das Löschen nur im eigenen Ordner (Pfad beginnt mit der user_id) – ein Host, der
 * ein fremdes Bild ersetzt, darf dessen Datei evtl. nicht entfernen. Ein verwaistes
 * Objekt im öffentlichen Bucket ist unkritisch, daher wird ein Fehler verschluckt.
 */
export async function deleteBoulderImage(path: string | null | undefined): Promise<void> {
  if (!path) return
  try {
    await supabase.storage.from(BUCKET).remove([path])
  } catch {
    // bewusst ignoriert
  }
}

/** Baut die öffentliche URL zu einem gespeicherten Boulder-Bild-Pfad. */
export function boulderImageUrl(path: string | null | undefined): string | null {
  if (!path) return null
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
}
