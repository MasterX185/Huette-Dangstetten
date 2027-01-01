<div align="center">
  <img src="../../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Kasse, Finanzen und Lager

Diese Anleitung richtet sich an Administratoren, die Produkte pflegen, Buchungen erfassen oder Bestände kontrollieren.

## Hüttenfest und Person wählen

Jede Buchung gehört zu einer bestehenden Einladung (Hüttenfest) und einer Person oder einem Kassen-Gastkonto. Wähle Fest und Person, dann die Getränke oder Flatrate. Ein Kassen-Gastkonto ist kein Portal-Login und kann nicht Chat oder Aufgaben verwenden.

## Getränke, Flatrates und Buchungen

Getränke und Flatrates pflegst du zentral unter **Produkte & Preise**. Preise werden in Cent gespeichert. Herstellungs- bzw. Produktionskosten pro Getränk sind optional und können mit drei Nachkommastellen in Euro erfasst werden, z. B. `0,125 €`.

Jede Buchung speichert die zu diesem Zeitpunkt gültigen Namen, Preise und hinterlegten Kosten als Snapshot. Eine spätere Preisänderung ändert ältere Buchungen nicht. Bei älteren Produkten mit Kosten aus dem Cent-Modell werden die bisherigen Werte weiterhin korrekt ausgewertet.

Bestandteile wie Korn oder Wasser legst du unter **Lagerverwaltung → Bestandteile** mit Flaschenpreis, Füllmenge in Millilitern und Flaschenbestand an. Beim Getränk kannst du anschließend optional Bestandteile und die verwendete Milliliter-Menge hinzufügen. Daraus werden die Herstellungskosten pro Getränk automatisch berechnet und manuelle Kosten überschrieben. Änderungen an Flaschenpreis oder Füllmenge aktualisieren die Kosten der zugeordneten Getränke; frühere Buchungen behalten ihren Kostensnapshot.

Für jeden Bestandteil lässt sich die Abbuchung einzeln auf **automatisch** oder **manuell** stellen. Automatische Bestandteile werden bei jeder Getränkeausgabe entsprechend der Rezeptmenge abgebucht und bei einer Stornierung wieder gutgeschrieben. Manuelle Bestände bleiben unverändert und werden über die Bearbeiten-Funktion im Lager gepflegt. Automatische Bestände können unter null fallen; das weist auf eine Abweichung hin, blockiert aber keine Kassenbuchung.

Beim Getränk gibt es folgende Buchungsarten:

- **Einzelkauf:** Getränkepreis wird berechnet.
- **Flatrate:** kostenfrei, wenn dieselbe Person für dasselbe Fest eine passende Flatrate gekauft hat.
- **Geschenk:** kostenfrei und getrennt von bezahltem Konsum ausgewiesen.

Flatrate-Getränke werden in den Getränkestatistiken weiter gezählt. Frühere Einzelkäufe werden nicht rückwirkend in Flatrate-Buchungen umgewandelt.

## Rabatte und Gutscheine

Ein Checkout-Rabatt kann prozentual oder als Eurobetrag auf alle kostenpflichtigen Positionen oder ausgewählte Artikel angewendet werden. Vor der Bestätigung kontrolliere den tatsächlich zu zahlenden Gesamtbetrag.

Einmalgutscheine aus Auszeichnungen sind an die definierte Belohnung gebunden. Der Gutschein wird beim Checkout zusammen mit der passenden Buchung eingelöst und kann nicht erneut verwendet werden. Der Registrierungsgutschein **10 kaufen + 1 gratis** gilt nur für die dort beschriebenen alkoholfreien Einzelkäufe beim selben Hüttenfest; Geschenke und Flatrates zählen nicht.

## Finanzübersicht und Diagramm

Die Finanzübersicht zeigt:

- Einnahmen nach Rabatten und Rabattbeträge;
- Anzahl ausgegebener Getränke und verkaufter Flatrates;
- Überschuss nach den bekannten Getränkekosten;
- Einkaufsliste und geschätzten Wert gezählter Lagerbestände;
- ein Balkendiagramm für Einnahmen und bekannte Getränkekosten je Hüttenfest.

Du kannst die Kennzahlen für den Gesamtzeitraum oder ein ausgewähltes Hüttenfest betrachten. Das Diagramm vergleicht alle Hüttenfeste. Ein fehlender Kosten-Snapshot wird bei den Buchungen als fehlende Kosten ausgewiesen; bekannte Kosten sind keine vollständige Ausgabenerfassung.

Der angezeigte Überschuss ist keine steuerliche Gewinnberechnung: Er berücksichtigt nur Einnahmen nach Rabatten und bekannte Getränkekosten, nicht Steuern, Personal-, Energie- oder sonstige Kosten. Einkaufslistenwerte werden getrennt angezeigt und nicht erneut abgezogen.

## Lagerverwaltung und Reichweite

Erfasse unter **Lagerverwaltung** den gezählten Bestand und die Einheit. Danach werden nicht stornierte Getränkebuchungen seit der Inventur vom Bestand abgezogen. Die Reichweite ist eine Schätzung auf Basis des durchschnittlichen Verbrauchs im verfügbaren Zeitraum bis zu 90 Tagen. Ohne ausreichende Inventur- und Verbrauchsdaten wird keine Reichweite behauptet.

## Kasse im Vollbild und Kompetenzmodus

**Vollbild** vergrößert die Kassenansicht, sofern der Browser es unterstützt. Der **Kompetenzmodus** blendet Verwaltungsbereiche aus und führt durch Personenauswahl und Warenkorb. Im Namensschritt kann ein Gastkonto erstellt werden.

In Browsern, die den nativen Vollbildmodus nicht unterstützen oder blockieren, öffnet der Kompetenzmodus eine bildschirmfüllende Ansicht im Browserfenster. Mit **Kompetenzmodus beenden** oder Escape kehrst du zurück. Bei gemeinsam genutzten Kassen prüfe vor dem Bestätigen stets Person, Hüttenfest und Warenkorb.

## Buchungen stornieren und Fest beenden

Admins können fehlerhafte Buchungen stornieren. Stornierte Einträge werden aus Summen und Ranglisten herausgerechnet, bleiben aber für das Audit nachvollziehbar.

Über **Hüttenfest beenden & Bericht senden** sperrst du weitere Buchungen. Mitglieder mit RSVP-Zusage erhalten ihre Artikel- und Ausgabenstatistik über ihre aktivierten Benachrichtigungskanäle. Nicht angenommene Berichte können erneut ausgelöst werden; bereits versendete Empfänger werden übersprungen.
