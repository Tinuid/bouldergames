# Backup und Wiederherstellung

Die Datenbank ist Produktion – es gibt kein separates Dev-Projekt. Sitzungsdaten sind kurzlebig
(das nächtliche Cleanup löscht sie ohnehin), **langlebig** sind der Hallenkatalog (`gyms`,
`gym_boulders`), die Karten-Marken (`gym_ticks`), das Feedback und `app_config` (Passwort-Hashes).

## Regelmäßig prüfen

1. Supabase-Dashboard → **Database → Backups**: Welche Backups bietet der aktuelle Plan, wie alt ist das
   jüngste, gibt es Point-in-Time-Recovery? Ergebnis mit Datum hier notieren.
2. Der Storage-Bucket `boulder-images` ist **nicht** Teil der Datenbank-Backups. Fotos des Hallenkatalogs
   bei Bedarf separat sichern (Dashboard → Storage, oder per Skript mit dem Service-Key).

## Vor jeder bedeutungsändernden Migration: `pg_dump`

Gemeint sind Migrationen, die vorhandene Daten umschreiben (Beispiele: 0018 rechnete Positionen um, 0024
schlüsselte Grad-Codes um), nicht reine `add column if not exists`.

Verbindungsdaten: Dashboard → **Connect** → „Session pooler“ (IPv4) oder „Direct connection“. Das
Passwort nie in die Shell-History oder ein Repo schreiben – per Umgebungsvariable `PGPASSWORD` oder
Abfrage.

```powershell
pg_dump "postgresql://postgres.<projekt-ref>@<pooler-host>:5432/postgres" --schema=public --format=custom --file "backup-$(Get-Date -Format yyyyMMdd-HHmm).dump"
```

Die Datei liegt außerhalb des Repos (sie enthält Nutzerdaten). Vor dem Einspielen der Migration prüfen,
dass sie nicht leer ist (`pg_restore --list <datei>` zeigt die Tabellen).

## Wiederherstellen

Erst in einem **leeren** Projekt üben, nie direkt in Produktion. Einzelne Tabellen lassen sich gezielt
zurückholen, z.B. der Hallenkatalog:

```powershell
pg_restore --data-only --table=gym_boulders --dbname "<verbindung>" <datei>
```

Vorher die Zieltabelle leeren bzw. Konflikte klären – `pg_restore` überschreibt nichts, es fügt ein.
Danach die Migrationen ab dem Stand der Sicherung in Reihenfolge prüfen (CLAUDE.md, Abschnitt
„Voraussetzungen zum Laufen“).
