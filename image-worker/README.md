# HüttenPortal Worker

## KI-Grafikbelohnungen

Admins können über den Firebase-authentifizierten Endpunkt `/ai/achievement-art` ein App-Zeichen oder ein Avatar-Element für eine Auszeichnung entwerfen lassen. Der Worker validiert die Antwort als begrenzte SVG-Pfadgrafik, bevor sie als Auszeichnungsbelohnung gespeichert wird; Mitglieder können das Motiv erst nach dem Erhalt der Auszeichnung im Avatar beziehungsweise in ihrer Hüttenmotiv-Auswahl verwenden. Die Erstellung verwendet das bereits serverseitig konfigurierte `GEMINI_API_KEY` und ist ausschließlich für Admins freigegeben.

Alle neuen Medien-Uploads jeder Kategorie werden über die S3-kompatible API in den privaten Backblaze-B2-Bucket geschrieben – einschließlich Profil-, Blog-, Gutschein-, Auszeichnungs- und statischer Bilder sowie Chat-, Galerie- und Eventdateien und Videos. Bereits registrierte Dateien können laut Metadaten weiterhin in Neon Object Storage liegen; historische Dateien werden nicht automatisch migriert. Die [B2-Einrichtungsanleitung](../DOCUMENTATION/BACKBLAZE-SETUP.md) beschreibt Bucket, Rechte, Secrets und Schema; der vollständige Rollout steht unter [Medienablage](MEDIA-STORAGE.md). Die aktuelle `wrangler.toml` setzt `MEDIA_STORAGE_ENABLED = "true"`; dies bestätigt nicht den Zustand eines bereits deployten Workers oder dessen Secrets. Historische Dateien können nur mit einem passenden GitHub-Legacy-Eintrag zurückfallen. Der private GitHub-Fotospeicher wird erst nach abgeschlossener Inventur und Verifikation entbehrlich; alte ImgBB-Referenzen werden nicht automatisch migriert. E-Mail-Aufträge werden getrennt im privaten Repository `MasterX185/huette-dangstetten-email` archiviert. GitHub Actions versendet sie dort per SMTP. Einladungstermine werden über die Google Calendar API in den gemeinsamen Hüttenfest-Kalender geschrieben. Zugangsdaten bleiben serverseitig im Worker bzw. in GitHub Actions.

## Einrichtung

```bash
cd image-worker
npm install
npx wrangler login
npx wrangler secret put DATABASE_URL
openssl rand -hex 32 | npx wrangler secret put RATE_LIMIT_HASH_SECRET
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put GITHUB_PHOTOS_TOKEN
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put GIPHY_API_KEY
npx wrangler secret put RECAPTCHA_SECRET_KEY
openssl rand -hex 32 | npx wrangler secret put MEDIA_SIGNING_SECRET
```

Vor dem Deployment mit dem aktuellen Rate-Limit-Code muss `migrations/0013_worker_rate_limits.sql` über den freigegebenen Migrationsprozess auf genau der Neon-Datenbank ausgeführt sein, auf die `DATABASE_URL` zeigt. `RATE_LIMIT_HASH_SECRET` muss ein eigener zufälliger Wert mit mindestens 32 Zeichen sein und ausschließlich als Cloudflare-Secret gespeichert werden. Fehlt das Secret, die Tabelle oder die Neon-Verbindung, antworten Worker-Endpunkte absichtlich mit HTTP 503. Bei einem bereits erfolgten Deployment zuerst Migration und Secret ergänzen und anschließend den Worker erneut deployen:

Für die Admin-Funktion zum Löschen gemeldeter Chatnachrichten muss zusätzlich `migrations/0014_chat_message_moderation.sql` über den freigegebenen Migrationsprozess auf derselben Neon-Datenbank ausgeführt sein. Die Migration ergänzt einen Nachrichtenbezug im Meldungs-Audit; Nachricht und Audit werden bei einer Löschung gemeinsam geschrieben.

Für die Galerie-Paginierung muss außerdem `migrations/0015_gallery_page_index.sql` auf derselben Neon-Datenbank angewendet werden. Die Migration legt einen partiellen Sortierindex für Galeriefotos mit `createdAt` an.

```bash
npx wrangler deploy
```

Lege das Foto-Repository als **privates** GitHub-Repository an. `GITHUB_PHOTOS_TOKEN` ist ein Fine-grained Personal Access Token, das ausschließlich auf dieses Foto-Repository beschränkt ist und dort `Contents: Read and write` besitzt; diese Berechtigung erlaubt auch das Erstellen und Verwalten des Medien-Releases. `GITHUB_TOKEN` bleibt separat für `MasterX185/huette-dangstetten-email` mit `Contents: Read and write` sowie `Variables: Read and write`. `FIREBASE_SERVICE_ACCOUNT_JSON` ist der komplette JSON-Inhalt eines Firebase-Service-Accounts. Niemals Secrets committen oder in `wrangler.toml` eintragen.

## Medienablage aktivieren

Neon Object Storage und der private Backblaze-B2-Bucket verwenden getrennte S3-Credentials. Alle neuen Uploads gehen nach B2; Neon Object Storage bleibt für bereits dort registrierte Medien relevant. Für die B2-Grundkonfiguration folge der [Schritt-für-Schritt-Anleitung](../DOCUMENTATION/BACKBLAZE-SETUP.md). Setze Zugangsdaten ausschließlich als Worker-Secrets:

```bash
npx wrangler secret put AWS_ACCESS_KEY_ID
npx wrangler secret put AWS_SECRET_ACCESS_KEY
npx wrangler secret put AWS_ENDPOINT_URL_S3
npx wrangler secret put AWS_REGION
npx wrangler secret put B2_KEY_ID
npx wrangler secret put B2_APPLICATION_KEY
npx wrangler secret put B2_ENDPOINT_URL_S3
npx wrangler secret put B2_REGION
npx wrangler secret put B2_BUCKET_NAME
```

Als B2-Beispielwerte dienen Endpoint `https://s3.eu-central-003.backblazeb2.com` und Region `eu-central-003`; verwende die konkreten Werte deiner B2-Bucket-Konfiguration. B2-CORS-Regeln sind nicht erforderlich, da der Browser die Dateien ausschließlich über den Worker lädt. Vor dem Deployment müssen Neon-/B2-Secrets und das Datenbankschema geprüft sein; Schema, Rollout und sichere GitHub-Migration sind in [MEDIA-STORAGE.md](MEDIA-STORAGE.md) beschrieben.

Für die Kalender-Synchronisierung die Google Calendar API im zugehörigen Google-Cloud-Projekt aktivieren und den gemeinsamen Kalender für die `client_email` aus `FIREBASE_SERVICE_ACCOUNT_JSON` mit der Berechtigung **Änderungen an Terminen vornehmen** freigeben. `GOOGLE_CALENDAR_ID` in `wrangler.toml` muss auf genau diesen Kalender zeigen. Der Worker fordert den Scope `calendar.events` serverseitig an; der private Schlüssel bleibt als Worker-Secret gespeichert. Start- und optionale Endzeit werden in `Europe/Zurich` umgerechnet; die Endzeit muss am selben Tag nach der Startzeit liegen. `location` wird als Google-Calendar-Ort und iCalendar-`LOCATION` ausgegeben. Bestehende Termine ohne Endzeit behalten die bisherige Standarddauer von vier Stunden; Ganztagstermine bleiben ganztägig. Derselbe authentifizierte Endpunkt legt Termine an, aktualisiert sie idempotent anhand der Portal-ID und löscht sie im gemeinsamen Google Kalender.

Neue Portal-Einladungen speichern die Empfänger als Firebase-UIDs. Der Neon-Worker erlaubt das Lesen nur Admins und den jeweils eingeladenen Mitgliedern; die Portal-Monatsansicht verwendet diese geschützten Einladungen statt einer öffentlichen Google-Kalender-Einbettung. Der Worker markiert synchronisierte Google-Termine als privat. Prüfe zusätzlich in den Google-Kalendereinstellungen, dass der Kalender nicht öffentlich freigegeben ist; diese externe Freigabe und bereits vorhandene Termine werden durch den Code nicht automatisch umgestellt.

Über **Kalender abonnieren** erstellt der Worker einen persönlichen iCalendar-Feed. Mitglieder erhalten nur Termine, zu denen sie eingeladen sind; Admins erhalten alle Termine. Der zufällige Abo-Schlüssel wird nur als Hash in der Neon-Collection `calendarFeedTokens` gespeichert und ausschließlich vom Feed-Endpunkt geprüft. Einen verlorenen oder weitergegebenen Link kann der Nutzer durch Erstellen eines neuen Links sofort widerrufen. Der Link selbst ist ein Geheimnis und darf nicht weitergegeben werden.

Der produktive Worker ist unter `https://huettenportal-image-worker.j-s-schulze.workers.dev` erreichbar. Der authentifizierte Endpunkt `/database` stellt den Browserzugriff auf Neon bereit; Firebase-ID-Tokens werden vor jeder Abfrage und jedem Schreibvorgang geprüft. Die App verwendet `/upload` für Bilder, `/media-upload` für Videos und Dateien, `/media-url` zum Erzeugen kurzlebiger signierter Abruf-URLs und `/media/...` zum Abrufen und Löschen von Release-Assets. `/photo/...` liefert bestehende Bilder aus; `/notify` verarbeitet FCM-Push und archivierte E-Mail-Aufträge, einschließlich neuer allgemeiner Kalendertermine, `/email-settings` steuert den nur Admins zugänglichen globalen Versand-Schalter, `/newsletter` nimmt ausschließlich authentifizierte Admin-Aufträge entgegen und `/member-email` archiviert eine Admin-Direktnachricht an genau ein Mitglied anhand seiner UID und der im Portalprofil gespeicherten E-Mail-Adresse. Diese Direktnachrichten hängen nicht von den persönlichen Newsletter- oder E-Mail-Benachrichtigungseinstellungen ab; der globale E-Mail-Schalter bleibt Voraussetzung. `/calendar-events` synchronisiert Admin-Einladungen mit Google Kalender und löscht deren Termine beim Entfernen einer Einladung, `/calendar-feed-link` erstellt authentifizierte persönliche Abo-Links und `/calendar-feed` liefert den dazugehörigen zugriffsbeschränkten iCalendar-Feed. `/recaptcha/verify-registration` prüft die reCAPTCHA-v3-Token der Registrierung serverseitig. Bilder sind bis 10 MB erlaubt, Videos bis 50 MB und sonstige Dateien bis 25 MB. Der Worker streamt Dateien zum privaten GitHub-Release und von dort zurück; bekannte Videoformate unterstützen Byte-Range-Abrufe, andere Dateitypen erhalten `application/octet-stream`, `nosniff` und `Content-Disposition: attachment`. Für signierte Abrufe wird `MEDIA_SIGNING_SECRET` benötigt; der Browser erhält nie das GitHub-Token oder direkten Zugriff auf private Release-Assets. Gelöschte Release-Assets verschwinden aus dem Release, ohne die Git-Dateihistorie zu vergrößern. Push wird unabhängig vom E-Mail-Versand verarbeitet; der Profil-Button **Test-Push** sendet einen echten FCM-Test ohne E-Mail. Der E-Mail-Schalter steuert die GitHub Actions Repository Variable `EMAIL_ENABLED`; fehlt sie, bleibt der E-Mail-Versand aus Sicherheitsgründen deaktiviert.

Empfängeradressen und Namen stehen im Frontmatter der archivierten Markdown-Datei. `category` und `notification_type` unterscheiden unter anderem Blogbeiträge (`blog`), Chatnachrichten (`chat`), Einladungen (`invitations`), allgemeine Kalendertermine (`calendarEvents`) und individuelle Admin-Direktnachrichten (`adminDirectMessage`); das Mail-Repository muss deshalb privat bleiben. Direktnachrichten werden ausschließlich an eine im Worker anhand der Mitglieder-UID aufgelöste Profiladresse archiviert; der Versand im Mail-Repository verlangt dafür genau einen ausdrücklich im Frontmatter eingetragenen Empfänger. Bei Einladungen werden nur ausgewählte Empfänger archiviert und angeschrieben; dieselben Adressen bestimmen weiterhin den Zugriff auf die Einladung im Portal. Kalendernachrichten werden nur für Mitglieder erstellt, die den Termin sehen dürfen und deren Benachrichtigungseinstellungen den jeweiligen Versandkanal erlauben.

Der Worker akzeptiert Firebase-ID-Tokens und verwendet Firebase Authentication weiterhin als Identitätsanbieter. App-Daten einschließlich Nutzerrollen und Chatnachrichten liegen in Neon; `/database` prüft Berechtigungen in `src/portal-policy.js`, bevor der Worker Abfragen oder atomare Schreibvorgänge ausführt. Firebase Realtime Database wird nur für Live-Presence und Tippstatus genutzt, FCM für Push. Profil-, Chat- und Albumuploads sind für angemeldete Nutzer erlaubt; Blog- und Auszeichnungsbild-Uploads sowie globale E-Mail-Einstellungen sind Admins vorbehalten. Neue Profilbilder, Profilvideos und Auszeichnungs-Thumbnails werden wie alle anderen neuen Medien in B2 gespeichert. Bereits registrierte Medien können weiterhin in Neon liegen; ihr Provider wird anhand der Metadaten gelesen. Albummedien erscheinen sofort für alle angemeldeten Mitglieder. Nur die hochladende Person oder ein Admin kann ein Albummedium löschen. Vorhandene ImgBB-Bilder werden nicht automatisch verschoben und bleiben bis zum erneuten Hochladen bei ImgBB. Der globale Schalter pausiert neue E-Mail-Aufträge, bricht aber keine bereits laufenden E-Mail-Versände ab und verändert keine In-App-Inhalte.

`GEMINI_API_KEY` ist ausschließlich ein Cloudflare-Worker-Secret und wird für den authentifizierten Endpunkt `/ai/chat` benötigt. Der Worker verwendet `gemini-3.5-flash-lite` mit einer serverseitigen Anfragegrenze von 25 Sekunden. Der Assistent nutzt passende, begrenzte Hilfe- und Wiki-Auszüge; bei Statistikfragen validiert der Worker persönliche Kennzahlen, anonyme Portal-Gesamtsummen und optional eine nur für Admins erlaubte Top-5-Mitgliederliste. Der Assistent liefert Antworten und erlaubte Aktionsvorschläge, führt aber selbst keine Datenänderungen aus. Der Browser zeigt jede Aktion in einem eigenen Bestätigungsfenster an und schreibt sie anschließend über die authentifizierte Neon-API; `src/portal-policy.js` prüft die Berechtigungen. Admins übermitteln für Lagerfragen den aktuellen Getränkekatalog und Zutatenbestand; der Worker verwendet diese Daten nur als Antwortkontext und weist Schreibaktionen weiterhin getrennt zur Bestätigung aus. Eine Nutzerpräferenz `assistantChatContextEnabled` muss ausdrücklich aktiviert sein, damit höchstens die letzten 12 Textnachrichten des aktuell ausgewählten und für den Nutzer zugänglichen Chatraums sowie zugängliche Einladungen an Gemini übermittelt werden. Ist die Präferenz nicht aktiv, ignoriert der Worker mitgesendeten Chat-Kontext.

## GIF- und Sticker-Suche mit GIPHY

Erstelle oder melde dich im [GIPHY Developer Dashboard](https://developers.giphy.com/dashboard/) an, lege dort eine App für die GIPHY API an und kopiere den zugehörigen API-Schlüssel. Hinterlege ihn interaktiv im Verzeichnis `image-worker` als Cloudflare-Secret und deploye anschließend den Worker:

```bash
cd image-worker
npx wrangler secret put GIPHY_API_KEY
npx wrangler deploy
```

Der Schlüssel gehört niemals in Frontend-Code, `wrangler.toml`, Git oder Support-Logs. Die authentifizierte Route `/chat-gifs` nutzt den Schlüssel serverseitig; sie fordert maximal 24 Inhalte mit G-Rating an, prüft Medienhosts und cached Providerantworten pro Worker-Instanz fünf Minuten. Das persistente Worker-Limit von 80 Suchanfragen pro Stunde gilt gemeinsam für alle Nutzer und schützt damit den GIPHY-API-Key vor dem Beta-Limit von 100 API-Aufrufen pro Stunde. GIPHY kann Limits, Freigaben und Nutzungsbedingungen ändern; kostenlose Nutzung ist nicht als dauerhaft garantiert oder unbegrenzt zu verstehen. Eine HTTP-429-Antwort bedeutet, dass die App später erneut suchen sollte.

Web-Push verwendet den Service Worker `firebase-messaging-sw.js` und den öffentlichen VAPID-Schlüssel aus den Firebase-Projekteinstellungen; Nutzer müssen Push im Browser erlauben und im Profil aktivieren. Native Android-Pushs verwenden dagegen Capacitor `@capacitor/push-notifications` und FCM-Tokens aus `users/{uid}.pushTokens` — keine VAPID-Konfiguration. Der Worker sendet beide Varianten über FCM HTTP v1 mit `FIREBASE_SERVICE_ACCOUNT_JSON`; `FIREBASE_PROJECT_ID` und `FIREBASE_DATABASE_URL` sind in `wrangler.toml` konfiguriert. Für eingehende Sprach- und Videoanrufe prüft der Worker die noch aktive RTDB-Einladung und sendet ausschließlich Push (kein E-Mail-Auftrag); die FCM-Ablaufzeit entspricht der verbleibenden Anrufzeit (höchstens 45 Sekunden), und abgelaufene Einladungen werden nicht zugestellt oder offline nachgesendet. Der Firebase-Service-Account muss zum konfigurierten Firebase-Projekt gehören sowie FCM-Sendeberechtigung und Leseberechtigung auf die Realtime Database besitzen; das RTDB-OAuth-Token wird mit den Scopes `firebase.database` und `userinfo.email` erstellt. Ein RTDB-HTTP-403 weist auf fehlende Leseberechtigung hin; bei HTTP-401 müssen `project_id` im `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_PROJECT_ID` und das Projekt in `FIREBASE_DATABASE_URL` übereinstimmen. Änderungen am Worker müssen mit `npx wrangler deploy` veröffentlicht werden. Ungültige Tokens werden aus dem jeweiligen Nutzerprofil entfernt. Bei Android müssen die Firebase-App mit Paket-ID `de.huette.dangstetten.portal` und `android/app/google-services.json` eingerichtet sein. Push-Zustellung setzt eine Internetverbindung des empfangenden Geräts voraus.

Für den Versand müssen im Mail-Repository die GitHub Actions Secrets `SMTP_SERVER`, `SMTP_PORT`, `SMTP_USER` und `SMTP_PASSWORD` gesetzt sein. `RECIPIENTS` wird nur als Fallback für Archivdateien ohne eigene Empfängerliste benötigt.

Der reCAPTCHA-Website-Schlüssel ist öffentlich und wird vom Web-Frontend verwendet. Der dazugehörige geheime Schlüssel muss als Cloudflare-Worker-Secret `RECAPTCHA_SECRET_KEY` gesetzt werden (`npx wrangler secret put RECAPTCHA_SECRET_KEY`); er darf weder in `wrangler.toml` noch im Frontend stehen. Die Google-Prüfung akzeptiert nur die Aktion `register`, einen Score von mindestens 0,5 und den Hostnamen der aufrufenden Website.
