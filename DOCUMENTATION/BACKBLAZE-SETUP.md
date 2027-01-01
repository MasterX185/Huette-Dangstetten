<div align="center">
  <img src="../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Backblaze B2 für den Medien-Worker einrichten

Diese Anleitung richtet einen privaten Backblaze-B2-Bucket für den bestehenden HüttenPortal-Medien-Worker ein. Sie verändert weder produktive Zugangsdaten noch führt sie ein Deployment aus. Arbeite nach Möglichkeit zuerst in einer getrennten Testumgebung.

> **Wichtig vor dem Deployment:** Die aktuelle Repository-Konfiguration setzt `MEDIA_STORAGE_ENABLED = "true"`. Mit dieser Einstellung werden **alle neuen Uploads nach Backblaze B2** geschrieben. Das Deployment ist kein Verbindungstest und kann ohne passende Worker-Secrets, B2-Rechte oder Datenbankschema Uploads beeinträchtigen. Prüfe deshalb vor jedem Deployment Worker-Ziel, Secrets und Neon-Schema. Die lokale `wrangler.toml` beweist nicht, welche Konfiguration bereits produktiv läuft.

## Voraussetzungen

- Zugriff auf die Backblaze-Konsole und Berechtigung, einen privaten B2-Bucket und einen darauf begrenzten Application Key anzulegen.
- Wrangler-Zugriff auf das richtige Cloudflare-Konto und den Worker `huettenportal-image-worker`.
- Zugriff auf den vorgesehenen Neon-Branch sowie auf dessen **direkte** Datenbankverbindung zum Anwenden von SQL-Migrationen.
- Ein authentifiziertes Portal-Konto zum Testen; für die Medienverwaltung ist ein Admin-Konto erforderlich.

Die technischen Rollout-Schritte und weiteren Worker-Voraussetzungen (unter anderem bestehende Neon-Storage-Secrets und aktuelle Worker-Migrationen) stehen in [Medienablage und Rollout](../image-worker/MEDIA-STORAGE.md). Lies sie vor der Veröffentlichung vollständig durch.

## 1. Privaten B2-Bucket anlegen

1. Melde dich bei Backblaze an und öffne **B2 Cloud Storage → Buckets**.
2. Erstelle einen Bucket mit einem noch verfügbaren, eindeutigen Namen. Notiere den Namen exakt.
3. Setze den Bucket auf **Private**. Medien werden ausschließlich über den authentifizierten Worker ausgeliefert; der Bucket muss nicht öffentlich erreichbar sein.
4. Wähle die gewünschte Bucket-Region und notiere deren Regionskennung. Bucket, Region und S3-Endpoint müssen bei allen folgenden Schritten zusammengehören.

## 2. Bucket-begrenzten Application Key erstellen

1. Öffne in der Backblaze-Konsole **App Keys** und erstelle einen neuen Application Key.
2. Beschränke ihn auf genau den soeben angelegten Bucket. Verwende keinen Master Key und keinen kontoübergreifenden Schlüssel.
3. Aktiviere nur die für den Worker erforderlichen Fähigkeiten:
   - `readFiles` zum Lesen und Prüfen hochgeladener Medien.
   - `writeFiles` zum Hochladen und – zusammen mit `deleteFiles` – Löschen von Medien.
   - `deleteFiles` für die vom Worker verwalteten physischen Löschungen.
   - `listFiles` nur, wenn der Admin-Bestandsabgleich in der Medienverwaltung verwendet werden soll.
   - `listAllBucketNames` ist laut Backblaze für bucket-begrenzte Schlüssel mit S3-SDKs/Integrationen erforderlich. Es erlaubt das Auflisten der Bucket-Namen des Kontos; Dateioperationen bleiben auf den ausgewählten Bucket beschränkt.
4. Erzeuge den Key und notiere `keyID` sowie den geheimen Application Key getrennt und sicher. Der geheime Key wird nach dem Erstellen möglicherweise nicht erneut angezeigt.

Der Worker verwendet keine B2-Browserzugriffe. Lege keine öffentlichen Buckets an und teile weder `keyID` noch Application Key im Chat, in Tickets, Screenshots oder Repository-Dateien.

## 3. Region und S3-Endpoint ablesen

Öffne die Bucket-Details in der Backblaze-Konsole und übernimm den für diesen Bucket angezeigten S3-kompatiblen Endpoint. Der Endpoint ist ein HTTPS-Wert, zum Beispiel `https://s3.eu-central-003.backblazeb2.com`; die passende Region dazu lautet in diesem Beispiel `eu-central-003`. Das ist nur ein Beispiel: Verwende die tatsächlich angezeigten Werte deines Buckets und vertausche sie nicht mit einer Neon-Region.

Notiere für die folgenden Secrets:

| Worker-Secret | Wert aus Backblaze |
| --- | --- |
| `B2_BUCKET_NAME` | Exakter Name des privaten Buckets |
| `B2_KEY_ID` | `keyID` des bucket-begrenzten Application Keys |
| `B2_APPLICATION_KEY` | Geheimer Application Key |
| `B2_ENDPOINT_URL_S3` | S3-kompatibler HTTPS-Endpoint dieses Buckets |
| `B2_REGION` | Regionskennung dieses Buckets |

Der Browser spricht nur mit dem Worker; B2-CORS-Regeln sind nicht erforderlich. Die Portal-Origin muss stattdessen in `ALLOWED_ORIGIN` der Worker-Konfiguration erlaubt sein.

## 4. B2-Werte als Cloudflare-Worker-Secrets setzen

Prüfe zuerst, dass Wrangler im richtigen Cloudflare-Konto angemeldet ist und du im Verzeichnis `image-worker` arbeitest. `secret put` fragt den Wert interaktiv ab; gib den Wert dort ein, nicht als Befehlsargument:

```bash
cd image-worker
npx wrangler whoami
npx wrangler secret put B2_BUCKET_NAME
npx wrangler secret put B2_KEY_ID
npx wrangler secret put B2_APPLICATION_KEY
npx wrangler secret put B2_ENDPOINT_URL_S3
npx wrangler secret put B2_REGION
```

Wenn du einen konfigurierten Wrangler-Environment-Namen verwendest, setze die Secrets für genau dieses Environment und deploye später dasselbe Ziel. Gib niemals Werte in Befehlszeilen, `wrangler.toml`, Frontend-Dateien, `.env`-Dateien oder Git ein. `npx wrangler secret list` kann danach zur Kontrolle der Secret-Namen verwendet werden; es bestätigt nicht, dass die Werte gültig sind.

`DATABASE_URL` bleibt das vorhandene, gepoolte Worker-Secret für Neon-Portal-Daten und Medienmetadaten. Ersetze es nicht durch B2-Zugangsdaten. Für SQL-Migrationen ist eine separate direkte Neon-Verbindung zum richtigen Branch zu verwenden; die direkte Migrationsverbindung darf `DATABASE_URL` nicht ersetzen.

## 5. Medien- und Lifecycle-Schema im richtigen Neon-Branch prüfen

Neue B2-Dateien werden mit Metadaten in Neon registriert. Zusätzlich prüft der Worker vor jedem Upload, ob für den Medienpfad bereits ein Löschauftrag existiert. Vor dem Deployment müssen alle drei Migrationen auf genau dem Branch vorhanden sein, auf den `DATABASE_URL` des Ziel-Workers zeigt:

- `image-worker/migrations/0005_media_files.sql` erstellt die Tabelle und Indizes für Provider, Objektschlüssel, Datei- und Eigentümermetadaten sowie Legacy-Pfade.
- `image-worker/migrations/0006_dual_storage_media.sql` erlaubt die Provider `neon` und `b2` und prüft vorher auf unerwartete Providerwerte.
- `image-worker/migrations/0008_media_lifecycle.sql` erstellt `media_deletion_jobs` und die zugehörigen Medienreferenzen und Trigger. **Diese Migration ist auch für Uploads erforderlich**: fehlt die Tabelle, scheitert die Vorabprüfung mit `relation "media_deletion_jobs" does not exist`.

Prüfe Neon-Projekt, Branch und eine vorhandene rückfallfähige Sicherung. Verwende für `NEON_MIGRATION_URL` die direkte Connection-String-Variante aus Neon (nicht den gepoolten Worker-Wert). Lies den Wert interaktiv ein, damit er nicht als Shell-Befehl in der History landet; speichere ihn nicht in Dateien oder Git. Im Projektstamm:

```bash
read -rsp "Direkte Neon-Migrations-URL: " NEON_MIGRATION_URL; printf '\n'; export NEON_MIGRATION_URL
psql "$NEON_MIGRATION_URL" -v ON_ERROR_STOP=1 -f image-worker/migrations/0005_media_files.sql
psql "$NEON_MIGRATION_URL" -v ON_ERROR_STOP=1 -f image-worker/migrations/0006_dual_storage_media.sql
psql "$NEON_MIGRATION_URL" -v ON_ERROR_STOP=1 -f image-worker/migrations/0008_media_lifecycle.sql
unset NEON_MIGRATION_URL
```

Führe die Migrationen nicht aus, bevor du den Ziel-Branch geprüft hast. Wenn der Fehler bereits beim Upload erscheint, prüfe zuerst, ob `0008_media_lifecycle.sql` auf genau diesem Branch vollständig ausgeführt wurde. Der vollständige Worker-Rollout kann weitere Migrationen und Neon-Storage-Secrets erfordern; siehe [Medienablage und Rollout](../image-worker/MEDIA-STORAGE.md).

## 6. Worker-Konfiguration vor einem Deployment kontrollieren

Vor einer Veröffentlichung müssen mindestens folgende Punkte am **Ziel-Worker** bestätigt sein:

- Alle fünf B2-Secrets sind für dasselbe Cloudflare-Konto und Environment gesetzt und gehören zum privaten Bucket sowie dessen Region.
- Das bestehende `DATABASE_URL` zeigt auf den Neon-Branch mit den Migrationen `0005`, `0006` und `0008`; die weiteren Voraussetzungen aus der Rollout-Dokumentation sind erfüllt.
- `MEDIA_STORAGE_ENABLED` ist bewusst gesetzt. Bei `"true"` routet der aktuelle Worker neue Uploads ausschließlich zu B2; bei fehlender oder deaktivierter Medienablage lehnt er Uploads ab, statt sie nach GitHub umzuleiten.
- Die Website-Origin ist im Worker freigegeben. B2-CORS ist für diese serververmittelte Medienübertragung kein Ersatz dafür.

Erst nach diesen Prüfungen den vorgesehenen Worker aus `image-worker` deployen. Der Befehl veröffentlicht die aktivierte Konfiguration und stellt neue Uploads auf B2 um:

```bash
cd image-worker
npx wrangler deploy
```

Ein Deployment aktiviert nicht automatisch die optionalen Schritte zur Übernahme historischer Medien. Wenn Produktionszustand oder Zugangsdaten unklar sind, nicht deployen und zunächst eine getrennte Testumgebung verwenden.

## 7. Upload und Admin-Bestandsabgleich getrennt testen

Führe die Verifikation zuerst in einer Testumgebung aus, sofern verfügbar:

1. **Upload und Abruf:** Lade mit einem authentifizierten Testkonto ein unkritisches Testbild über den normalen Portal-Upload hoch. Prüfe in der Medienverwaltung bzw. im Netzwerkprotokoll, dass der Upload erfolgreich war und die Vorschau über eine Worker-URL geladen wird. Der Browser soll keinen direkten öffentlichen B2-Link benötigen.
2. **Admin-Inventarisierung:** Melde dich als Admin an und verwende in der Medienverwaltung den Backblaze-Bestandsabgleich. Er listet B2-Objekte seitenweise auf und kann geeignete, noch nicht registrierte B2-Dateien in Neon-Metadaten übernehmen; er ist nicht derselbe Vorgang wie ein Upload. Dafür muss der Key zusätzlich `listFiles` besitzen und das Neon-Schema bereitstehen. Prüfe die angezeigten Scan-/Registrierungszahlen und die Medienliste.
3. Bei Fehlern kontrolliere im Worker-Log den HTTP-Status und den betroffenen Schritt, ohne Schlüsselwerte oder Tokens zu kopieren. Prüfe Secret-Namen, Bucket-Region/Endpoint, die Ziel-Worker-Origin und alle drei Migrationen. Unit-Tests können die produktive B2-Verbindung oder echte Zugangsdaten nicht bestätigen.

## Optionale Altmedien-Migration

Das B2-Grundsetup verschiebt keine vorhandenen Medien. Die optionale Migration historischer GitHub-Dateien ist ein separater Vorgang und darf nicht mit dem B2-Bestandsabgleich verwechselt werden. Lies dafür [Altmedien-Migration und vollständige Rollout-Hinweise](../image-worker/MEDIA-STORAGE.md#endpunkte-und-migration); beginne dort mit der Inventur und einem Dry-Run. Vorhandene Legacy-Dateien bleiben während der Übernahme erhalten.

Weiterführend: [Backblaze B2 S3-kompatible App Keys](https://www.backblaze.com/docs/cloud-storage-s3-compatible-app-keys) und [S3-kompatible API](https://www.backblaze.com/docs/cloud-storage-s3-compatible-api).