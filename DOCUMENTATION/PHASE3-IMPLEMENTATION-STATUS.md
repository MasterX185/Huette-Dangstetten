<div align="center">
  <img src="../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Phase 3 – Implementierungs- und Deployment-Status

Stand: 27.12.2026. Änderungen wurden lokal auf `develop` vorbereitet; es erfolgte kein Deployment und keine Datenmigration.

## Implementiert

- `TUI.py`: explizite Projektpfade; alle Wrangler-Kommandos sind `npx wrangler` im absoluten `image-worker/`-Verzeichnis. Die gemeinsame Prozessausführung behandelt stdout/stderr, Exitcodes, Umgebungsvariablen, Timeout und Abbruch.
- TUI-Pull-Requests: `gh`-Übersicht, Status/Review/Checks/Dateien/Browseransicht sowie PR-Erstellung mit sauberem Arbeitsbaum, Branch-/Commit-/Remote-Prüfung, Zielstandard `develop`, Bestätigungsdialog und normalem `git push -u` nur nach ausdrücklicher Bestätigung. Kein Force-Push, automatischer Branchwechsel oder automatischer Merge. Der Headless-CLI-Weg pusht nie und verlangt einen exakt synchronen Remote-Branch.
- TUI-Neon: Neon-eigene Branch-Liste, Konto-/CLI-Status, sichere Connection-String-Anzeige und optionaler `psql`-Zugriff aus `DATABASE_URL`. Die SQL-Konsole ist auf lesende Queries begrenzt, mit read-only Transaction, Ergebnislimit und Timeout; es gibt keine automatische Migration oder destruktive SQL-Ausführung.
- TUI-Capacitor: Statusübersicht, Web-Build, Android-Sync, Projekt öffnen, ADB-Geräte, Installieren und Debug-Build. Der Build nutzt `npm run android:debug` und meldet Erfolg nur nach Prüfung einer nichtleeren ZIP/APK-Datei.
- Registrierungsfreigabe: Worker-API `GET/POST /registration-requests`; Benutzer stellen mit ihrem Firebase-ID-Token eine Anfrage. Die opaque Review-ID wird getrennt von `registrationRequestOwners/{uid}` gehalten, und die Admin-Liste gibt keine Firebase-UID aus. Akzeptieren/Ablehnen und E-Mail-Retry sind Worker-seitig admin-autorisiert; der Admin-Profilrevision wird beim Status-Commit per Compare-and-swap geprüft. Akzeptieren legt nur ein normales `role: "user"`-Profil an und prüft das Firebase-Konto erneut. Ablehnung löscht weder Firebase-Konto noch Benutzerdateien.
- Entscheidungs-E-Mails verwenden die vorhandene GitHub-E-Mail-Archivpipeline mit stabiler Idempotenz-ID. Worker-Status `queued` bedeutet, dass der Auftrag archiviert/eingereiht wurde, nicht, dass die Zustellung im Posteingang bestätigt ist.
- Social Icons/Favicons: feste Plattform-Favicon-Origins und deterministische Fallback-Marken; Website-Favicons laufen über den authentifizierten Worker `GET /social-favicon?hostname=…`, inklusive Public-DNS-Prüfung, Redirect-Verbot, MIME-/Signaturprüfung, Größenlimit und Cache.
- Social-Profilbilder: GitHub ist die einzige derzeit aktiv synchronisierte Plattform. Die Profilseite zeigt Vorschau und verlangt explizite Bestätigung; der Import verwendet die bestehende Medien-Upload- und Referenz-/Löschpipeline.
- Die vollständige Plattformbewertung steht in [`SOCIAL-PROFILE-IMAGE-CAPABILITIES.md`](SOCIAL-PROFILE-IMAGE-CAPABILITIES.md).

## Daten, APIs und Infrastruktur

- Neue logische Dokumente im bestehenden Portal-Store: `registrationRequests/{randomUUID}` und private `registrationRequestOwners/{firebaseUid}`. Es wurden **keine SQL-Migrationen, Datenbanktabellen oder Firebase-Regeländerungen** eingeführt.
- Neue Worker-Endpunkte: `GET/POST /registration-requests` und authentifiziertes `GET /social-favicon`. Der generische Datenbankzugriff darf Registrierungsanfragen und Owner-Zuordnungen nicht lesen.
- Entscheidungs-E-Mail: Worker schreibt mit bestehendem `GITHUB_TOKEN` in die vorhandene E-Mail-Archivpipeline; stabiler Dateipfad verhindert doppelte Archivaufträge bei Wiederholungen. Downstream-Zustellung und Bounce-Verarbeitung sind nicht über diesen Worker bestätigt.
- Freigabe-Prüfung benötigt `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON` mit Google Identity Toolkit `accounts:lookup`-Berechtigung und ggf. passende Worker-Origin-/CORS-Konfiguration. Optional `PORTAL_URL`; bestehendes `GITHUB_TOKEN` muss den E-Mail-Archiv-Workflow erreichen.
- Favicons benötigen keine Plattform-API-Schlüssel. Der Worker fragt Cloudflare DNS-over-HTTPS nach A/AAAA auf; die Hostnamenauflösung und der spätere HTTPS-Aufruf sind technisch getrennte DNS-Auflösungen, daher bleibt ein theoretisches DNS-Rebinding-Risiko. Bei DNS- oder Favicon-Fehlern wird der feste Icon-Fallback verwendet.
- TUI benötigt separat installierbares Textual (`requirements-tui.txt`). Für Neon-SQL: lokale `DATABASE_URL` und `psql`. Für PRs: angemeldetes `gh`; für Wrangler: Cloudflare-Login; für Android: Java, Android SDK/Gradle-Wrapper und optional ADB.

## Verifikation

- `npm test`: 252 Tests bestanden.
- `npm --prefix image-worker test`: 191 Tests bestanden.
- `python3 -B test/test_tui.py`: 15 Tests bestanden; `python3 -B -m py_compile TUI.py` bestanden.
- `npm run build`: erfolgreich; `git diff --check`: erfolgreich.
- Die TUI wurde in dieser Umgebung **nicht interaktiv gestartet**, da das optionale Python-Paket `textual` nicht installiert ist. Die Test-Suite verwendet Textual-Mocks.
- Keine Live-PR-Erstellung, Wrangler-Authentifizierung, Neon-Datenbankabfrage oder Worker-/E-Mail-Deployment durchgeführt.
- Kein Android-Gerät war verbunden; weder nativer Login noch Android-Debug-APK wurde hier ausgeführt oder gerätegetestet.

## Noch offen / blockiert

- Native GitHub-TOTP-MFA bleibt unvollständig: das installierte Capacitor-Firebase-Plugin propagiert den nativen MFA-Resolver nicht an JavaScript; der Web-MFA-Flow ersetzt native `MultiFactorResolver`-Unterstützung nicht. Keine MFA-Umgehung vorgenommen.
- Persistente Offline-Medienuploads und Wiederaufnahme nach App-Neustart sind nicht vollständig implementiert. Die vorherige Queue-Härtung allein bestätigt keine erfolgreiche lokale Medien-Wiederherstellung.
- Vollständige Parität zwischen allen fachlichen Benachrichtigungskategorien und unabhängig konfigurierbaren E-Mail-/Push-Kanälen bleibt offen.
- Social-Profilbilder der anderen 14 Plattformen sind nicht implementiert; Threads erfordert den dokumentierten Meta-Token, beide Scopes und zugelassenen Zugriff. Es werden keine Profile gescrapt.
- Automatisches Nachfassen beim Downstream-E-Mail-Versand (GitHub-Action/SMTP/Bounces) und bestätigte Inbox-Zustellung können nicht vom Worker-Archivstatus abgeleitet werden. Der Retry deckt Archiv-/Queuefehler ab, nicht den unabhängigen SMTP-Status nach erfolgreichem Archivieren.
- Tatsächlicher Android-Build/Install, App-ID, Firebase-`google-services.json`, SDK-Lizenzen und Berechtigungen müssen lokal geprüft werden. Keine Signierung oder Datei wurde automatisch erzeugt.

## Deployment-Schritte

1. `image-worker`-Änderungen samt `registration-requests.js` und `social-favicon.js` in die konfigurierte Cloudflare-Worker-Umgebung deployen.
2. `FIREBASE_PROJECT_ID`, Auth-Lookup-fähiges `FIREBASE_SERVICE_ACCOUNT_JSON`, E-Mail-Archiv-`GITHUB_TOKEN` und gegebenenfalls `PORTAL_URL` als Worker-Secrets/Variables konfigurieren; keine Werte in Git eintragen.
3. E-Mail-Archiv-Workflow prüfen: Ein archivierter Auftrag muss vom bestehenden Downstream tatsächlich verarbeitet werden; `queued` ist keine Zustellbestätigung.
4. Frontend separat bauen und deployen, nachdem der Worker erreichbar ist; Admin-/Registrierungs-UI und Social-Favicon-Endpunkt müssen zusammen ausgerollt werden.
5. Für die lokale TUI zunächst Textual installieren, `gh auth login`, Wrangler-Login sowie optional `NEON_PROJECT_ID`/`DATABASE_URL` konfigurieren. Eine Debug-APK wird lokal über den Capacitor-Tab erzeugt; dies ist kein Release-/Produktionsdeployment.