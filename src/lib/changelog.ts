// Manuell gepflegter Changelog – unabhängig von den Git-Commits. Einzige Quelle
// der Wahrheit für den "Was ist neu?"-Dialog auf der Startseite (ChangelogDialog).
// Konvention: Bei jedem Version-Bump in package.json gehört ein neuer Eintrag
// OBEN in diese Liste (kurzer deutscher Nutzertext; Zeilenumbrüche via \n werden
// in der Anzeige beibehalten). Siehe CLAUDE.md, Abschnitt "Versionierung".

export interface ChangelogEntry {
  version: string
  // Anzeigedatum im Format TT.MM.JJJJ
  date: string
  text: string
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.34.2',
    date: '29.11.2026',
    text: 'Ein Boulder mit Foto ist wieder in etwa einer Sekunde gespeichert – auf der Hallenkarte dauerte das zuletzt bis zu 20 Sekunden. Die Zeitmessung nach dem Speichern ist wieder weg.',
  },
  {
    version: '1.34.1',
    date: '29.11.2026',
    text: 'Hallenkarte: Wer einen Boulder mit Foto setzt, sieht danach vorübergehend eine Zeitmessung. Sie hilft, das langsame Speichern mit Foto zu finden.',
  },
  {
    version: '1.34.0',
    date: '29.11.2026',
    text: 'Besser lesbar: Grauer Text, Abschnittstitel und die orangen Knöpfe haben mehr Kontrast – auch bei hellem Hallenlicht. Die Grad-Zahl auf den Punkten der Hallenkarte ist auf jeder Farbe gut zu erkennen.\nBesser zu treffen: Kleine Knöpfe wie ✎, ⋯, Schließen, die Filter und der Versuchszähler reagieren auf eine größere Fläche. Die Filter-Chips stehen dafür etwas weiter auseinander, und das Minus im kompakten Versuchszähler ist breiter.\nOhne Netz zeigt eine Challenge jetzt „Keine Verbindung“ mit „Erneut versuchen“ statt „nicht gefunden“. Gelöschte Challenges verschwinden aus „Zuletzt gespielt“.\nEin vergrößertes Foto lässt sich jetzt bis in alle Ecken verschieben.\nFür Screenreader und Tastatur: Dialoge haben Namen, der Fokus springt hinein und beim Schließen zurück, Ranglisten und Zähler werden vollständig vorgelesen, und die Boulder der Hallenkarte sind als Liste erreichbar.',
  },
  {
    version: '1.33.0',
    date: '29.11.2026',
    text: 'Die Hallenkarte lässt sich besser bedienen: Mit zwei Fingern verschiebst du die Karte jetzt auch, und beim Zoomen bleibt der Plan unter den Fingern. Schnell nacheinander angetippte Nachbar-Boulder werden beide ausgewählt, statt die Karte zurückzusetzen. Die Karte ruckelt beim Zoomen weniger.\nZurück zur Challenge führt jetzt wirklich zurück – kein Hin und Her mehr zwischen Karte und Challenge.\nIn eine beendete Challenge lassen sich von der Karte keine Boulder mehr hinzufügen.\nOhne Netz zeigt die Karte „Erneut versuchen“ und lädt von selbst nach, sobald das Netz zurück ist.\nFür die Pflege des Lageplans: Verschieben behält den Bereich, ein Doppeltipp zum Zoomen verschiebt nichts mehr, und ein abgebrochenes Speichern legt keinen Boulder doppelt an.',
  },
  {
    version: '1.32.0',
    date: '29.11.2026',
    text: 'Mehr Ordnung bei den Rechten: „Challenge löschen“ und „Wieder öffnen“ gibt es nur noch für den Host.\nNeue Challenges starten mit „Alle dürfen die Challenge beenden“ ausgeschaltet – wer möchte, schaltet es beim Erstellen oder später in den Einstellungen ein.\nVerlässt der Host die Challenge, sagt ihm die Rückfrage vorher, was ohne ihn nicht mehr geht – bis er wieder beitritt.',
  },
  {
    version: '1.31.0',
    date: '29.11.2026',
    text: 'Speichern ist verlässlicher: Klappt ein Eintrag nicht (z.B. kein Netz in der Halle), springt die Karte auf den gespeicherten Stand zurück, statt ein Ergebnis zu zeigen, das nie angekommen ist. Schnelles Tippen auf „+ Versuch“ verliert keine Versuche mehr. Ein versehentliches Top lässt sich ohne Versuchszähler wieder ganz zurücknehmen.\nFür Hosts: Unter „Einstellungen bearbeiten“ gibt es jetzt „Punkte neu berechnen“ – falls eine Neuberechnung unterbrochen wurde.\nAußerdem: verständliche deutsche Fehlermeldungen, eine Meldung beim Beitreten ohne Netz, und statt einer weißen Seite gibt es bei einem Fehler „Neu laden“.',
  },
  {
    version: '1.30.3',
    date: '29.11.2026',
    text: 'Fotos sind besser geschützt: Das nächtliche Aufräumen alter Challenges löscht nur noch Fotos, die nirgends mehr gebraucht werden – Bilder der Hallenkarte und anderer Challenges bleiben sicher.',
  },
  {
    version: '1.30.2',
    date: '14.11.2026',
    text: 'Neue Versionen melden sich jetzt oben mit „Update verfügbar“ – ein Tipp auf „Neu laden“, und sie ist da. Wer das wegklickt, bekommt das Update beim nächsten Zurückkehren in die App.',
  },
  {
    version: '1.30.1',
    date: '14.11.2026',
    text: 'Nur Flash: Nach Flash oder Nope bleibt nur dein Ergebnis stehen – groß und mit Punkten. Vertippt? Einfach antippen, dann ist der Boulder wieder offen.',
  },
  {
    version: '1.30.0',
    date: '14.11.2026',
    text: 'Nur Flash: ein Versuch pro Boulder. Rechts ein großer Flash-Knopf, links 🪂 Nope für „nicht geflasht“ – den Top-Knopf gibt es dort nicht mehr. Ein Nope zählt als erledigt und verschwindet mit „erledigte ausblenden“.',
  },
  {
    version: '1.29.0',
    date: '14.11.2026',
    text: 'Unter der Haube: Grade werden jetzt so gespeichert, wie sie heißen (Grad 8 ist 8), mit Platz für künftige Grade 9 und 10. Punkte bleiben gleich. Ein gespeicherter Filter auf der Hallenkarte wird dabei einmal zurückgesetzt.',
  },
  {
    version: '1.28.0',
    date: '14.11.2026',
    text: 'Die Moduswahl zeigt jetzt, was kommt: weitere Modi, Spielformen wie Last Man Standing oder Hallen-Bingo und Extras wie ein Zeitlimit, die sich später mit jedem Modus kombinieren lassen. Im Hintergrund rechnen alle Ranglisten jetzt an einer Stelle – die Grundlage für die neuen Spielmodi.',
  },
  {
    version: '1.27.0',
    date: '14.11.2026',
    text: 'Neu: Challenges lassen sich beenden – danach steht der Endstand fest, mit Siegertreppchen oben in der Challenge. Wieder öffnen geht jederzeit.\nWer eine Challenge verlässt, behält seine Ergebnisse: sie zählen ausgegraut weiter, und beim Wiederbeitritt geht es dort weiter.\nNeuer Haken „Alle dürfen die Challenge steuern“ (standardmäßig an): dann darf jeder beenden, nicht nur der Host.',
  },
  {
    version: '1.26.2',
    date: '14.11.2026',
    text: 'Zuverlässiger: Neue App-Versionen kommen jetzt an, sobald du in die App zurückkehrst. Nach Bildschirm-aus oder Funkloch lädt die Challenge den aktuellen Stand nach. Und wenn der Host die Punkteregeln ändert, gehen gleichzeitige Einträge anderer nicht mehr verloren.',
  },
  {
    version: '1.26.1',
    date: '14.11.2026',
    text: 'Die Moduswahl zeigt jetzt unter „Bald verfügbar“ alle geplanten Spielmodi als Vorschau – von Time Attack über Wetten bis Hallen-Bingo. Sag uns per Feedback, welchen du als Nächstes willst.',
  },
  {
    version: '1.26.0',
    date: '14.11.2026',
    text: 'Neu: Spielmodi. Beim Erstellen einer Challenge wählst du jetzt zuerst den Modus. Erster neuer Modus: „Nur Flash“ – nur ein Flash bringt Punkte, ein Top nach Fehlversuchen zählt 0, Minuspunkte gibt es keine. Der Modus lässt sich in den Einstellungen nachträglich ändern. Das bisherige „Spielmodus“ (Klassisch/Multiplikator) heißt jetzt „Wertung“. Auf Wunsch aus dem Feedback.',
  },
  {
    version: '1.25.0',
    date: '14.11.2026',
    text: 'Neu: Boulder der Woche – auf der Hallenkarte mit einem Stern markiert. Wer ihn in eine Challenge übernimmt, bekommt dort doppelte Punkte, auch wenn später ein neuer Boulder der Woche gewählt wird. Auf Wunsch aus dem Feedback.',
  },
  {
    version: '1.24.0',
    date: '14.11.2026',
    text: 'Neuer Schwierigkeitsgrad 8 – auf Wunsch aus dem Feedback. Im Multiplikator-Modus zählt er 8-fach.',
  },
  {
    version: '1.23.2',
    date: '14.11.2026',
    text: 'Kosten Fehlversuche in einer Challenge keine Punkte, zeigen Spieler-Vergleich und Boulder-Rangliste keine Versuchsanzahl mehr an – vorher stand dort bei jedem Top „2 Versuche“. Danke an Philipp fürs Feedback!',
  },
  {
    version: '1.23.1',
    date: '14.11.2026',
    text: 'Der versteckte Diagnose-Modus ist wieder ausgebaut – das Bildschirm-Flackern nach dem Fotografieren ist behoben. Für dich ändert sich nichts.',
  },
  {
    version: '1.23.0',
    date: '11.11.2026',
    text: 'Neue Boulder-Farbe „holz-schwarz“ für Holzgriffe mit schwarzem Grip-Belag – auf Wunsch aus dem Feedback.',
  },
  {
    version: '1.22.2',
    date: '05.11.2026',
    text: 'Die Foto-Vorschau erscheint jetzt ohne kurzes Zucken: Sie hat von Anfang an ihre feste Größe, statt beim Laden zweimal zu springen.',
  },
  {
    version: '1.22.1',
    date: '05.11.2026',
    text: 'Nach „Foto aufnehmen" sollte der Bildschirm nicht mehr flackern: Die Vorschau im Dialog wird jetzt verkleinert angezeigt und braucht nur noch einen Bruchteil des Speichers.',
  },
  {
    version: '1.22.0',
    date: '05.11.2026',
    text: 'Neuer, versteckter Diagnose-Modus, mit dem wir das Bildschirm-Flackern nach dem Fotografieren auf manchen Handys aufspüren. Für dich ändert sich nichts.',
  },
  {
    version: '1.21.3',
    date: '05.11.2026',
    text: 'Beim allerersten Öffnen der App wird jetzt zuverlässig nur eine Anmeldung angelegt – vorher konnte das Erstellen oder Beitreten einer Challenge in seltenen Fällen bis zum Neuladen scheitern.',
  },
  {
    version: '1.21.2',
    date: '01.11.2026',
    text: 'Auf der Hallenkarte kannst du jetzt etwas weiter herauszoomen – die ganze Halle liegt dann mit Rand frei.',
  },
  {
    version: '1.21.1',
    date: '01.11.2026',
    text: 'Der Lageplan trägt wieder seinen handgeschriebenen Titel oben links.',
  },
  {
    version: '1.21.0',
    date: '01.11.2026',
    text:
      'Die Hallenkarte hat einen neuen, handgezeichneten Lageplan – mit Laufflächen, Überhängen und dem Umriss der Halle.\n' +
      'Der Abenteuerfels gehört jetzt zum Abenteuerland.\n' +
      'Die Boulder wurden auf den neuen Plan übertragen; einzelne Punkte können noch etwas neben ihrer Wand liegen und werden nachjustiert.',
  },
  {
    version: '1.20.1',
    date: '30.08.2026',
    text: 'Die Farbe eines Boulders steht wieder unter dem Grad – die neue Position daneben hat sich nicht bewährt.',
  },
  {
    version: '1.20.0',
    date: '30.08.2026',
    text:
      'Fehlversuche zählst du jetzt direkt am Knopf „Versuch“ hoch – der Stand steht im Knopf selbst, die extra Zeile darunter ist weg.\n' +
      'Zum Korrigieren erscheint links davon ein Minus, sobald der erste Versuch gezählt ist.\n' +
      'Kosten Fehlversuche in deiner Session keine Punkte, gibt es den Knopf gar nicht mehr – dann bleiben Flash und Top.\n' +
      'Die Farbe eines Boulders steht jetzt neben dem Grad statt darunter.\n' +
      'Der Leaderboard-Streifen zeigt nur noch, wer führt.',
  },
  {
    version: '1.19.0',
    date: '30.08.2026',
    text:
      'Die Rangliste zeigt jetzt eine durchgehende Liste von Platz 1 bis zum letzten – das Treppchen ist entfallen.\n' +
      'Die ersten drei Plätze tragen dafür eine kleine Medaille mit ihrer Platzziffer.\n' +
      'Deine eigene Platzierung bleibt beim Scrollen immer unten eingeblendet, auch wenn du vorne stehst.\n' +
      'Auf der Hallenkarte gibt es das Feld „Kennzeichnung“ nicht mehr.',
  },
  {
    version: '1.18.0',
    date: '30.08.2026',
    text:
      'Boulder, die du vom Lageplan in eine Challenge übernommen hast, markiert die Hallenkarte jetzt automatisch als „erledigt“, sobald du sie flashst oder toppst.\n' +
      'Das gilt auch rückwirkend: Beim nächsten Öffnen einer Challenge werden deine bisherigen Erfolge nachgetragen.\n' +
      'Entfernst du eine Marke danach von Hand auf der Karte, bleibt sie weg – sie wird nicht erneut gesetzt.',
  },
  {
    version: '1.17.0',
    date: '30.08.2026',
    text:
      'Die Mini-Karte neben einem Boulder zeigt den Punkt jetzt in der Farbe des Boulders – damit findest du ihn in der Halle schneller wieder.\n' +
      'Springst du aus einem Spieler-Vergleich zu einem Boulder, bringt dich der Zurück-Button wieder in genau diesen Vergleich statt in die Ranglisten-Liste.\n' +
      'Der Streifen oben in der Challenge heißt jetzt „Leaderboard“.',
  },
  {
    version: '1.16.0',
    date: '30.08.2026',
    text:
      'Oben in der Challenge steht jetzt nur noch dein eigener Stand: dein Platz, deine Punkte und wer gerade führt. Die Boulder-Liste beginnt dadurch deutlich weiter oben.\n' +
      'Ein Tipp darauf öffnet die komplette Rangliste – mit Treppchen für die ersten drei und deinem Platz fest am unteren Rand, damit er beim Scrollen nicht verschwindet.\n' +
      'Bei Punktgleichstand teilen sich beide jetzt denselben Platz (1, 2, 2, 4 …), so wie schon in der Rangliste eines einzelnen Boulders.',
  },
  {
    version: '1.15.0',
    date: '29.08.2026',
    text:
      'Der Filter auf der Hallenkarte ist jetzt von Anfang an sichtbar und deutlich kompakter – alle Möglichkeiten stehen auf einen Blick da, ohne Scrollen. Über den Pfeil oben rechts blendest du ihn weg.\n' +
      'Bei den Marken wählst du nur noch eines: Alle, Offen, Erledigt oder Projekte.\n' +
      'Der Bereichsfilter ist vorerst entfallen – die Karte zeigt ohnehin, wo etwas hängt.',
  },
  {
    version: '1.14.2',
    date: '29.08.2026',
    text: 'Die Hallenkarte lässt sich jetzt über ihren Rand hinausschieben – auch ein Boulder ganz außen am Plan lässt sich damit in die Bildmitte holen, statt am Rand hängenzubleiben.',
  },
  {
    version: '1.14.1',
    date: '29.08.2026',
    text:
      'Beim Hineinzoomen in die Karte werden die Punkte jetzt deutlich kleiner, und Boulder, die zu dicht beieinander liegen, rücken auseinander – so lässt sich jeder einzeln antippen, auch wenn sie fast an derselben Stelle hängen.\n' +
      'Und beim Setzen eines Boulders wird der Bereich zuverlässiger erkannt: bisher fiel ein Boulder direkt an der Wand oft aus dem Bereichsfilter heraus.',
  },
  {
    // 1.13.0 und 1.14.0 sind zusammen ausgeliefert worden (die Hallenkarte und ihre
    // Anbindung an die Challenges), darum hier bewusst EIN Eintrag statt zweier.
    version: '1.14.0',
    date: '29.08.2026',
    text:
      'Neu: die Hallenkarte. Über „Hallenkarte" auf der Startseite siehst du den Lageplan von Fingerfood mit allen Bouldern als farbige Punkte – die Zahl darauf ist der Grad.\n' +
      'Zoomen und Verschieben mit zwei Fingern. Tippst du einen Boulder an, kannst du ihn für dich als „Erledigt" oder „Projekt" markieren – das sieht nur dein Gerät.\n' +
      'Gefiltert wird nach Grad, Bereich, Farbe und deinen Marken, auch mehreres gleichzeitig.\n' +
      'Karte und Challenges hängen zusammen: Über „Auswählen" tippst du mehrere Boulder an und startest daraus eine neue Challenge oder legst sie in eine laufende. Beim Hinzufügen eines Boulders kannst du entsprechend wählen – selbst anlegen oder vom Lageplan holen, dann kommen Grad, Farbe und Foto mit.\n' +
      'Umgekehrt zeigt jeder übernommene Boulder in der Challenge eine kleine Karte; ein Tipp darauf springt zu seiner Stelle in der Halle. Das ganze Bild gibt es über „Auf der Karte zeigen" im Menü oben rechts.\n' +
      'Boulder auf der Karte setzen, ändern und abschrauben ist passwortgeschützt.\n' +
      'Außerdem lässt sich die App selbst nicht mehr versehentlich verzoomen – die Zwei-Finger-Geste gehört jetzt der Karte.',
  },
  {
    version: '1.12.0',
    date: '14.07.2026',
    text: 'Boulder umsortieren: Der Host kann in den Session-Einstellungen über „Boulder-Reihenfolge ändern" die Boulder per Ziehen am Griff neu anordnen. Erst „Speichern" übernimmt die neue Nummerierung für alle.',
  },
  {
    version: '1.11.0',
    date: '14.07.2026',
    text:
      'Sessions können beim Erstellen (und nachträglich in den Einstellungen) öffentlich gemacht werden – sie erscheinen dann auf der Startseite als laufende Session und jeder kann direkt beitreten.\n' +
      'Neuer Changelog: „Was ist neu?" auf der Startseite zeigt die Änderungen der letzten Versionen.',
  },
]
