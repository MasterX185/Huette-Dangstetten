# Designs, Layouts und Darstellung

Diese Seite beschreibt, wie Mitglieder das Portal gestalten können und wie die Designbibliothek technisch aufgebaut ist.

## Design auswählen

1. Melde dich im Portal an und öffne das Seitenmenü.
2. Suche den Abschnitt **Erscheinungsbild** und wähle unter **Design** einen Oberflächenstil aus.
3. Die Statusmeldung bestätigt, ob die Auswahl gespeichert wurde. Das persönliche Design wird am Nutzerprofil gespeichert und steht nach der Anmeldung auch auf anderen Geräten zur Verfügung.
4. Mit **Darstellung** wechselst du getrennt zwischen hellem und dunklem Modus. Diese Modusauswahl wird im Browser gespeichert; sie ist unabhängig vom gewählten Design.

Ein Design lässt sich jederzeit wechseln. Dabei bleiben Konto, Nachrichten, Termine, Einstellungen und Inhalte unverändert. Kann ein gespeicherter Designname in einer späteren Version nicht mehr gefunden werden, verwendet das Portal das Standarddesign **Wald & Hütte**.

## Umfang der Bibliothek

Die Auswahl enthält 32 fest gestaltete Designs sowie 200 zusätzliche, aus Presets aufgebaute Designs. Die zusätzlichen Designs sind in zwanzig Gruppen mit je zehn Varianten eingeordnet. Die ersten zehn Gruppen bilden eine eigenständige Farb- und Formensammlung; die weiteren zehn enthalten jeweils ein eigenes Layoutprofil. Insgesamt stehen damit 232 auswählbare Designs bereit.

Zu den festen Designs gehören **Nothing OS** (monochrom mit roten Akzenten), **One UI** (luftige, weich gerundete Flächen) und **iOS** (systemnahe Typografie, blaue Akzente und klare Karten). Alle drei unterstützen den hellen und dunklen Modus. Die App-Logo-Auswahl darunter ändert nur das Hüttenzeichen, nicht den Oberflächenstil.

Bei den 100 Layoutdesigns ändern sich nicht nur Farbton und Rundungen: Jedes Preset hat eine eigene Kombination aus Inhaltsbreite, Seitenabstand, Abschnittsabstand, Karteninnenabstand, Kartenradius, Randstärke, Mindestbreite der Kacheln und Höhe der Kopfzeile. Zusätzlich haben die zehn Familien unterschiedliche Gestaltungsregeln für Startseitenkacheln, Karten, Überschriften oder Raster.

### Die 100 Layoutdesigns

| Gruppe | Layoutcharakter | Designs |
| --- | --- | --- |
| **Atlas & Kartografie** | Kartenähnliche Übersichten mit farbiger Kante an den Startseitenkacheln. | Küstenatlas, Höhenlinien, Kompassrose, Passstraße, Wanderkarte, Basaltpfad, Gipfelroute, Wegweiser, Sternenkompass, Landkartenblau |
| **Papier & Druck** | Editoriale, schmalere Leseflächen mit Serifenschriften für Überschriften. | Kupferdruck, Leinenpapier, Buchdruck, Magazinlicht, Sepiafilm, Tintenfass, Briefmarke, Notizrand, Druckerschwärze, Goldschnitt |
| **Obstgarten** | Flexible Kachelraster mit farbigen Abschlusslinien. | Apfelhain, Birnenblüte, Kirschkern, Quittenzweig, Pflaumenmus, Holunderbeere, Traubenlaub, Mirabellengold, Mostkeller, Birkenapfel |
| **Mineralien & Gestein** | Klare, flache Karten mit feinen Innenkonturen. | Amethystkluft, Labradorit, Fluoritband, Achatmuster, Mondstein, Lapislazuli, Jaspisglanz, Obsidianrand, Quarzader, Malachitkern |
| **Hafen & Meer** | Zweispaltige Startseitenübersicht; einzelne Kacheln können über die ganze Zeile laufen. | Leuchtturmhafen, Segeltuch, Gezeitenbuch, Ankerplatz, Perlmuschel, Küstenwind, Treibholz, Morgenfähre, Tiefseeperle, Strandglas |
| **Keramik & Glasur** | Doppelte Kartenränder und ausgeprägte Rahmen. | Tonwerkstatt, Emailleblau, Porzellanrose, Glasurbrand, Steinzeug, Kobaltpinsel, Keramikofen, Töpfergold, Rakuabend, Mosaikglas |
| **Wiesen & Wildblumen** | Weiche, leicht getönte Startseitenkarten. | Kornblumenfeld, Margeritenweg, Kleezeichen, Mohnwiese, Wiesensalbei, Löwenzahnuhr, Gänseblümchen, Kornähre, Heckenrose, Sommerwiese |
| **Nachtatelier** | Markante Kopfzeile mit stärkerer Trennlinie und farbigem Schatten. | Samtmitternacht, Mondarchiv, Nachtzug, Blaue Stunde, Sternenfenster, Dunkelkammer, Tintenmond, Spätlicht, Polarhimmel, Nachtbibliothek |
| **Zitrus & Gewürze** | Zweispaltige Kachelkomposition, die auf kleinen Bildschirmen einspaltig wird. | Bergamotte, Zitronenblatt, Kardamomkapsel, Limettenschale, Mandarinenhain, Safranfaden, Yuzuschale, Ingwerwurzel, Zimtstern, Grapefruitlicht |
| **Fest & Konfetti** | Startseitenkacheln mit kräftiger, farbiger Seitenlinie. | Konfettiregen, Lichtergirlande, Bühnenvorhang, Tanzparkett, Papierlaterne, Feierabendgold, Funkelband, Festzeltlicht, Lampionnacht, Feuerwerksfinale |

Jede Variante innerhalb einer Gruppe erhält außerdem eigene Maße. Zum Beispiel haben zwei Designs derselben Familie möglicherweise verschiedene Kartenabstände, Rasterbreiten und Rundungen. Die Werte werden aus dem jeweiligen Preset erzeugt und in `design-presets.mjs` festgelegt.

## Responsive Darstellung und Lesbarkeit

- Auf schmalen Bildschirmen wird die Inhaltsfläche auf die verfügbare Breite begrenzt; zweispaltige Startseitenraster werden einspaltig dargestellt.
- Designfarben gelten für helle und dunkle Darstellung. Die Menü- und Formularelemente verwenden dieselben Theme-Farbvariablen.
- Die Auswahl verändert nur Präsentation und Abstände, nicht Funktionen oder Berechtigungen. Ein Mitglied sieht weiterhin nur Daten, auf die es Zugriff hat.
- Bei sehr großen Textskalierungen oder ungewöhnlichen Browserfarben kann die Darstellung von der Vorschau abweichen. Wenn Text schwer lesbar wird, wähle eine ruhigere Farbvariante oder wechsle zwischen hellem und dunklem Modus.
- Die Systemoption **Bewegung reduzieren** wird berücksichtigt; die Layoutvarianten benötigen keine Animation.

## Fehlerbehebung

### Die Auswahl springt zurück

Prüfe, ob du angemeldet bist und ob neben dem Feld **Design gespeichert** erscheint. Bei einem fehlgeschlagenen Speichervorgang zeigt die App einen Status an und kehrt zur zuletzt gespeicherten Auswahl zurück. Prüfe danach deine Verbindung und wähle das Design erneut.

### Ein gespeichertes Design fehlt nach einem Update

Unbekannte oder veraltete Design-IDs werden aus Sicherheits- und Kompatibilitätsgründen auf **Wald & Hütte** zurückgesetzt. Wähle anschließend ein verfügbares Design erneut aus.

### Das helle oder dunkle Farbschema ist anders als erwartet

Design und Farbschema sind zwei getrennte Einstellungen. Wähle im Seitenmenü erst das gewünschte Design und schalte danach **Darstellung** auf **Hell** oder **Dunkel**. Die Modusauswahl ist an den Browser gebunden.

## Hinweise für Entwickler

- Die Zusatzdesigns, ihre Farbfamilien, Layoutwerte und `getDesignPalette()` stehen in `design-presets.mjs`.
- `EXTRA_DESIGNS` enthält sämtliche Zusatzdesigns; `EXTRA_LAYOUT_DESIGNS` enthält die 100 Varianten mit Layoutprofil.
- `getDesignLayout()` liefert für ein Layoutdesign dessen eindeutige ID, Familie und Maße. `app.js` setzt damit `data-layout` und `data-layout-family` am Dokumentstamm.
- Die Layout-CSS-Regeln am Ende von `style.css` übertragen die CSS-Variablen auf Inhaltscontainer, Karten, Kopfzeile und Startseitenraster. Die Media Queries sorgen für die Mobilansicht.
- `test/design-presets.test.mjs` prüft die Anzahl, eindeutige IDs/Namen/Farbtöne, vollständige Hell-/Dunkelpaletten und eindeutige Layoutsignaturen.
- Neue Designs müssen einen eindeutigen Namen und eine stabile ID erhalten. Bestehende IDs sollten nicht umbenannt werden, weil Nutzerprofile sie speichern.

Änderungen an `design-presets.mjs`, `app.js` oder `style.css` müssen zusammen mit der Web-App veröffentlicht werden. Dafür ist kein Worker-Deployment nötig.