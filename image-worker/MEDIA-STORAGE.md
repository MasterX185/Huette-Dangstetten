# Medienablage: Backblaze B2 für neue Uploads

## Bestand und Rollout-Schutz

- `neon.ts` deklariert den privaten Neon Object Storage Bucket `uploads`; Neon und Backblaze B2 werden über ihre getrennten S3-kompatiblen APIs angesprochen.
- Backblaze B2 verwendet kein Worker-Binding; alle Speicherzugriffe laufen serverseitig über den AWS-S3-Client. Cloudflare R2 wird nicht verwendet.
- Die aktuelle `image-worker/wrangler.toml` setzt `MEDIA_STORAGE_ENABLED = "true"`. Das beschreibt nur die Konfiguration in diesem Checkout und bestätigt weder den Zustand der produktiven Worker-Version noch, dass alle Secrets und Migrationen dort vorhanden sind. Neue Uploads werden ausschließlich in Backblaze B2 gespeichert; bei deaktivierter oder fehlender Medienablage lehnt der Worker Uploads ab und schreibt nicht nach GitHub.
- Bereits vorhandene Neon- und historische GitHub-Medien werden über ihre registrierten Metadaten beziehungsweise den Legacy-Lesepfad weiter unterstützt. Diese Kompatibilität erzeugt keine neuen GitHub-Uploads.
- Firebase-ID-Tokens werden weiterhin serverseitig mit Firebase-JWKS validiert. Private Dateien werden nicht direkt aus den Buckets öffentlich ausgeliefert.

## Speicherzuordnung

| Kategorie / Inhalt | Speicher |
| --- | --- |
| Alle neuen Uploads (Profil, Blog, Chat, Galerie, Events, Gutscheine, Auszeichnungen und statische Medien) | Backblaze B2 |
| Bereits registrierte Altmedien | Tatsächlicher Provider laut `media_files` (Neon oder B2) |
| Historische, noch nicht migrierte Dateien | Vorhandener GitHub-Lesepfad, sofern ein vertrauenswürdiger Legacy-Eintrag existiert |

Der Worker schreibt neue Dateien in unveränderliche B2-Objektpfade mit Versions-ID und SHA-256. Der Browser kennt weder Provider noch Bucket-Schlüssel. Metadaten und stabile Legacy-URLs verbleiben in `media_files` beziehungsweise den bestehenden Portal-Dokumenten; Dateiinhalte werden nicht als Base64 in PostgreSQL gespeichert. Private Antworten verwenden `Cache-Control: private, max-age=300`; der bestehende Frontend-Loader lädt Bilder und Medien verzögert.

Chatnachrichten und ihre Medienverweise liegen im Neon-Portal-Store. Für Chatmedien prüft der Worker vor dem Freigeben eines Links den Medienverweis im jeweiligen Neon-Nachrichts-/Umfragedokument und die Raum-Berechtigung. Der Browser lädt anschließend eine kurzlebige signierte Worker-URL; erst der Worker spricht mit Neon Object Storage oder B2. Deshalb sind keine Browser-CORS-Regeln am privaten B2-Bucket erforderlich. Die Website-Origin muss stattdessen in `ALLOWED_ORIGIN` des Workers erlaubt sein.

## Erforderliche Konfiguration

1. **Neon:** Prüfe Projekt, aktiven Branch und Region, bevor du Zugangsdaten erstellst. Neon Object Storage ist laut aktueller Dokumentation in `aws-us-east-2`, `aws-us-east-1`, `aws-eu-central-1` und `aws-ap-southeast-1` verfügbar. Der Bucket `uploads` ist im vorhandenen `neon.ts` als `private` deklariert. Prüfe zuerst den Live-Zustand (`neon config status`) und wende keine Infrastrukturänderungen ungeprüft an. Falls der Bucket fehlt, kontrolliere `neon config plan` und führe `neon deploy` nur aus, wenn der Plan ausschließlich erwartete Änderungen enthält.
2. Erzeuge für den richtigen Neon-Branch eine Storage-Credential mit `storage:read` und `storage:write`. Setze die branchgebundenen Werte ausschließlich als Worker-Secrets:

   ```bash
   cd image-worker
   npx wrangler secret put AWS_ACCESS_KEY_ID
   npx wrangler secret put AWS_SECRET_ACCESS_KEY
   npx wrangler secret put AWS_ENDPOINT_URL_S3
   npx wrangler secret put AWS_REGION
   ```

   `AWS_ACCESS_KEY_ID` ist Neons `token_id`; `AWS_SECRET_ACCESS_KEY` ist `s3_secret_access_key`. `AWS_ENDPOINT_URL_S3` und `AWS_REGION` müssen von genau diesem Branch stammen. Der AWS-Client erzwingt Neons erforderliches `forcePathStyle: true`.
3. Erstelle in Backblaze B2 einen privaten Bucket und einen S3-kompatiblen Application Key mit nur den nötigen Lese-/Schreibrechten für diesen Bucket. Setze die B2-Werte als Worker-Secrets:

   ```bash
   npx wrangler secret put B2_KEY_ID
   npx wrangler secret put B2_APPLICATION_KEY
   npx wrangler secret put B2_ENDPOINT_URL_S3
   npx wrangler secret put B2_REGION
   npx wrangler secret put B2_BUCKET_NAME
   ```

   Beispiel: `B2_ENDPOINT_URL_S3=https://s3.eu-central-003.backblazeb2.com` und `B2_REGION=eu-central-003`. Verwende die tatsächlich für den Bucket angezeigte Region und den passenden Endpoint; `B2_KEY_ID` ist die Key ID, `B2_APPLICATION_KEY` der geheime Application Key.
4. `DATABASE_URL` ist das bestehende Worker-Secret und wird für Portal-Daten sowie `media_files` wiederverwendet. `NEON_STORAGE_BUCKET` ist bereits auf `uploads` gesetzt. `B2_BUCKET_NAME` benennt den privaten B2-Bucket; ein R2-Bucket oder Binding ist nicht erforderlich.
5. Zugangsdaten, Endpunkte und Bucketnamen nicht in Frontend-Dateien oder committete Secrets eintragen. Neon-Storage-Credentials sind branchgebunden und müssen für den Produktivbranch getrennt verifiziert werden. Neon und B2 verwenden absichtlich getrennte Credentials, Endpoints, Regionen und Bucket-Einstellungen.

## Datenbankschema

Die additive Migration liegt unter `migrations/0005_media_files.sql`. Sie speichert Provider (`neon` oder `b2`), Objektschlüssel, Originalnamen, MIME-Typ, Größe, SHA-256, optionalen Eigentümer, Kategorie, bisherige Worker-URL und einen `deleted_at`-Tombstone. `migrations/0006_dual_storage_media.sql` aktualisiert den Provider-Constraint und bricht sicher ab, falls unbekannte Providerwerte vorhanden sind. `migrations/0008_media_lifecycle.sql` erstellt unter anderem `media_deletion_jobs`, Medienreferenzen und den Portal-Dokument-Trigger. **Sie ist Upload-Voraussetzung**: beide Upload-Endpunkte prüfen vor dem Schreiben `media_deletion_jobs`; ohne die Tabelle schlägt der Upload mit `relation "media_deletion_jobs" does not exist` fehl. Die bestehende Datenbank hat kein relationales User-Fremdschlüsselmodell für diese Metadaten; die Migration erzeugt deshalb keine künstlichen Fremdschlüssel oder Duplikate bestehender Portal-Dokumente.

Vor dem Anwenden sicherstellen, dass `DATABASE_URL` des Workers und die direkte Migrationsverbindung `NEON_MIGRATION_URL` auf denselben gewünschten Neon-Branch zeigen und eine rückfallfähige Datenbanksicherung vorhanden ist. Die erste Migration erstellt Tabelle und Indizes. Die zweite prüft vorhandene Providerwerte und bricht ab, statt Nicht-Neon-Referenzen stillschweigend ungültig zu machen; `0008` richtet die Lifecycle-Tabellen, Funktionen und Trigger ein:

Nutze für Schemaänderungen die direkte, nicht gepoolte Neon-Verbindung des geprüften Branches. Die gepoolte Worker-`DATABASE_URL` nicht als Migrationsverbindung verwenden.

```bash
psql "$NEON_MIGRATION_URL" -v ON_ERROR_STOP=1 -f image-worker/migrations/0005_media_files.sql
psql "$NEON_MIGRATION_URL" -v ON_ERROR_STOP=1 -f image-worker/migrations/0006_dual_storage_media.sql
psql "$NEON_MIGRATION_URL" -v ON_ERROR_STOP=1 -f image-worker/migrations/0008_media_lifecycle.sql
```

Wenn ein Upload bereits `relation "media_deletion_jobs" does not exist` meldet, `0008_media_lifecycle.sql` fehlt auf dem Neon-Branch, den der Ziel-Worker verwendet, oder wurde dort nicht vollständig ausgeführt. Vor dem erneuten Upload Branch und Migrationsergebnis prüfen.

## Endpunkte und Migration

- `POST /upload` und `POST /media-upload`: bestehende Authentifizierung und URL-Formate; neue Bilder, Videos und Dateien werden in B2 gespeichert und in `media_files` registriert. Ist `MEDIA_STORAGE_ENABLED` nicht aktiviert, liefern beide Uploadpfade `503` statt eines GitHub-Fallbacks.
- `GET /photo/{category}/{filename}` und signiertes `GET /media/{category}/{uuid}`: lesen den Provider aus den Metadaten und laden kontrolliert über den Worker; historische, noch nicht migrierte Dateien können weiterhin über ihren vorhandenen GitHub-Legacy-Eintrag gelesen werden.
- `POST /media-url`: gibt nur nach Firebase-Authentifizierung einen kurzlebigen signierten Worker-Link zurück; Albumdateien erfordern einen freigegebenen Albumeintrag, Chatbilder/-dateien zusätzlich den Pfad zur Nachricht/Umfrage, die den URL-Verweis enthält, und eine erfolgreiche Chat-Mitgliedschaftsprüfung.
- `POST /media-migrate`: nur Admins. Liest vorhandene Dateien aus dem privaten GitHub-Foto-Repository beziehungsweise den paginierten Assets des privaten Release-Tags und schreibt geprüfte Kopien nach B2. Der Endpunkt lädt keine neuen Nutzermedien nach GitHub hoch und löscht die GitHub-Quelle bei der Migration nicht.

Vor einem produktiven Rollout prüfe, ob die Zielumgebung über Neon-/B2-Secrets und die SQL-Migrationen `0005`, `0006` und `0008` verfügt. Die aktuelle Repository-Konfiguration ist bereits aktiviert; ein Deployment dieser Konfiguration veröffentlicht neue Uploads auf Object Storage und ist kein Verbindungstest. Führe den folgenden Befehl nur aus, wenn Credentials, Schema und Zielumgebung geprüft sind; bei Unsicherheit zuerst eine getrennte Testumgebung verwenden und nicht mit fehlenden Secrets oder Schema deployen:

```bash
cd image-worker
npx wrangler deploy
```

Neue Uploads gehen bei aktiviertem Storage zu B2; noch nicht migrierte historische Dateien bleiben über GitHub erreichbar. Zuerst nur inventarisieren; Antworten können mit `offset` seitenweise abgefragt werden:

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

`limit` ist auf fünf Dateien pro Aufruf begrenzt; Dateien über 50 MiB werden mit Fehler ausgewiesen. Für jede migrierte Datei prüft der Worker zuerst die GitHub-Quellgröße, lädt nach B2, vergleicht den Zielstream bytegenau mit der Quelle und aktualisiert erst danach die Metadatenreferenz in Neon PostgreSQL. Bei Fehlern bleibt die GitHub-Quelle bestehen. Der Migrationsendpunkt löscht keine GitHub-Dateien und ändert keine bestehenden URLs; dadurch müssen bestehende App-/Datenbankverweise beim Umzug nicht umgeschrieben werden. App-seitige Löschungen setzen einen `deleted_at`-Tombstone, damit gelöschte Dateien nicht erneut über den historischen GitHub-Lesepfad sichtbar werden.

Die lokale statische Gutschein-Datei muss separat über den authentifizierten Admin-Upload eingespielt werden; anschließend die zurückgegebene URL in `app.js` und `index.html` eintragen:

```bash
curl -sS -X POST "$WORKER_URL/upload" \
  -H "Authorization: Bearer $FIREBASE_ID_TOKEN" \
  -F "purpose=voucher" \
  -F "image=@registration-voucher.jpeg;type=image/jpeg"
```

`unsupportedCount` weist nicht automatisch zuordenbare GitHub-Dateien/Release-Assets aus. Statische Dateien, externe Bildanbieter und Medien, die nicht im privaten Foto-Tree oder im benannten Release liegen, sind nicht automatisch inventarisiert und müssen separat anhand ihrer bestehenden Referenzen erfasst werden. Insbesondere `registration-voucher.jpeg` wird aktuell direkt aus der statischen App ausgeliefert und ist nicht Teil dieses GitHub-Imports; es muss über den obigen Gutschein-Upload migriert und in `app.js`/`index.html` auf die zurückgegebene Worker-URL umgestellt werden. Vor dem Abschalten von GitHub alle Inventarseiten, Fehlermeldungen, Portalansichten (Chat, Fotoalbum, Blog, Gutscheine) und Referenzen prüfen. `GITHUB_PHOTOS_TOKEN` und das alte Repository bis zur vollständigen Verifikation behalten; erst danach darf die alte Ablage außer Betrieb genommen werden.

## Verifikation und bekannte Grenzen

Bei einem Ladefehler zuerst im Browser-Netzwerkprotokoll `/media-url` und anschließend den signierten `/media/...`-Aufruf prüfen. Ein `404` bei `/media-url` bedeutet in der Regel, dass der Neon-Medienverweis/Chatkontext nicht passt oder die Datei fehlt; ein `502` beim Erstellen des Links weist auf Worker-/Neon-Konfiguration hin. Ein `502` beim signierten Download weist eher auf Providerzugriff, Bucket/Region oder Objektmetadaten hin. Prüfe die Worker-Secrets (Namen mit `npx wrangler secret list`, niemals Secret-Werte ausgeben), `DATABASE_URL`, die Migrationen `0005`, `0006` und `0008` sowie `ALLOWED_ORIGIN`; B2-CORS ist für diesen serververmittelten Ablauf nicht zuständig.

```bash
npm test --prefix image-worker
```

Die Tests simulieren Neon, Backblaze B2, Firebase-JWKS und GitHub; sie beweisen keine produktive Verbindung, keine Bucket-Konfiguration und keine tatsächliche Datenmigration. Neon Object Storage ist regionsgebunden und hat kein automatisch globales CDN. Backblaze-B2-S3-Endpoints sind regionsgebunden. Aktuelle Referenzen: [Neon S3 compatibility](https://neon.com/docs/storage/s3-compatibility) und [Backblaze B2 S3-compatible API](https://www.backblaze.com/docs/cloud-storage-s3-compatible-api).