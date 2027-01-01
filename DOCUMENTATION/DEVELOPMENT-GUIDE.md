<div align="center">
  <img src="../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Entwicklungsleitfaden für modulare Features

## Grundsätze

- Änderungen sind inkrementell und bewahren bestehende UX, öffentliche Worker-APIs, vorhandene DB-Strukturen, Offline-Queues, Firebase Auth, Web/PWA, Capacitor, Push und alle aktuellen Designvarianten. Additive Schemaänderungen wie `0007_offline_mutation_receipts.sql` bis `0013_worker_rate_limits.sql` müssen dokumentiert, auf einem nicht-produktiven Neon-Branch getestet und vor dem passenden Worker-Rollout angewendet werden.
- Vor einer Migration Abhängigkeiten auf Daten, Auth, DOM, gemeinsam genutzten Zustand, Listener, Timer, Inline-Handler und Navigation erfassen. Tests für bestehendes Verhalten vor dem Verschieben hinzufügen.
- Feature-Code darf nicht aus einem anderen Feature importieren. Gemeinsame UI kommt nach `shared/`; Provider-/Repository-Zugriff kommt nach `services/`; Design-/Plattformdetails bleiben in ihren Grenzen.
- Keine pauschale Cache-Lifetime und keine clientseitige Sicherheitsannahme. Worker-Policies bleiben die Servergrenze.
- Das Portal ist für einen begrenzten, nicht-kommerziellen Mitgliederkreis bestimmt. Eine Firebase-Identität ist keine Mitgliedschaft: Worker-Routen brauchen ein serverseitig freigegebenes `users/{uid}`-Profil. E-Mail-Registrierungen werden als UID-gebundene Anfrage durch den Worker erfasst; Annahme/Zurückweisung und Profilanlage bleiben serverseitig autorisiert und müssen mit Nichtmitglied-/Mitglied-/Admin-Tests abgesichert sein.
- Private Uploads/Löschungen laufen ausschließlich über `src/shared/media/media-lifecycle-service.js`; Feature-Code übergibt private Worker-URLs, nicht Provider-Schlüssel. Einzelreferenz-Cleanup und globale Asset-Löschung sind unterschiedliche Use-Cases.
- Neue Bild-, Video- und Datei-Uploads werden serverseitig nach Backblaze B2 geroutet. Bei deaktivierter B2-Ablage schlagen `/upload` und `/media-upload` geschlossen fehl; historische Neon-Metadaten und GitHub-Lesepfade bleiben nur für Bestandskompatibilität erhalten.
- Chat-Meldungen verwenden `POST /chat-reports`; der Worker autorisiert die Mitgliedschaft vor dem Speichern. Admin-Listen und Verläufe sind serverseitig admin-geschützt, Nachrichten werden paginiert und private Anhänge ausschließlich über kurzlebige signierte Vorschau-URLs verfügbar gemacht.
- Blogbeiträge, Blogkommentare und Galerieeinträge verwenden `src/shared/services/content-report-service.js` und `POST /content-reports`; der Worker löst das Ziel aus dem bestehenden Datensatz auf, speichert einen Snapshot und versucht E-Mail und Push unabhängig für Admins mit aktiviertem `contentReports`-Opt-in. E-Mails werden im separaten E-Mail-Repository archiviert; Push nutzt nur aktiv registrierte Installationen. Der gemeinsame Admin-Meldungsbereich prüft Berechtigungen serverseitig.

## Feature-Vertrag

Der Router importiert das Feature bei Navigation. `render(container, context)` wird benötigt; `init(context)` und `destroy()` sind optional. Der aktuelle Router reicht `signal`, `lifecycle`, `registerCleanup` sowie die übergebenen Navigationsoptionen in den Kontext.

```js
export async function init(context) {
    // Nur für einmalige Feature-Vorbereitung; abbrechbare Arbeit nutzt context.signal.
}

export async function render(container, context) {
    if (context.signal.aborted) return;
    const unsubscribe = subscribeToFeatureData(snapshot => {
        if (context.signal.aborted) return;
        renderFeature(container, snapshot);
    });
    context.registerCleanup(unsubscribe);
}

export async function destroy() {
    // Optionale feature-eigene Abschaltung; Ressourcen vorzugsweise registrieren.
}
```

`registerCleanup()` führt Cleanups beim Beenden in umgekehrter Registrierungsreihenfolge aus, wartet asynchrone Cleanups ab, ist wiederholbar und löst den `AbortSignal` aus. Fehlerhafte Cleanups werden weiter ausgeführt und als `AggregateError` gesammelt; der Router protokolliert den Fehler, setzt die Navigation aber fort. Ein Cleanup, das nach Zerstörung registriert wird, wird ebenfalls ausgeführt. Vorhandene Adapter dürfen während der Migration weiter `renderLegacyTab` verwenden, sollen aber nicht um weitere Geschäftslogik erweitert werden.

## Zuständigkeiten und Imports

```text
app/bootstrap → core
feature → core, shared, services, design-system
admin feature → core, shared, services (nach Auth-/Rollenprüfung)
services → provider adapter (Neon Worker, Firebase, Media Worker)
platform/web oder platform/android → shared/core-Contracts
```

Feature-Services enthalten Use-Cases; Repositories besitzen wiederverwendbare Query-/Schreiblogik; Provider kapseln Transport und externe SDKs. DOM-Rendering bleibt im Feature-UI. Features verwenden kein `app.js` als Service und schreiben keine globalen `window.*`-Funktionen, wenn ein Modul-Event/API genügt. Bestehende Inline-Handler werden erst nach Identifikation sämtlicher HTML-Aufrufer gezielt umgestellt.

## Lifecycle und Offline

Listener, `onSnapshot`-Unsubscribe-Funktionen, `setTimeout`/`setInterval`, `MutationObserver`/`IntersectionObserver`, WebSockets, MediaStreams und Object-URLs am Ort der Erstellung beim aktuellen Feature registrieren. An `fetch` und andere abbrechbare Operationen `context.signal` übergeben. Accountwechsel muss nutzergebundene Daten und Caches isolieren; Offline-Writes werden nicht durch Feature-Teardown verworfen. Der Verbindungsstatus wird nicht allein aus dem initialen `navigator.onLine` abgeleitet: HTTP-Fehler sind Serverzustände, Offline setzt tatsächliche Browser-/Netzfehler voraus. Bei Vite-Chunk-Fehlern darf `src/core/module-recovery.js` genau einen cache-busted Reload anfordern; der Marker ist nach erfolgreichem Bootstrap zu löschen und muss Reload-Schleifen verhindern.

Die persistente Mutation-Queue ist UID-indiziert, erhält Einfügereihenfolge und darf Einträge erst nach Serverbestätigung entfernen. `neon-firestore.mjs` prüft die UID vor und nach jedem Replay-Request. Für Neon-Datenbankwrites verlangt der Client eine passende Request-ID, `committed`-/`duplicate`-Quittung, Serverzeit und alle `persistedPaths`; Worker-/Neon-Commit und Idempotenzbeleg müssen durch `0007_offline_mutation_receipts.sql` atomar sein. Automatische Retries sind begrenzt; ausgeschöpfte/definitiv abgelehnte Writes bleiben blockiert und `offline-status.mjs` bietet eine manuelle Wiederholung. Android WorkManager prüft dieselbe Quittung und begrenzt automatische Versuche. End-to-End-Tests verwenden einen gemockten Store; sie sind kein Live-Neon-Beleg. Die vollständige Operationstabelle steht in `DOCUMENTATION/OFFLINE-SYNC-AUDIT.md`. Direkte Worker-Medienuploads sind nicht Teil der Queue: Offline-Uploads und bytehaltige Wiederaufnahme sind offene Arbeit und dürfen nicht als verfügbar dargestellt werden.

Profil- und Hüttensocials verwenden den gemeinsamen Social-Link-Renderer, Editor und `social-links-repository.js`; `social-platforms.mjs` enthält den für Web und Worker gemeinsamen Plattform-/Hostkatalog. Nur freigeschaltete Mitglieder ändern eigene Profile; Admins ändern Hüttensocials unter `appConfig/hutSocialLinks`, während Profil-Einstellungen diese nur anzeigen. Persönliche Social Links erscheinen im Nutzerprofil und nicht unter den Verzeichniskarten. GitHub-Avatare werden über die offizielle öffentliche API gecacht; nicht unterstützte Profile erhalten das lokale HüttenPortal-Logo. URL-Regeln müssen clientseitig für UX und zusätzlich in `image-worker/src/portal-policy.js` serverseitig durchgesetzt werden; nur HTTPS und die zugeordnete Plattformdomain sind erlaubt. Social-Links stellen keine OAuth-Verbindung her. Keine externen SDKs hinzufügen.

Push-Einträge gehören zu `users/{uid}.pushDevices/{installationId}` und kombinieren OS-Berechtigung, Geräte-Opt-in und erfolgreich gespeicherten FCM-Token. Die Gerätekennung ist pro Browser-/App-Installation stabil; Status auf dem aktuellen Gerät wird ausschließlich daraus ermittelt. Keine Push-Berechtigung oder Preference darf wegen eines anderen Geräts automatisch auf „aktiv“ gesetzt werden. `pushTokens` ist nur ein rückwärtskompatibler Bestandspfad ohne verlässliche Installationsmetadaten.

Native GitHub-OAuth-TOTP-MFA verwendet einen registrierten Android-Capacitor-Pluginpfad, der den `FirebaseAuthMultiFactorException` samt `MultiFactorResolver`/Hints hält und `TotpMultiFactorGenerator` sowie `resolveSignIn` im nativen Firebase-SDK ausführt. Eine frische GitHub-ID-Token-Identität wird durch den authentifizierten Worker kurzlebig und UID-gebunden in die JavaScript-Firebase-Sitzung überführt. Der Worker braucht sein vorhandenes Firebase-Servicekonto; Worker-Rollout, Konsole/OAuth-Konfiguration und ein echter Android-Gerätetest sind notwendige Verifikation, daher ist die Gerätefunktion vor diesen Schritten nicht als live bestätigt zu behandeln.

## Private Medien und Löschungen

- Ein neues Feature verwendet den gemeinsamen `mediaLifecycle`-Provider für Upload-Registrierung, `replaceReference`, `deleteAsset` oder `deleteIfUnreferenced`; keine feature-eigene Storage-DELETE-Route einführen.
- `deleteAsset` bedeutet autorisierte globale Entfernung: der Worker prüft Firebase-Identität/Besitzer/Admin, blockiert neue Referenzen, entfernt indexierte Dokumentreferenzen und löscht die physische Datei. `deleteIfUnreferenced` entfernt keine geteilte Datei vorzeitig; es erzeugt einen dauerhaften orphan-Auftrag, der nach dem letzten Dokumentverweis erneut geprüft wird.
- Profilwechsel immer als „neue Datei hochladen → Referenz erfolgreich schreiben → alte Datei global löschen“ umsetzen. Bei fehlgeschlagenem Referenz-Write darf die alte Datei nicht entfernt werden.
- Vor einem Deploy von `image-worker` zuerst `0008_media_lifecycle.sql` bis `0013_worker_rate_limits.sql` auf einer isolierten Neon-Branch testen und dann über den freigegebenen Migrationsprozess anwenden. 0008 indiziert Verweise und installiert den Schutztrigger; 0009 erstellt Legacy-Inventar, Admin-Audit und Browsing-Indizes; 0010/0011 ergänzen Chatmeldungen, Nachrichtenindex und Lösch-Audit; 0012 speichert sonstige Inhaltsmeldungen und Admin-Audits; 0013 erstellt pseudonyme feste Fensterzähler samt Ablaufindex. Diese Codeänderung wendet keine Migration an.
- Der Client speichert bei Nichterreichbarkeit nur UID-gebundene kanonische Pfade/Scopes als lokale Retry-Queue, niemals ID-Tokens. Worker-Fehler nach Anlage werden serverseitig per Cron wiederholt; bis zum bestätigten Erfolg keinen UI-Erfolg behaupten.

Die Admin-Medienverwaltung und die Voraussetzungen für Chat- und Inhaltsmeldungen sind in `DOCUMENTATION/MEDIA-MANAGEMENT.md` und `image-worker/MEDIA-STORAGE.md` beschrieben. UI-Rollenschutz ist nur Ergänzung; jeder Admin-Worker-Endpunkt muss die Profilrolle serverseitig prüfen. Vor der Aktivierung Migrationen 0008–0013, B2-Provider-Metadaten, `B2_BUCKET_NAME`, ListBucket-Rechte, Rate-Limit-Upserts/-Cleanup und historische Legacy-Einträge auf einer Testumgebung verifizieren.

## Tests und Befehle

- Feature-/Unit-Tests: `npm test` (Node-Testläufer, `test/*.test.mjs`).
- Worker-Policies, API-/Datenpfade und Medien: `npm --prefix image-worker test`.
- Web-/PWA-Produktionsbuild: `npm run build`.
- Android nach Änderungen an Capacitor, Plattform-APIs, Push oder nativer Lifecycle-Logik: `npm run android:debug`; Debug-Firebase-Registrierung ist laut `AGENT-ANWEISUNG.md` nicht vorhanden.
- Für jede Phase die vorher/nachher Messung aus `PERFORMANCE.md` prüfen; den finalen Diff mit `git diff --check` und Status kontrollieren.

Bei Feature-Migrationen Login/Logout, Auth-Wiederherstellung, Navigation/History, Admin-/Nicht-Admin-Rechte, leere-/Fehlerzustände, Online-/Offline-Übergänge und Cleanup nach mehrfacher Navigation abdecken. Für Designs mindestens Resolver-/Token-Kompatibilität über alle 34 Basis- und 200 Zusatz-Designs prüfen; visuelle Tests nach Komponentenänderungen ergänzen.

## Security- und Rechtsfreigabe

- Worker-CORS-Konfiguration muss pro Deployment exakte kontrollierte Origins enthalten. Nie `*`, pauschale `*.github.io`-Regeln oder fremde Preview-Origins eintragen. Preflight-Tests müssen erlaubte Origins sowie fremde Origins, Methoden und Header abdecken.
- Authentifizierte Admin-Aktionen serverseitig gegen die aktuelle Portalrolle prüfen. Für Daten mit Raum-/Datensatzbezug die Mitgliedschaft/Ownership serverseitig prüfen; UI-Ausblendung ist kein Schutz.
- Bei Änderungen am privaten Zugriff alle Pfade berücksichtigen: Worker-APIs, direkte Firebase RTDB-Zugriffe, Medien-/Kalender-Bearer-Links und kontolose Event-Anfragen. Der bestehende Worker-Mitgliedschaftsgate schützt keine direkte RTDB-Anfrage oder absichtlich öffentliche Gast-Route; Selbstregistrierung per OAuth-Anmeldebutton allein darf keine Portalrechte gewähren.
- Keine Secrets in Quelltext, Logs oder Antworten ausgeben. Die ignorierte lokale Firebase-Service-Account-Datei bleibt außerhalb des Commits; bei vermuteter Offenlegung Schlüssel widerrufen und rotieren.
- Eine technische Dokumentation ist keine Rechtsberatung. § 5 DDG und die DSGVO-Haushaltsausnahme sind anhand des tatsächlichen Betreibers und der realen privaten Nutzung zu prüfen; nicht pauschal aus „nicht-kommerziell“ auf Pflicht oder Ausnahme schließen. Datenschutzhinweise, mögliche Anbieterinformationen, Betreiberangaben, Rechtsgrundlagen, Empfänger/Verarbeiter, Transfers und Aufbewahrungs-/Löschfristen müssen mit tatsächlichen Vertrags-/Betriebsdaten von der verantwortlichen Stelle freigegeben werden. Vor dieser Freigabe keinen „rechtssicher“-Status behaupten.
- RTDB-Regeln für Presence/Typing vor jeder Verschärfung mit den Chat-Lesepfaden und einem serverseitig überprüfbaren Mitgliedschaftsmodell gemeinsam ändern und mit Firebase Rules Emulator/Integrationstests verifizieren.
- Rate-Limit-Kategorien/Defaults sind in `image-worker/src/rate-limiter.js`; `RATE_LIMIT_*` überschreibt Limits pro Worker-Umgebung. `DATABASE_URL`, Migration 0013 und das mindestens 32 Zeichen lange `RATE_LIMIT_HASH_SECRET` (nur als Cloudflare Secret, nicht in `vars`) sind zwingend, sonst antwortet der Worker geschlossen mit `503`; zuerst auf isoliertem Neon parallele Instanzen, 429/Retry-After und Cron-Cleanup verifizieren. Öffentliche/fehlgeschlagene Auth-IP-Schlüssel müssen aus `CF-Connecting-IP` kommen, nie aus `X-Forwarded-For`; erfolgreiche Requests verwenden die verifizierte UID.
- Bei Abhängigkeitsänderungen `npm audit --omit=dev --audit-level=moderate` und `npm --prefix image-worker audit --omit=dev --audit-level=moderate` ausführen; transitive Security-Overrides pinnen, dokumentieren und mit allen Tests/Builds prüfen. Keine Major-Updates per `npm audit fix --force` ohne Kompatibilitätsprüfung.