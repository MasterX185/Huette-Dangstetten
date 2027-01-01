<div align="center">
  <img src="../../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Designs, Layouts und Darstellung

Diese Seite beschreibt, wie Mitglieder das Portal gestalten können und wie die Designbibliothek technisch aufgebaut ist.

## Design auswählen

1. Melde dich im Portal an und öffne das Seitenmenü.
2. Suche den Abschnitt **Erscheinungsbild** und wähle unter **Design** einen Oberflächenstil aus.
3. Die Statusmeldung bestätigt, ob die Auswahl gespeichert wurde. Das persönliche Design wird am Nutzerprofil gespeichert und steht nach der Anmeldung auch auf anderen Geräten zur Verfügung.
4. Mit **Darstellung** wechselst du getrennt zwischen hellem und dunklem Modus. Diese Modusauswahl wird im Browser gespeichert; sie ist unabhängig vom gewählten Design.

Ein Design lässt sich jederzeit wechseln. Dabei bleiben Konto, Nachrichten, Termine, Einstellungen und Inhalte unverändert. Kann ein gespeicherter Designname in einer späteren Version nicht mehr gefunden werden, verwendet das Portal das Standarddesign **Wald & Hütte**.

## Umfang der Bibliothek

Die Auswahl ist auf 38 gepflegte Designs reduziert: 18 fest gestaltete Grund- und Plattformdesigns, zehn Farbwelten und zehn Layoutvarianten. Aus der größeren Preset-Bibliothek werden nur diese Farb- und Layoutvarianten angeboten, damit die Auswahl übersichtlich bleibt.

Die Grund- und Plattformdesigns reichen von **Wald & Hütte**, **Nordisch** und **Botanisch** bis zu **Material 3**, **One UI** und **iOS**. Alle angebotenen Designs unterstützen den hellen und dunklen Modus. Die App-Logo-Auswahl darunter ändert nur das Hüttenzeichen, nicht den Oberflächenstil.

Die zehn ausgewählten Layoutdesigns verändern neben der Farbpalette die Inhaltsbreite, Seiten- und Abschnittsabstände, Karteninnenabstände und -radien, Mindestbreiten von Kacheln und die Kopfzeilenhöhe. Jedes Design nutzt ein abgestimmtes Profil seiner Familie.

### Ausgewählte Layoutdesigns

| Gruppe | Layoutcharakter | Designs |
| --- | --- | --- |
| **Atlas & Kartografie** | Kartenähnliche Übersichten mit ruhiger, strukturierter Kachelaufteilung. | Küstenatlas |
| **Papier & Druck** | Schmalere Leseflächen und zurückhaltende, redaktionelle Abstände. | Leinenpapier |
| **Obstgarten** | Ausgewogenes Kachelraster mit warmen Naturfarben. | Apfelhain |
| **Mineralien & Gestein** | Kompakte Flächen mit klaren Konturen. | Labradorit |
| **Hafen & Meer** | Großzügiges Raster mit luftigen Kacheln. | Leuchtturmhafen |
| **Keramik & Glasur** | Dezente Rahmen und ausgeprägte Kartenflächen. | Emailleblau |
| **Wiesen & Wildblumen** | Weiche, leicht getönte Oberflächen und mittlere Abstände. | Kornblumenfeld |
| **Nachtatelier** | Kompakte Karten und eine klare, ruhige Kopfzeile. | Mondarchiv |
| **Zitrus & Gewürze** | Großzügige Karten und gut lesbare Abschnittsabstände. | Bergamotte |
| **Fest & Konfetti** | Freundliche Farbakzente in einer ausgewogenen Kachelaufteilung. | Lichtergirlande |

Die Werte der ausgewählten Profile stehen in `design-presets.mjs`. Weitere intern vorhandene Presets sind nicht Teil der Mitglieder-Auswahl.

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
- `EXTRA_DESIGNS` enthält die Preset-Bibliothek; `CURATED_EXTRA_DESIGNS` enthält die 20 in der App angebotenen Farb- und Layoutvarianten.
- `getDesignLayout()` liefert für ein Layoutdesign dessen eindeutige ID, Familie und Maße. `app.js` setzt damit `data-layout` und `data-layout-family` am Dokumentstamm.
- Die Layout-CSS-Regeln am Ende von `style.css` übertragen die CSS-Variablen auf Inhaltscontainer, Karten, Kopfzeile und Startseitenraster. Die Media Queries sorgen für die Mobilansicht.
- `test/design-presets.test.mjs` prüft die Presets, kuratierte Auswahl, eindeutige IDs/Namen, vollständige Hell-/Dunkelpaletten und Layoutprofile.
- Neue Designs müssen einen eindeutigen Namen und eine stabile ID erhalten. Bestehende IDs sollten nicht umbenannt werden, weil Nutzerprofile sie speichern.

Änderungen an `design-presets.mjs`, `app.js` oder `style.css` müssen zusammen mit der Web-App veröffentlicht werden. Dafür ist kein Worker-Deployment nötig.