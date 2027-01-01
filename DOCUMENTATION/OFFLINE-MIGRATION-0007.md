<div align="center">
  <img src="../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Migration 0007: Offline-Mutationsbelege

## Status und Ziel

`image-worker/migrations/0007_offline_mutation_receipts.sql` ist im Repository vorhanden und wird vom Worker unter `POST /database` sowie `/notify` vorausgesetzt. Fehlt die Tabelle oder die Funktion, antwortet der Worker absichtlich mit HTTP 412 und hält die Client-Operation zur manuellen Wiederholung fest. Eine lesende Neon-Prüfung am 28.12.2026 bestätigte im aktuellen Projekt die Tabelle und beide Funktionen auf dem Standard-Branch `production` (`br-silent-heart-bhifqzr4`), Datenbank `neondb`; diese Sitzung hat keine Migration ausgeführt.

Das Neon-Projekt ist `Huette-Dangstetten` (`royal-firefly-53561804`); der aktuelle CLI-Branch ist `production` (`br-silent-heart-bhifqzr4`). `wrangler secret list` bestätigt, dass ein Cloudflare-Secret `DATABASE_URL` existiert, gibt dessen Wert aber absichtlich nicht preis. Der zusätzliche Branch `junie-neon-migration-schema` (`br-shy-bird-bhetcoz8`) enthält die `0007`-Tabelle und -Funktion nicht. Der tatsächlich vom Worker verwendete Branch und die Laufzeitrolle bleiben daher unbestätigt; vor einer Änderung muss die berechtigte Person Secret-Ziel und gewünschte Branch-Zuordnung abgleichen.

## Vertrag und Schema

Die Migration folgt auf die bestehenden `portal_documents`- und `portal_apply_document_writes(jsonb,jsonb,jsonb)`-Migrationen. Sie fügt hinzu:

- `public.portal_mutation_receipts`: `owner_uid`, UUID-`request_id`, 64-stelliger SHA-256-`request_hash`, `created_at`; Primärschlüssel `(owner_uid, request_id)` erzeugt den einzigen zusätzlichen B-Tree-Index (`portal_mutation_receipts_pkey`).
- `public.portal_apply_idempotent_document_writes(text,uuid,text,jsonb,jsonb,jsonb)`: atomare, UID-gebundene Belegerstellung und Dokumentänderung; gleiche ID und gleicher Hash ergeben `duplicate`, geänderte Nutzdaten werden abgewiesen, Versionskonflikte entfernen den vorläufigen Beleg und liefern `conflict`.
- `EXECUTE` auf der neuen Funktion wird von `PUBLIC` widerrufen. Der Worker muss die Funktion mit seiner dedizierten `DATABASE_URL`-Rolle ausführen können.

Die SQL-API erwartet dieselbe `requestId` über Wiederholungen hinweg und einen Hash über denselben Request-Inhalt. Der Worker bestätigt nur nach erfolgreicher Neon-Transaktion `committed`/`duplicate` samt gleicher Operations-ID, Commit-Zeit und gespeicherten Pfaden; erst dieser Beleg erlaubt dem Client, den Queue-Eintrag zu entfernen.

## Berechtigungen

Kein Superuser ist für diese additive Migration vorgesehen. Die Migrationsrolle benötigt `CONNECT` auf die Zieldatenbank, `USAGE` und `CREATE` auf `public` sowie Eigentümer-/`CREATE OR REPLACE`-Rechte für die anzulegende Funktion. Sie muss die Tabelle und den Primärschlüssel anlegen dürfen. Das Anwenden selbst erfordert keine Rollenänderung.

Die Worker-Laufzeitrolle aus `DATABASE_URL` benötigt mindestens:

- `USAGE` auf `public` sowie `SELECT`, `INSERT` und `DELETE` auf `portal_mutation_receipts`.
- `EXECUTE` auf `portal_apply_idempotent_document_writes(text,uuid,text,jsonb,jsonb,jsonb)`.
- Da die Funktion standardmäßig als `SECURITY INVOKER` läuft, außerdem `EXECUTE` auf `portal_apply_document_writes(jsonb,jsonb,jsonb)` sowie die von dieser Funktion benötigten Lese-/Schreibrechte an `portal_documents` und `portal_collection_versions`.

Die lesende Prüfung auf `production` lief als `neondb_owner`; für diese Rolle waren `SELECT`/`INSERT`/`DELETE` auf `portal_mutation_receipts` sowie `EXECUTE` auf beide Schreibfunktionen vorhanden. Das beweist nicht, dass die unbekannte Worker-Secret-Rolle dieselbe Rolle oder denselben Branch verwendet. Wenn Worker und Migration dieselbe Tabellen-/Funktions-Eigentümerrolle verwenden, sind separate Grants möglicherweise bereits durch Eigentümerschaft erfüllt. Sonst muss der Datenbankverantwortliche gezielt die obigen Grants an die tatsächlich konfigurierte Worker-Rolle vergeben; `PUBLIC` nicht pauschal wieder freigeben.

## Sichere Ausführung

1. In der Neon-Konsole das beabsichtigte Projekt und einen isolierten Test-Branch auswählen. Keine produktive Migration ohne separate ausdrückliche Freigabe.
2. `NEON_MIGRATION_URL` aus der geprüften **direkten, nicht gepoolten** Verbindung dieses Branches in einem sicheren Secret-/Service-Mechanismus bereitstellen. URL nicht in Befehle, Logs, Screenshots oder Versionskontrolle schreiben. `DATABASE_URL` des Workers nicht als Migrationsverbindung verwenden.
3. Vor dem Anwenden die erwarteten Vorgänger und einen eventuell vorhandenen Zielzustand prüfen:

```sql
SELECT to_regclass('public.portal_documents') AS portal_documents,
       to_regclass('public.portal_mutation_receipts') AS mutation_receipts,
       to_regprocedure('public.portal_apply_document_writes(jsonb,jsonb,jsonb)') AS base_write_function,
       to_regprocedure('public.portal_apply_idempotent_document_writes(text,uuid,text,jsonb,jsonb,jsonb)') AS receipt_function;
```

Wenn `portal_documents` oder die Basisfunktion fehlen, erst die passende, freigegebene vorherige Migration auf demselben Test-Branch nachvollziehen. Wenn die Receipt-Tabelle/Funktion schon vorhanden ist, zuerst Eigentümer, Constraints, Funktionsdefinition und Indexdefinition gegen die Repository-Migration vergleichen; `IF NOT EXISTS` ersetzt keine Schema-Prüfung.

4. Vom Repository-Stamm aus und erst nach Branchbestätigung die additive Migration in einer Transaktion ausführen:

```bash
psql "$NEON_MIGRATION_URL" --no-psqlrc --set ON_ERROR_STOP=1 --single-transaction \
  --file=image-worker/migrations/0007_offline_mutation_receipts.sql
```

5. Danach Tabelle, Schlüsselindex, Funktionsdefinition und Worker-Rechte verifizieren. Die `has_function_privilege`-Abfrage muss unter der Worker-Laufzeitrolle ausgeführt werden oder `current_user` muss durch deren zuvor bestätigten Rollennamen ersetzt werden:

```sql
SELECT to_regclass('public.portal_mutation_receipts') AS mutation_receipts;
SELECT indexname, indexdef
  FROM pg_indexes
 WHERE schemaname = 'public' AND tablename = 'portal_mutation_receipts';
SELECT pg_get_functiondef(
  'public.portal_apply_idempotent_document_writes(text,uuid,text,jsonb,jsonb,jsonb)'::regprocedure
);
SELECT has_function_privilege(
  current_user,
  'public.portal_apply_idempotent_document_writes(text,uuid,text,jsonb,jsonb,jsonb)',
  'EXECUTE'
);
```

6. Worker und Web-Adapter zuerst gegen diesen Test-Branch ausführen: neue Mutation muss einen passenden `committed`-Beleg liefern, dieselbe Anfrage muss `duplicate` ergeben, geänderte Nutzdaten mit gleicher Request-ID müssen scheitern, und ein veralteter Versionsstand muss `conflict` liefern. Erst nach erfolgreichem Testbranch-Rollout und Freigabe den identischen Ablauf für den bestätigten Zielbranch planen.

Auf `production` sind Receipt-Tabelle und Funktion vorhanden; die in Schritt 3 gezeigte Read-only-Abfrage kann für einen erneuten Abgleich verwendet werden. Die Migrationsdatei wurde nicht erneut ausgeführt. Vor einem Rollout muss noch der von `DATABASE_URL` adressierte Worker-Branch und dessen tatsächliche Laufzeitrolle verifiziert werden; weder ein Produktions-Secret noch ein produktiver Datenbankzustand wurde verändert.