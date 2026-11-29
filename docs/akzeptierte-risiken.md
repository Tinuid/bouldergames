# Akzeptierte Risiken

Gepflegte Liste der Punkte, die **bewusst nicht** behoben werden – Stand Version 1.34.0 (Audit Ende
November 2026, Belege je ID unter `audit/`). Ersetzt die Liste offener Punkte im archivierten
`docs/archive/CODE_REVIEW.md`. Wer einen Punkt doch angeht, streicht ihn hier und nennt die Version.


Das Release „Host-Rechte“ (1.32.0, Migration `0026`) hat DB-03 teilweise, DB-04, DB-15, CS-13 und #1
behoben: Löschen und Wieder öffnen nur durch den Host, keine Grad-Änderung nach Spielende, neue Challenges
ohne geteilte Steuerung, Ergebnisse fest an ihre Session gebunden, ein ausgetretener Host verliert seine
Rechte. Serverseitig wirkt das erst, wenn `0026` eingespielt ist; was danach bewusst offen bleibt, steht
unten unter DB-03 (Rest).

Das Release „Hallenkarte“ (1.33.0, ohne Migration) hat MAP-01, MAP-02, MAP-04 bis MAP-08, MAP-12 bis
MAP-15, MAP-22, MAP-24, MAP-40 und CS-11 behoben (MAP-03 und MAP-39 schon mit 1.31.0). Für MAP-02 ist das
Zurücksetzen der Zustände die endgültige Lösung; der Reducer aus MAP-11 bleibt zurückgestellt (siehe unten).

Das Release „Lesbarkeit & Auslieferung“ (1.34.0, ohne Migration) hat UI-05 bis UI-09, UI-16 (Namen und
Fokusführung, ohne Fokusfalle), UI-17, MAP-09, MAP-10, MAP-25, MAP-29, MAP-35, OPS-03, OPS-11, OPS-17,
OPS-18, OPS-19 und OPS-24 behoben. Die CSP läuft vorerst nur als `Report-Only` (siehe unten).

## Datenbank und Speicher

| ID | Risiko | Warum akzeptiert |
|---|---|---|
| DB-02 | Bucket `boulder-images` ohne Größen- und Typgrenze; unreferenzierte Uploads werden nicht aufgeräumt. | Der Client verkleinert jedes Foto vor dem Upload; Missbrauch setzt eine eigene, absichtlich gebaute Anfrage voraus. Neu bewerten, wenn der Speicherverbrauch auffällt. |
| DB-05 | Client-gesetzte Zeitstempel (`created_at` in der Zukunft) machen eine Session immun gegen das nächtliche Cleanup; sie stünde dauerhaft oben in „Laufende Sessions“. | Nur per eigener REST-Anfrage erreichbar; Folge ist eine liegen gebliebene Session, kein Datenverlust. Bei Auffälligkeit per SQL löschen. |
| DB-06 | Keine Längengrenzen auf Texten (Namen, Feedback). | Kleine, bekannte Nutzergruppe; das UI begrenzt die Eingabe nicht, aber niemand profitiert vom Aufblähen. |
| DB-07 | Fotos gelöschter oder geänderter Boulder bleiben über ihre öffentliche URL erreichbar. | Öffentlicher Bucket ist gewollt; die Fotos zeigen Wände, keine Personen. |
| DB-08 | Die Edge Function löscht Storage-Objekte erst nach dem DB-Commit und ohne Wiederholung. | Schlimmstenfalls bleibt ein Foto liegen; kein Datenverlust. |
| DB-09 | Spaltenoffene Updates (fremde uids beim Host, hartes Teilnehmer-Löschen). Boulder zwischen Sessions verschieben geht seit `0026` nicht mehr. | Nur über eigene Anfragen am UI vorbei erreichbar; die Community spielt auf Ehrlichkeit. |
| DB-10 | Keine Wertebereiche für `seq`, `points`, `attempts` und Punkteregeln; Überläufe blockieren Funktionen. | Das UI erzeugt nur kleine Werte; ein Überlauf trifft nur die eigene, manipulierte Session. |
| DB-13 | 0004 und 0007 nennen sich „idempotent“, setzen beim erneuten Lauf aber überholte Fassungen ein. | Dokumentiert: CLAUDE.md nennt je Migration, welche ältere danach nicht erneut laufen darf. |
| DB-14 | FKs auf `auth.users` ohne `on delete`, fehlende FK-Indizes. | Anonyme Nutzer werden heute nie gelöscht; erst relevant, wenn ein Aufräumen verwaister `auth.users` kommt. |
| DB-16 | Der Wochen-Bonus ist innerhalb einer Session vervielfachbar (`gym_boulder_id` per Anfrage leeren, denselben Karten-Boulder erneut übernehmen). | Erfordert bewusstes Ausnutzen am UI vorbei; kaum Zusatzschaden gegenüber dem bekannten Punkte-Vertrauensmodell (#2). |
| #3 | `sessions_select using (true)`: jeder Angemeldete liest alle Sessions samt `join_code` – Beitritt ohne geteilten Code bleibt technisch möglich. | Voraussetzung für die Lobby „Laufende Sessions“. Die schlimmsten Folgen hat 1.32.0/`0026` entschärft (siehe DB-03 Rest). |
| DB-03 (Rest) | Wer ohne Code beitritt, ist Vollmitglied: er kann eine laufende Challenge bei `shared_control` beenden, bei `shared_scoring` fremde Ergebnisse ändern, Boulder anlegen, umfärben, umfotografieren und löschen. | Entscheidung „Zwischenlösung“ (1.32.0): Beitritt per Code-RPC hätte die Lobby und alte App-Versionen gebrochen. Wieder öffnen und Löschen bleiben beim Host, neue Challenges starten ohne geteilte Steuerung, der Endstand lässt sich nicht mehr über den Grad verschieben. |
| – | Ein Boulder lässt sich nach Spielende noch löschen und verschiebt damit den Endstand – seit `0026` der einzige Weg, einen Endstand nachträglich zu ändern. | Bewusst keine Lösch-Sperre auf `boulders` (Konflikt mit Cascade und Cleanup); das UI blendet Bearbeiten nach Spielende aus. Grad und `session_id` sperrt seit `0026` ein Trigger. |
| DB-15 (Folge) | Verlässt der Host die Challenge, kann bis zu seinem Wiederbeitritt niemand löschen, wieder öffnen, Einstellungen ändern oder neu berechnen; bei `shared_control = false` auch nicht beenden. Eine Host-Übergabe gibt es nicht. | Entscheidung 1.32.0: Verlassen entzieht Rechte, auch dem Host. Die Rückfrage beim Verlassen warnt ihn; das nächtliche Cleanup räumt verwaiste Challenges nach 14 Tagen ab. |
| – | Geht die anonyme Identität verloren (Website-Daten gelöscht, anderes Gerät), sind Host-Rechte, Teilnahmen und Karten-Marken für dieses Gerät weg. | Folge des Konzepts „keine Accounts“. Ein späterer Login per `linkIdentity` würde sie erhalten. 1.31.0 verhindert zumindest den Verlust durch einen Netzwackler beim Start (CS-06). |
| CS-02 (Server) | Ein Ergebnis wird mit dem Grad aus dem React-State berechnet; der Server prüft ihn nicht gegen `boulders.difficulty`. | Die echte Lösung braucht eine Migration (Trigger oder RPC). Das Fenster ist klein (nur bei gleichzeitiger Grad-Änderung im Multiplikator-Modus); „Punkte neu berechnen“ heilt es. |

## App und Auslieferung

| ID | Risiko | Warum akzeptiert |
|---|---|---|
| UI-04 | Android-Zurück schließt keine Overlays, sondern verlässt die Challenge. | Bräuchte History-Einträge je Overlay; mit dem Refactor von `SessionView` neu angehen. |
| UI-16 / MAP-29 (Rest) | Dialoge ohne Fokusfalle: Tab verlässt einen offenen Dialog. | Seit 1.34.0 haben alle Dialoge einen Namen, der Fokus springt beim Öffnen hinein und beim Schließen zurück; Escape, `aria-modal` und Scroll-Sperre sind da. Die Falle (oder `inert` auf dem Rest) kommt mit dem Refactor. |
| – | `--ok` und `--bad` als kleine Schrift liegen teils unter 4,5:1 (`--ok` auf `--bg` ≈ 3,8, Weiß auf `--ok` ≈ 4,4, `--bad` auf `--surface-2` ≈ 4,4). | Nicht Teil von UI-08 (dort: `--muted`, `--faint`, Akzent). Die Farben tragen Bedeutung, die auch als Text danebensteht (Punkte mit Vorzeichen, „Top“); bei der nächsten Token-Runde mit nachziehen. |
| OPS-03 (Rest) | Die Content-Security-Policy ist nur `Report-Only` – Verstöße erscheinen in der Konsole, blockiert wird nichts. | Erst scharf schalten, wenn Login, Realtime, Foto-Upload, Karte und Lightbox in der Preview ohne CSP-Meldungen laufen (Header in `vercel.json` umbenennen). Die Vercel-Toolbar (`vercel.live`) erzeugt auf Previews eigene Meldungen, die in Produktion nicht auftreten. |
| UI-27 / MAP-11 | `SessionView` und `GymMap` sind sehr große Komponenten; `GymMap` hält seine Modi in losen Flags statt in einer Modus-Maschine. | Refactor bewusst zurückgestellt; die Vorschläge stehen in `audit/3-session-ui.md` §3 und `audit/4-hallenkarte.md` §3. Die bekannten ungültigen Kombinationen räumen seit 1.33.0 `enterSelectMode` und `lockAdmin` ab (MAP-02). |
| OPS-02 | Kein Versions-Gate: alte Bundles schreiben nach bedeutungsändernden Migrationen weiter. | Ersatz: solche Migrationen erst ausrollen, wenn die Vorversion einige Tage draußen ist (CLAUDE.md, PWA-Update). |
| OPS-09 | Die Update-Aktivierung in einem Tab lädt alle anderen Tabs ohne Dialog-Prüfung neu. | Die PWA läuft praktisch in einem Fenster; der Fall ist selten. |
| OPS-10 | Die `dialogOpen()`-Heuristik blockiert grob und schützt Formulare außerhalb von Dialogen nicht. | Das Update-Banner lässt den Nutzer selbst neu laden; Formulare außerhalb von Dialogen sind kurz. |
| OPS-12 | Nur ein SVG-Icon (`any maskable`), kein PNG, kein `apple-touch-icon`. | Installation funktioniert auf den genutzten Geräten. |
| OPS-29 | CLAUDE.md ist sehr lang (Tokenkosten je Agenten-Session). | Aufteilen nach `docs/` kostet Pflegeaufwand; bewusst später. |
| – | Updates von react-router (6.30.6) und supabase-js stehen aus. | Die App ist von GHSA-wrjc-x8rr-h8h6 nicht betroffen (UI-35); Updates gebündelt in einem eigenen Release. |
| MAP-42 | Der Passwortmanager bietet an, das Lageplan-Passwort zu speichern (`autoComplete="current-password"`). | Bewusst so gelassen: es pflegen wenige Personen. Neu entscheiden, sobald der Schlüssel an mehr Leute geht. |
