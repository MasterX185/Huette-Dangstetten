# Hybride Medienablage

## Bestand und Rollout-Schutz

- `neon.ts` deklariert bereits den privaten Neon Object Storage Bucket `uploads`; die S3-kompatible API wird ausschließlich im Worker verwendet.
- `image-worker/wrangler.toml` enthält derzeit kein konfiguriertes R2-Binding. Der tatsächliche R2-Bucketname und die Neon-Branch-Region sind nicht im Repository bekannt und müssen vor Aktivierung verifiziert werden.
- `MEDIA_STORAGE_ENABLED` ist absichtlich `false`. Solange es aus bleibt, verwenden neue Uploads weiter die bisherige GitHub-Ablage. Alte Worker-URLs werden nach Aktivierung anhand der Metadaten aus Neon/R2 bedient und bei fehlender Metadatenzeile weiterhin über GitHub geladen.
- Firebase-ID-Tokens werden weiterhin serverseitig mit Firebase-JWKS validiert. Private Dateien werden nicht direkt aus den Buckets öffentlich ausgeliefert.

## Speicherzuordnung

| Kategorie / Inhalt | Provider |
| --- | --- |
| Profil-, Blog-, Gutschein-, Auszeichnungs- und statische Bilder | Neon Object Storage |
| Chat-Anhänge, Album-/Hüttenfestfotos und Eventdateien | Cloudflare R2 |
| Videos (unabhängig von der Upload-Kategorie) | Cloudflare R2 |

Der Worker schreibt unveränderliche Objektpfade mit zufälliger Versions-ID und SHA-256. Der Browser kennt weder Provider noch Bucket-Schlüssel. Metadaten und stabile Legacy-URLs verbleiben in `media_files` beziehungsweise den bestehenden Portal-Dokumenten; Dateiinhalte werden nicht als Base64 in PostgreSQL gespeichert. Private Antworten verwenden `Cache-Control: private, max-age=300`; der bestehende Frontend-Loader lädt Bilder und Medien verzögert.

## Erforderliche Konfiguration

1. **Neon:** Prüfe Projekt, aktiven Branch und Region, bevor du Zugangsdaten erstellst. Neon Object Storage ist laut aktueller Dokumentation in `aws-us-east-2`, `aws-us-east-1`, `aws-eu-central-1` und `aws-ap-southeast-1` verfügbar. Der Bucket `uploads` ist im vorhandenen `neon.ts` als `private` deklariert; vergleiche zuerst den Live-Zustand (`neon config status`) und wende keine Infrastrukturänderungen ungeprüft an.
2. Erzeuge für den richtigen Neon-Branch eine Storage-Credential mit `storage:read` und `storage:write`. Setze die branchgebundenen Werte ausschließlich als Worker-Secrets:

   ```bash
   cd image-worker
   npx wrangler secret put AWS_ACCESS_KEY_ID
   npx wrangler secret put AWS_SECRET_ACCESS_KEY
   npx wrangler secret put AWS_ENDPOINT_URL_S3
   npx wrangler secret put AWS_REGION
   ```

   `AWS_ACCESS_KEY_ID` ist Neons `token_id`; `AWS_SECRET_ACCESS_KEY` ist `s3_secret_access_key`. `AWS_ENDPOINT_URL_S3` und `AWS_REGION` müssen von genau diesem Branch stammen. Der AWS-Client erzwingt `forcePathStyle: true`.
3. **Cloudflare R2:** Verwende den bestehenden Bucket, falls vorhanden; andernfalls lege einen passenden privaten Bucket an und dokumentiere den Namen. Trage in `wrangler.toml` das echte Binding ein (kein Platzhalter deployen):

   ```toml
   [[r2_buckets]]
   binding = "MEDIA_R2"
   bucket_name = "<EXISTING_R2_BUCKET_NAME>"
   ```

   Der Worker nutzt das native Binding (`put`, `get`, `head`, `delete`) statt R2-S3-Schlüsseln. Es werden keine R2-Zugangsdaten im Browser benötigt.
4. `DATABASE_URL` ist das bestehende Worker-Secret und wird für Portal-Daten sowie `media_files` wiederverwendet. `NEON_STORAGE_BUCKET` ist bereits auf `uploads` gesetzt. `MEDIA_STORAGE_ENABLED` bleibt bis zur fertigen Schema-/Provider-Konfiguration `false`; danach kann es für den Beginn der Migration auf `true` gesetzt werden. Das schaltet den GitHub-Lesefallback nicht ab.
5. Zugangsdaten, Endpunkte und Bucketnamen nicht in Frontend-Dateien oder committete Secrets eintragen. Neon-Storage-Credentials sind branchgebunden und müssen für den Produktivbranch getrennt verifiziert werden.

## Datenbankschema

Die additive Migration liegt unter `migrations/0005_media_files.sql`. Sie speichert Provider, Objektschlüssel, Originalnamen, MIME-Typ, Größe, SHA-256, optionalen Eigentümer, Kategorie, bisherige Worker-URL und einen `deleted_at`-Tombstone. Die bestehende Datenbank hat kein relationales User-Fremdschlüsselmodell für diese Metadaten; die Migration erzeugt deshalb keine künstlichen Fremdschlüssel oder Duplikate bestehender Portal-Dokumente.

Vor dem Anwenden sicherstellen, dass `DATABASE_URL` auf den gewünschten Neon-Branch zeigt und eine rückfallfähige Datenbanksicherung vorhanden ist. Die Migration erstellt nur Tabelle und Indizes, löscht oder ändert keine bestehenden Daten:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f image-worker/migrations/0005_media_files.sql
```

## Endpunkte und Migration

- `POST /upload` und `POST /media-upload`: bestehende Authentifizierung und URL-Formate; bei aktivierter Ablage werden Bild- bzw. Dateiinhalt und Metadaten im zugeordneten Provider gespeichert.
- `GET /photo/{category}/{filename}` und signiertes `GET /media/{category}/{uuid}`: lesen zuerst den Objektverweis aus Neon; bei noch nicht migrierten Dateien bleibt der GitHub-Fallback aktiv.
- `POST /media-url`: gibt nur nach Firebase-Authentifizierung einen kurzlebigen signierten Worker-Link zurück; Albumdateien erfordern einen freigegebenen Albumeintrag, Chatbilder/-dateien zusätzlich den Pfad zur Nachricht/Umfrage, die den URL-Verweis enthält, und eine erfolgreiche Chat-Mitgliedschaftsprüfung.
- `POST /media-migrate`: nur Admins. Nutzt den Worker-Token für das private GitHub-Foto-Repository; die Inventur erfasst unterstützte `photos/...`-Bilder und paginierte Assets des privaten Release-Tags `huettenportal-private-media`.

Nach erfolgreicher Provider- und Schemaeinrichtung `MEDIA_STORAGE_ENABLED = "true"` deployen: neue Uploads gehen damit zu Neon/R2, nicht migrierte Dateien bleiben über GitHub erreichbar. Zuerst nur inventarisieren; Antworten können mit `offset` seitenweise abgefragt werden:

```bash
curl -sS -X POST "$WORKER_URL/media-migrate" \
  -H "Authorization: Bearer $FIREBASE_ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"action":"inventory","offset":0}'
```

Danach jeden Batch zunächst trocken prüfen und erst nach Kontrolle explizit migrieren:

```bash
curl -sS -X POST "$WORKER_URL/media-migrate" \
  -H "Authorization: Bearer $FIREBASE_ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"action":"migrate","dryRun":true,"offset":0,"limit":5}'

curl -sS -X POST "$WORKER_URL/media-migrate" \
  -H "Authorization: Bearer $FIREBASE_ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"action":"migrate","dryRun":false,"offset":0,"limit":5}'
```

`limit` ist auf fünf Dateien pro Aufruf begrenzt; Dateien über 50 MiB werden mit Fehler ausgewiesen. Für jede migrierte Datei prüft der Worker zuerst die GitHub-Quellgröße, lädt ins Ziel, vergleicht den Zielstream bytegenau mit der Quelle (und damit ihrer SHA-256-Prüfsumme), bevor er die Metadatenreferenz in Neon aktualisiert. Bei Fehlern bleibt die GitHub-Quelle bestehen. Der Migrationsendpunkt löscht keine GitHub-Dateien und ändert keine bestehenden URLs; dadurch müssen die bisherigen App-/Neon-Dokumentverweise beim normalen GitHub-zu-Object-Storage-Umzug nicht umgeschrieben werden. App-seitige Löschungen setzen einen `deleted_at`-Tombstone, damit der GitHub-Fallback gelöschte Dateien nicht erneut sichtbar macht.

Die lokale statische Gutschein-Datei muss separat über den authentifizierten Admin-Upload eingespielt werden; anschließend die zurückgegebene URL in `app.js` und `index.html` eintragen:

```bash
curl -sS -X POST "$WORKER_URL/upload" \
  -H "Authorization: Bearer $FIREBASE_ID_TOKEN" \
  -F "purpose=voucher" \
  -F "image=@registration-voucher.jpeg;type=image/jpeg"
```

`unsupportedCount` weist nicht automatisch zuordenbare GitHub-Dateien/Release-Assets aus. Statische Dateien, externe Bildanbieter und Medien, die nicht im privaten Foto-Tree oder im benannten Release liegen, sind nicht automatisch inventarisiert und müssen separat anhand ihrer bestehenden Referenzen erfasst werden. Insbesondere `registration-voucher.jpeg` wird aktuell direkt aus der statischen App ausgeliefert und ist nicht Teil dieses GitHub-Imports; es muss über den obigen Gutschein-Upload migriert und in `app.js`/`index.html` auf die zurückgegebene Worker-URL umgestellt werden. Vor dem Abschalten von GitHub alle Inventarseiten, Fehlermeldungen, Portalansichten (Chat, Fotoalbum, Blog, Gutscheine) und Referenzen prüfen. `MEDIA_STORAGE_ENABLED` kann mit fertig konfigurierten Providern bereits während der Migration aktiv sein, weil fehlende Metadaten auf GitHub zurückfallen. `GITHUB_PHOTOS_TOKEN` und das alte Repository bis zur vollständigen Verifikation behalten; erst danach darf die alte Ablage außer Betrieb genommen werden.

## Verifikation und bekannte Grenzen

```bash
npm test --prefix image-worker
```

Die Tests simulieren Provider, Firebase-JWKS und GitHub; sie beweisen keine produktive Verbindung, keine Bucket-Konfiguration und keine tatsächliche Datenmigration. Neon Object Storage ist regionsgebunden und hat kein automatisch globales CDN. Aktuelle Referenzen: [Neon S3 compatibility](https://neon.com/docs/storage/s3-compatibility), [Neon storage overview](https://neon.com/docs/storage/overview) und [Cloudflare R2 Worker API](https://developers.cloudflare.com/r2/runtime-apis/).