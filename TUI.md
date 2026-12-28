# HüttenPortal-Entwicklungs-TUI (`TUI.py`)

Interaktives, maus- und tastaturbedienbares Terminal-Werkzeug für Git, GitHub, Wrangler, Neon und Capacitor. Die TUI wird aus ihrem Projektpfad gestartet; normale Befehle laufen im Repository-Stamm. **Jeder Wrangler-Aufruf wird als `npx wrangler …` mit absolut gesetztem Arbeitsverzeichnis `image-worker/` ausgeführt.**

### Voraussetzungen

- Python 3.10+ und Textual: `python3 -m pip install --user -r requirements-tui.txt`
- Node.js/npm und Projektabhängigkeiten (`npm install`), `git`
- Für PRs: installierte GitHub CLI `gh` und Anmeldung über `gh auth login`
- Für Wrangler: `npx` und Cloudflare-Anmeldung; die TUI prüft `image-worker/wrangler.toml`
- Optional: Neon CLI `neon` (empfohlen), `psql` plus `DATABASE_URL` für SQL, Java/Android SDK/ADB für Android
- Für den Junie-Hook optional `JUNIE_CMD`; für Copilot `copilot`

### Start und allgemeine Bedienung

```bash
python3 TUI.py
```

- `q`: beenden, `r`: Status aktualisieren, `l`: Konsole leeren.
- Die Konsole zeigt den tatsächlich gestarteten Befehl und das Arbeitsverzeichnis; Zeitlimits und „Laufenden Befehl abbrechen“ gelten für aktive Befehle.
- Es werden keine Shell-Strings zusammengesetzt. Geheimnisse gehören in die Prozessumgebung, niemals in TUI-Eingabefelder oder Befehlszeilen.

### Wrangler

`Dev`, `Deploy`, `Tail`, Explorer-Aufrufe und Headless-Wrangler-Befehle werden auf `npx wrangler` normalisiert. Das absolute Worker-Verzeichnis wird im Wrangler-Tab angezeigt; fehlt Verzeichnis oder Konfiguration, bricht die TUI mit einer konkreten Fehlermeldung ab und fällt **nicht** auf das Repository-Stammverzeichnis zurück. `Deploy` erfordert eine Bestätigung. Cloudflare-Login erfolgt außerhalb der TUI, zum Beispiel mit `cd image-worker && npx wrangler login`.

### GitHub Pull Requests

- Die TUI ermittelt `owner/repository` zuerst aus `git remote get-url origin` und verwendet diesen Wert explizit mit `gh --repo`; falls `origin` fehlt, versucht sie die authentifizierte `gh repo view`-Erkennung. „PRs aktualisieren“ zeigt standardmäßig offene PRs; Statusfilter unterstützen geschlossen, gemergt und alle. Die GitHub-CLI paginiert bis zu 1.000 Ergebnisse und liefert Nummer, Titel, Branches, Autor, Erstell-/Änderungsdatum, Checks, Review/Merge-Status und URL.
- PR-Auswahl lädt Beschreibung und geänderte Dateien; die Browseraktion verwendet die ermittelte Repository-Referenz. „Diagnose“ zeigt Remote/Repository, aktuellen Branch, CLI-Anmeldung, API-Erreichbarkeit, PR-Abfrage/Berechtigung und Trefferanzahl ohne Tokens.
- Die TUI nutzt die vorhandene sichere `gh`-Anmeldung (`gh auth status`); sie fordert keine Tokens an und speichert sie nicht. Fehlende Anmeldung, API-/Berechtigungsfehler und leere Listen werden getrennt angezeigt. Ein leeres Ergebnis beweist nicht, dass die GitHub-API nicht erreichbar ist.
- Die TUI erkennt den lokalen aktuellen Branch; `develop` ist das Standardziel, wenn der Branch vorhanden ist. Andernfalls muss ein Ziel ausdrücklich ausgewählt werden. Vor dem Erstellen prüft sie einen sauberen Arbeitsbaum, lokale Branch-Refs, Commits gegenüber dem Ziel, Repository und Remote-Branch/Commit.
- Fehlt der Quellbranch auf `origin` oder unterscheidet sich sein Commit vom lokalen Stand, wird **erst nach ausdrücklicher Bestätigung** ein normales `git push -u` ausgeführt, danach wird der PR erstellt. Es gibt keinen Force-Push, automatischen Branchwechsel oder automatischen Merge. Der Headless-CLI-Weg pusht nie und verlangt einen bereits exakt synchronen Remote-Branch.
- Erstellen, Merge, Ready-Status, Checks, Dateiliste und Browseransicht benötigen eine gültige `gh`-Anmeldung. Erstellen nutzt dieselbe explizite Repository-Angabe; ein PR gilt erst nach erfolgreichem `gh pr create` als erstellt.

### Neon

- Das Neon-Tab zeigt CLI-/Konto-Status, Branches, Branch-Erstellung und einen Connection-String-Modus ohne Secrets (`neon` CLI erforderlich).
- Dashboard/SQL nutzen ausschließlich `DATABASE_URL` aus der TUI-Prozessumgebung und optional `psql`; die Verbindungsdaten werden nicht als Argument oder in der Konsole ausgegeben.
- Die SQL-Konsole nimmt nur `SELECT`, `SHOW` und `EXPLAIN` ohne `ANALYZE` an, führt in einer schreibgeschützten Transaktion aus, begrenzt `SELECT`-Ergebnisse auf 200 Zeilen und setzt ein 10-Sekunden-Statement-Limit. Schreibende SQL-Migrationen, Datenänderungen und Branch-Löschung sind absichtlich nicht verfügbar.
- Projekt-ID optional über `NEON_PROJECT_ID`. Branch-Anlegen erzeugt Neon-Ressourcen und kann Quota/Storage des Neon-Projekts beanspruchen; die TUI führt es nur nach Bestätigung aus.

### Capacitor und Debug-APK

- Der Capacitor-Tab zeigt App-ID/Version, installierte Capacitor-Version, Android-/Web-Buildstatus, Java, Gradle-Wrapper, Android-SDK/ADB-Konfiguration und den APK-Pfad, soweit lokal erkennbar.
- Aktionen: Web-Build, `npx cap sync android`, Android-Projekt öffnen, ADB-Geräte anzeigen, Debug-APK bauen, APK installieren und Ausgabeordner öffnen.
- „Debug-APK bauen“ startet ausschließlich das bestehende `npm run android:debug`-Skript. Es führt Web-Build → Capacitor-Sync → `android/gradlew assembleDebug` aus und meldet Erfolg nur, wenn `android/app/build/outputs/apk/debug/app-debug.apk` tatsächlich vorhanden und nicht leer ist.
- Es werden weder Release-Signaturen noch `google-services.json` erzeugt oder überschrieben. Ein fehlendes SDK, Java, Gradle-Wrapper, Android Studio oder ADB wird als lokaler Konfigurationsfehler angezeigt.

### Registrierungsfreigabe und E-Mails

- Firebase-Registrierungen werden über den authentifizierten Worker als `registrationRequests` gespeichert; eine private `registrationRequestOwners`-Zuordnung verhindert Duplikate, ohne Firebase-UIDs an die Admin-Liste zu senden.
- Admins sehen „Neue Benutzer“ und können akzeptieren/ablehnen. Die Freigabe erzeugt serverseitig ein normales Mitgliederprofil, prüft das Firebase-Konto erneut und protokolliert Akteur/Zeit/Entscheidung.
- Entscheidungen werden über die vorhandene E-Mail-Archivpipeline in `MasterX185/huette-dangstetten-email` eingereiht. „queued“ bedeutet **in die Pipeline eingereiht**, nicht Zustellung im Posteingang. Fehlgeschlagene E-Mails können über dieselbe idempotente Request-ID erneut eingereiht werden.
- Worker-Deployment benötigt `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON` mit Auth-User-Lookup-Berechtigung sowie das bestehende `GITHUB_TOKEN` für das E-Mail-Archiv; optional `PORTAL_URL`. Kein Produktions-Deployment wird durch die TUI automatisch ausgeführt.

### Profilbilder und Website-Favicons

- GitHub-Avatar-Metadaten werden über die öffentliche GitHub-REST-Users-API angefragt (ohne Nutzertoken, maximal zehn neue Abfragen pro Seitenlauf, 24-Stunden-Cache); nur `avatars.githubusercontent.com` wird verwendet.
- Website-Favicons laufen über den authentifizierten Worker-Proxy. Er prüft Hostname und öffentliche DNS-A/AAAA-Antworten, folgt keinen Redirects, akzeptiert nur Bild-MIME/Signaturen bis 256 KiB und cached Treffer/Fehlschläge.
- Andere Social-Profilbilder werden nicht behauptet oder durch Scraping beschafft. Siehe [`DOCUMENTATION/SOCIAL-PROFILE-IMAGE-CAPABILITIES.md`](DOCUMENTATION/SOCIAL-PROFILE-IMAGE-CAPABILITIES.md).

### Bekannte Grenzen

- Die TUI benötigt das separate Python-Paket `textual`; es ist nicht Teil der npm-Abhängigkeiten. Ohne Installation kann `TUI.py` nicht interaktiv starten.
- PR-/GitHub-Funktionen wurden in Tests mit gemockten CLI-Prozessen validiert; in der Entwicklungsumgebung war keine Live-GitHub-Abfrage/PR-Erstellung verifiziert. Die GitHub-CLI `gh` muss installiert und angemeldet sein; private Repository-Berechtigungen richten sich nach dem verwendeten GitHub-Konto.
- Der aktuelle Datenbankzugang der App verwendet Worker/Neon-Firestore-Kompatibilität. SQL-Funktionen brauchen eine separat bereitgestellte `DATABASE_URL` und `psql`; in diesem Repository ist keine SQL-Migrationstabelle als Schemaquelle festgelegt.
- TUI-Tests verwenden gemockte Prozessaufrufe; GitHub-PR-Erstellung, Cloudflare-Login, Live-Neon-Zugriff und tatsächlicher Android-Build benötigen die jeweilige lokale Anmeldung/Infrastruktur und wurden hier nicht gegen Produktivdienste ausgeführt.

