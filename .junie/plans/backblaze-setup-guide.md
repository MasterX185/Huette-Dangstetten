---
sessionId: session-261225-113513-mk4p
---

# Anforderungen

### Ziel
Eine deutschsprachige, nachvollziehbare Schritt-für-Schritt-Anleitung führt durch das Einrichten von Backblaze B2 für den bestehenden Medien-Worker.

### Umfang
- Erklärt Bucket-Erstellung, eingeschränkten B2 Application Key, Ermittlung der passenden Region und S3-Endpoint, sichere Wrangler-Secrets, erforderliches Datenbankschema, Deployment und einen Upload-/Medienverwaltungs-Test.
- Behandelt `0008_media_lifecycle.sql` als Upload-Voraussetzung, da der Worker vor dem Speichern `media_deletion_jobs` abfragt.
- Trennt B2-Grundkonfiguration von optionaler Altmedien-Migration und kennzeichnet klar, dass ein Deployment mit `MEDIA_STORAGE_ENABLED = "true"` neue Uploads auf B2 umstellt.
- Keine Änderung produktiver Zugangsdaten, Neon-Schemas oder Deployment-Ziele. Für den aktuellen Fehler ist eine fokussierte Worker-Fehlermeldung zulässig; die produktive Migration wird nicht autonom ausgeführt.

# Technischer Entwurf

### Bestehende Umsetzung
`image-worker/src/media-storage.js` routet neue Uploads über `getStorageProvider()` nach B2 und liest Bucket, Endpoint, Region und Credentials aus `B2_BUCKET_NAME`, `B2_ENDPOINT_URL_S3`, `B2_REGION`, `B2_KEY_ID` und `B2_APPLICATION_KEY`. Der Bucket wird serverseitig über die S3-kompatible API angesprochen; der Browser benötigt keine B2-CORS-Regeln. Die Metadaten liegen in Neon, und die vorhandene technische Rollout-Dokumentation befindet sich in `image-worker/MEDIA-STORAGE.md`.

### Änderungen
- Neue Anleitung `DOCUMENTATION/BACKBLAZE-SETUP.md` mit Vorbedingungen, B2-Console-Schritten, minimal erforderlichen Berechtigungen (`readFiles`, `writeFiles`, `deleteFiles`, `listFiles` für die Admin-Inventarisierung und `listAllBucketNames` für bucket-beschränkte S3-App-Keys laut Backblaze), passender Endpoint-/Regionsauswahl und `wrangler secret put`-Befehlen.
- Die Anleitung benennt die für Medienmetadaten und Uploads nötigen Migrationen `0005_media_files.sql`, `0006_dual_storage_media.sql` und `0008_media_lifecycle.sql`, verweist für den vollständigen Worker-/Neon-Rollout und Altmedien auf `image-worker/MEDIA-STORAGE.md` und trennt die gepoolte Worker-`DATABASE_URL` von der direkten Migrationsverbindung.
- `README.md` und `image-worker/README.md` erhalten einen gut auffindbaren Verweis auf die neue Anleitung; ihre widersprüchlichen Aussagen zur Provider-Zuordnung werden an `media-storage.js` angeglichen.

### Sicherheits- und Betriebsgrenzen
Bucket bleibt privat; Schlüssel und Verbindungsdaten werden ausschließlich als Cloudflare-Worker-Secrets gesetzt und niemals in Frontend, TOML oder Git eingecheckt. Die Anleitung verlangt die Prüfung des Ziel-Workers und Schemas vor dem Deployment und erklärt, dass Unit-Tests keine produktive B2-Verbindung bestätigen.

# Validierung

### Prüfkriterien
- Schritte, Secret-Namen, Berechtigungen, Migrationen und Befehlsverzeichnisse stimmen mit `image-worker/src/media-storage.js`, `image-worker/wrangler.toml` und `image-worker/MEDIA-STORAGE.md` überein.
- Ein fehlendes `media_deletion_jobs` wird von Upload-Endpunkten als fehlende `0008_media_lifecycle.sql` gemeldet und regressionsgetestet.
- Dokumentationslinks funktionieren, und alle Übersichtsangaben beschreiben korrekt, dass neue Uploads nach B2 gehen.
- `npm test --prefix image-worker` und `git diff --check` laufen erfolgreich; es erfolgt kein produktives Deployment.

# Delivery Steps

### ✓ Step 1: Deutsche Backblaze-Einrichtungsanleitung erstellen
Eine deutschsprachige Anleitung beschreibt die vollständige B2-Grundkonfiguration, ohne produktive Ressourcen anzufassen.
- `DOCUMENTATION/BACKBLAZE-SETUP.md` mit Voraussetzungen und der Reihenfolge Bucket → eingeschränkter Application Key → Region/Endpoint → Cloudflare-Secrets erstellen.
- Die fünf tatsächlich ausgewerteten B2-Secrets und passende `wrangler secret put`-Aufrufe aufführen; die B2-App-Key-Rechte auf die benötigten Objektaktionen und den Admin-Bestandsabgleich begrenzen; Geheimwerte nicht in Befehle, Dateien oder Chats schreiben.
- Private Bucket-Konfiguration, fehlenden Bedarf an B2-CORS und erforderliche Metadatenmigrationen `0005`/`0006` erklären.
- Vor dem Deployment auf bestehenden Worker-/Neon-Rollout verweisen und Upload sowie Admin-Inventarisierung als getrennte Verifikation beschreiben.

### ✓ Step 2: Dokumentation verlinken, angleichen und prüfen
Die Projektübersichten führen zur neuen Anleitung und stimmen bei der Upload-Zuordnung mit dem aktuellen Worker überein.
- `README.md` und `image-worker/README.md` mit dem neuen Setup-Leitfaden und der weiterführenden technischen Dokumentation verknüpfen.
- Veraltete Angaben zur Aufteilung neuer Uploads zwischen Neon und B2 anhand von `image-worker/src/media-storage.js` korrigieren.
- Befehle, Migrationen, Secret-Namen und Warnungen gegen `image-worker/wrangler.toml` und `image-worker/MEDIA-STORAGE.md` prüfen.
- `npm test --prefix image-worker` und `git diff --check` ausführen; keine Cloud-Secrets setzen oder deployen.

### ✓ Step 3: Fehlende Medien-Lifecycle-Migration kenntlich machen
Der Uploadfehler `relation "media_deletion_jobs" does not exist` wird auf die fehlende Migration `0008_media_lifecycle.sql` zurückgeführt.
- Upload-Endpunkte weisen bei fehlender Tabelle auf die erforderliche Migration hin.
- B2-Setup und technische Medienablage nennen `0008` ausdrücklich als Upload-Voraussetzung und dokumentieren das Anwenden mit direkter Neon-Verbindung.
- Regressionstest für die aussagekräftige Upload-Antwort; keine Produktionsmigration ausführen.