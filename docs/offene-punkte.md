# Offene Punkte

Was nach dem Audit-Umbau (Releases 1.31.0–1.34.0, Migrationen 0025/0026, Ende November 2026) noch
ansteht. Anders als `docs/akzeptierte-risiken.md` (bewusst **nicht** behoben) steht hier, was noch
**getan** werden soll oder bei Gelegenheit neu bewertet wird. Erledigtes streichen und die Version nennen.

## Als Nächstes

- [ ] **CSP scharf schalten (OPS-03).** Seit 1.34.0 schickt `vercel.json` die Policy nur als
  `Content-Security-Policy-Report-Only`. Vorgehen:
  1. App am Rechner mit offener Konsole normal benutzen: Login, Challenge, Live-Updates, Foto-Upload,
     Lightbox, Karte.
  2. Keine roten „Content-Security-Policy“-Meldungen → Header in `vercel.json` von
     `Content-Security-Policy-Report-Only` auf `Content-Security-Policy` umbenennen (Patch-Release).
  3. Beachten: Der Supabase-Projekt-Ref ist in der Policy fest eingetragen, die App liest ihn aus
     `VITE_SUPABASE_URL` – bei einem Projektwechsel beide Stellen ändern. Ein `report-uri` gibt es nicht,
     Verstöße sieht man nur in der Konsole.

## Später, wenn die App mehr Nutzer hat

Gründe und Belege jeweils in `docs/akzeptierte-risiken.md` und `audit/`.

- [ ] **Beitritt nur mit Code (DB-03 Rest, #3).** Heute kann jeder Angemeldete per API jeder Challenge
  beitreten und alle `join_code`s lesen; „öffentlich“ ist nur ein UI-Filter. Lösung: RPC
  `join_session(code, name)`, direkte Inserts sperren, `join_code` privater Sessions nicht mehr lesbar.
  Berührt Lobby, Beitritt per Link und Wiederbeitritt – eigenes Paket mit Migration.
- [ ] **Bucket-Limits und Foto-Aufräumen (DB-02, DB-07, DB-08).** Größen- und Typgrenze für
  `boulder-images`, unreferenzierte Uploads aufräumen (Outbox mit Referenzabgleich).
- [ ] **Separates Supabase-Projekt für Entwicklung/Tests** (oder Supabase Branching). Bis dahin
  schreiben Dev-Server und Vercel-Previews in die Produktions-DB, und Migrations-Proben laufen gegen
  Produktion (mit garantiertem Rollback, siehe `supabase/checks/`).
- [ ] **Weitere Server-Härtung** (DB-05, DB-06, DB-09, DB-10, DB-16): Zeitstempel serverseitig, Längen- und
  Wertebereichs-CHECKs, Schlüsselspalten einfrieren.

## Kleinkram aus den Reviews

- [ ] `public/icon.svg` und `public/favicon.svg` nutzen noch den alten Akzent `#E2522A` (seit 1.34.0 ist
  `--accent` `#c4441f`). Rein optisch; ein neues App-Icon fällt Nutzern auf.
- [ ] Der erste Test in `src/lib/colors.test.ts` rechnet `colorInk` nach und ist damit tautologisch; die
  Fälle mit benannten Farben tragen.
- [ ] Lageplan-Boulder speichern (MAP-14): Geht nach erfolgreichem Speichern die Antwort verloren (Funkloch),
  löscht der Client das schon verwendete Foto, und ein erneuter Versuch legt einen zweiten Boulder an.
  Nur clientseitig nicht sauber lösbar.
- [ ] Rückweg `supabase/rollback/0026_host_rights_down.sql` ist geschrieben, aber nie ausgeführt worden.

## Bewusst so (nicht ändern ohne Grund)

- Ein Doppeltipp **auf einen Punkt** der Karte zoomt nicht mehr, er wählt aus (MAP-12). Nur ein Doppeltipp
  auf eine freie Stelle zoomt.
- Die kompakte Ergebniszeile („für andere eintragen“) und die Filter-Chips sind seit 1.34.0 breiter
  (44-px-Tippflächen), lange Namen werden früher gekürzt.
