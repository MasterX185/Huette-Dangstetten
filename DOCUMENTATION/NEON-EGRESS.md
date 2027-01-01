<div align="center">
  <img src="../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Neon-Netzwerkverbrauch: Diagnose und Optimierungen

## Warum der Verbrauch hoch sein kann

Die angezeigten 90 % sind der tatsächlich vom Neon-Projekt gemessene Netzwerktransfer, aber der Prozentsatz allein zeigt nicht, welche Anfrage ihn erzeugt hat. Der Worker fragt Neon regelmäßig für aktive Live-Ansichten ab. Vor den Änderungen konnten ein Chat-Poll erneut bis zu 50 Nachrichten, Blog-Polls die ganze begrenzte Blog-Collection und die Galerie beim Laden bis zu 5.000 Metadatensätze übertragen, obwohl die Galerie nur eine Seite anzeigt. Medieninhalte selbst werden über den bestehenden privaten Medienpfad geladen und sollten nicht in Neon-Dokumenten gespeichert sein; große Freitext- oder JSON-Felder in Dokumentdaten können trotzdem den Transfer erhöhen.

Ohne produktive Abfragestatistiken lässt sich nicht beweisen, welcher Anteil des aktuellen Monatsverbrauchs aus diesen Pfaden oder aus anderen Worker-Abfragen stammt. Deshalb wurde kein Prozentwert als bereits eingespart behauptet.

## Umgesetzte Begrenzungen

- `neon-firestore.mjs` sendet für die aktiven Chatnachrichten- und Bloglisten die bereits lokal gespeicherte `collectionRevision` mit. Wenn sich die Collection nicht geändert hat, bestätigt der Worker nur die Revision und überträgt die zwischengespeicherten Dokumente nicht erneut.
- `image-worker/src/portal-store.js` fragt die Galerie-Seite (`createdAt` absteigend, begrenztes Ergebnis) direkt mit `LIMIT` in SQL ab, statt die ganze Collection zum Worker zu laden und dort zu schneiden.
- `image-worker/migrations/0015_gallery_page_index.sql` ergänzt den partiellen Index, damit die begrenzte Galerieabfrage ihre Sortierung effizient ausführen kann.
- Poll-Intervall, Chat-Seitengröße, Blog-Inhalt, Galerie-Seitengröße und Client-Cache-Verhalten bleiben unverändert. Beim ersten Laden und nach tatsächlichen Änderungen wird der vollständige benötigte Datenbestand weiterhin abgerufen.

Diese Änderungen reduzieren erwartbar wiederholte Antwortbytes, nicht notwendigerweise die Anzahl der leichten Revisionsabfragen. Ein messbarer Rückgang des Monatsverbrauchs muss nach dem Deployment anhand von Neon-Metriken bestätigt werden.

## Messung im produktiven Projekt

Die Neon-CLI `neon inspect db calls` und `neon inspect db outliers` benötigt `pg_stat_statements`. Im Projekt `Huette-Dangstetten`, Branch `production`, wurde die Erweiterung nach ausdrücklicher Zustimmung angelegt. Es wurde kein Statistik-Reset ausgeführt.

Der erste Statistik-Schnappschuss nach Aktivierung war zu klein und nicht repräsentativ: Er enthielt hauptsächlich Neon-CLI-/Schemaabfragen und einen Worker-Cleanup-Aufruf, aber keine belastbare Stichprobe des normalen Portalverkehrs. Damit lässt sich die konkrete Ursache des Monatsverbrauchs noch nicht abschließend zuordnen. Nach mindestens einer Stunde repräsentativem Traffic die häufigsten bzw. zeilenreichsten Abfragen erneut prüfen. Ein Reset ist dafür nicht nötig und würde die vorhandene Statistikbasis löschen. Die Extension-Statistiken zeigen Aufrufe und Zeilen, aber keine exakten Antwortbytes; den tatsächlichen Netzwerktransfer weiterhin mit der Neon-Netzwerktransfer-Metrik über dasselbe Zeitfenster vergleichen.

Read-only SQL für eine vorhandene Installation:

```sql
SELECT calls,
       rows AS total_rows,
       round(rows::numeric / NULLIF(calls, 0), 2) AS avg_rows_per_call,
       round(total_exec_time::numeric, 2) AS total_exec_time_ms,
       query
FROM pg_stat_statements
WHERE calls > 0
ORDER BY rows DESC
LIMIT 20;
```

Für die drei geänderten Hot Paths sollten nach ausreichend produktivem Traffic zusätzlich `calls`, `rows` und den Neon-Netzwerktransfer mit dem gleichen Zeitfenster vor der Änderung verglichen werden. Eine kleine `rows`-Zahl garantiert keine kleine Übertragung, wenn die zurückgegebenen JSONB-/Textfelder groß sind.

## Galerie-Index ausrollen

Vor dem Worker-Deployment `image-worker/migrations/0015_gallery_page_index.sql` nach dem freigegebenen Datenbank-Migrationsprozess auf genau der Neon-Produktionsdatenbank ausführen, auf die `DATABASE_URL` des Workers zeigt. Die Migration ändert keine Inhalte; `CREATE INDEX CONCURRENTLY` legt einen partiellen Sortierindex an, ohne normale Schreibvorgänge für die gesamte Indexerstellung zu blockieren. PostgreSQL verbietet `CREATE INDEX CONCURRENTLY` innerhalb eines Transaktionsblocks; der Migrationsprozess muss diese Datei daher außerhalb einer umschließenden Transaktion ausführen. Danach den Worker deployen und Galerie-Laden sowie „Ältere Bilder“ prüfen.

## GIPHY-API-Schlüssel

Siehe [`image-worker/README.md`](../image-worker/README.md) für das Anlegen eines GIPHY-Developer-Keys und dessen Speicherung als Cloudflare-Worker-Secret `GIPHY_API_KEY`. Beta-Keys sind laut GIPHY auf 100 API-Aufrufe pro Stunde begrenzt; eine höhere Produktions-Quota erfordert eine Prüfung durch GIPHY und kann kostenpflichtige Bedingungen haben. Schlüssel nie im Browser oder Repository speichern.