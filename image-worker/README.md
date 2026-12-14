# HüttenPortal Worker

Der Worker speichert Profil-, Chat-, Blog- und Albumfotos im privaten Repository `MasterX185/huette-dangstetten-fotos`. Videos und sonstige Dateien werden als Assets eines privaten GitHub-Releases im selben Repository gespeichert. Sie werden nicht in die Git-Dateihistorie aufgenommen. E-Mail-Aufträge werden getrennt im privaten Repository `MasterX185/huette-dangstetten-email` archiviert. GitHub Actions versendet sie dort per SMTP. Einladungstermine werden über die Google Calendar API in den gemeinsamen Hüttenfest-Kalender geschrieben. Zugangsdaten bleiben serverseitig im Worker bzw. in GitHub Actions.

## Einrichtung

```bash
cd image-worker
npm install
npx wrangler login
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put GITHUB_PHOTOS_TOKEN
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put RECAPTCHA_SECRET_KEY
openssl rand -hex 32 | npx wrangler secret put MEDIA_SIGNING_SECRET
npx wrangler deploy
```

Lege das Foto-Repository als **privates** GitHub-Repository an. `GITHUB_PHOTOS_TOKEN` ist ein Fine-grained Personal Access Token, das ausschließlich auf dieses Foto-Repository beschränkt ist und dort `Contents: Read and write` besitzt; diese Berechtigung erlaubt auch das Erstellen und Verwalten des Medien-Releases. `GITHUB_TOKEN` bleibt separat für `MasterX185/huette-dangstetten-email` mit `Contents: Read and write` sowie `Variables: Read and write`. `FIREBASE_SERVICE_ACCOUNT_JSON` ist der komplette JSON-Inhalt eines Firebase-Service-Accounts. Niemals Secrets committen oder in `wrangler.toml` eintragen.

Für die Kalender-Synchronisierung die Google Calendar API im zugehörigen Google-Cloud-Projekt aktivieren und den gemeinsamen Kalender für die `client_email` aus `FIREBASE_SERVICE_ACCOUNT_JSON` mit der Berechtigung **Änderungen an Terminen vornehmen** freigeben. `GOOGLE_CALENDAR_ID` in `wrangler.toml` muss auf genau diesen Kalender zeigen. Der Worker fordert den Scope `calendar.events` serverseitig an; der private Schlüssel bleibt als Worker-Secret gespeichert. Termine mit Uhrzeit werden in `Europe/Zurich` angelegt und erhalten standardmäßig eine Dauer von vier Stunden; Einladungen ohne Uhrzeit werden als Ganztagstermine eingetragen.

Der produktive Worker ist unter `https://huettenportal-image-worker.j-s-schulze.workers.dev` erreichbar. Die App verwendet `/upload` für Bilder, `/media-upload` für Videos und Dateien, `/media-url` zum Erzeugen kurzlebiger signierter Abruf-URLs und `/media/...` zum Abrufen und Löschen von Release-Assets. `/photo/...` liefert bestehende Bilder aus; `/notify` verarbeitet FCM-Push und archivierte E-Mail-Aufträge, `/email-settings` steuert den nur Admins zugänglichen globalen Versand-Schalter, `/newsletter` nimmt ausschließlich authentifizierte Admin-Aufträge entgegen und `/calendar-events` synchronisiert Admin-Einladungen mit Google Kalender. `/recaptcha/verify-registration` prüft die reCAPTCHA-v3-Token der Registrierung serverseitig. Bilder sind bis 10 MB erlaubt, Videos bis 50 MB und sonstige Dateien bis 25 MB. Der Worker streamt Dateien zum privaten GitHub-Release und von dort zurück; bekannte Videoformate unterstützen Byte-Range-Abrufe, andere Dateitypen erhalten `application/octet-stream`, `nosniff` und `Content-Disposition: attachment`. Für signierte Abrufe wird `MEDIA_SIGNING_SECRET` benötigt; der Browser erhält nie das GitHub-Token oder direkten Zugriff auf private Release-Assets. Gelöschte Release-Assets verschwinden aus dem Release, ohne die Git-Dateihistorie zu vergrößern. Push wird unabhängig vom E-Mail-Versand verarbeitet; der Profil-Button **Test-Push** sendet einen echten FCM-Test ohne E-Mail. Der E-Mail-Schalter steuert die GitHub Actions Repository Variable `EMAIL_ENABLED`; fehlt sie, bleibt der E-Mail-Versand aus Sicherheitsgründen deaktiviert.

Empfängeradressen und Namen stehen im Frontmatter der archivierten Markdown-Datei. `category` und `notification_type` unterscheiden unter anderem Blogbeiträge (`blog`), Chatnachrichten (`chat`) und Einladungen (`invitations`); das Mail-Repository muss deshalb privat bleiben. Bei Einladungen werden nur ausgewählte Empfänger archiviert und angeschrieben; dieselben Adressen bestimmen weiterhin den Zugriff auf die Einladung im Portal.

Der Worker akzeptiert Firebase-ID-Tokens. Für Blog- und Auszeichnungsbild-Uploads sowie globale E-Mail-Einstellungen prüft er `role == "admin"`; Profil-, Chat- und Albumuploads sind für angemeldete Nutzer erlaubt. Profilmedien können Bilder oder unterstützte Videos sein. Auszeichnungs-Thumbnails bleiben Bilder unter `/photo/achievement/...`. Albummedien erscheinen sofort für alle angemeldeten Mitglieder. Nur die hochladende Person oder ein Admin kann ein Albummedium löschen. Vorhandene ImgBB-Bilder werden nicht automatisch verschoben und bleiben bis zum erneuten Hochladen bei ImgBB. Der globale Schalter pausiert neue E-Mail-Aufträge, bricht aber keine bereits laufenden E-Mail-Versände ab und verändert keine In-App-Inhalte.

`GEMINI_API_KEY` ist ausschließlich ein Cloudflare-Worker-Secret und wird für den authentifizierten Endpunkt `/ai/chat` benötigt. Der Worker verwendet `gemini-3.5-flash-lite` mit einer serverseitigen Anfragegrenze von 25 Sekunden. Der Assistent liefert Antworten und erlaubte Aktionsvorschläge, führt aber selbst keine Datenänderungen aus. Der Browser zeigt jede Aktion in einem eigenen Bestätigungsfenster an und schreibt sie anschließend mit dem angemeldeten Firebase-Konto; Firestore-Regeln bleiben maßgeblich. Admins übermitteln für Lagerfragen den aktuellen Getränkekatalog und Zutatenbestand; der Worker verwendet diese Daten nur als Antwortkontext und weist Schreibaktionen weiterhin getrennt zur Bestätigung aus. Eine Nutzerpräferenz `assistantChatContextEnabled` muss ausdrücklich aktiviert sein, damit höchstens die letzten 20 Textnachrichten des aktuell ausgewählten und für den Nutzer zugänglichen Chatraums an Gemini übermittelt werden. Ist die Präferenz nicht aktiv, ignoriert der Worker mitgesendeten Chat-Kontext.

Für Push bei geschlossener App muss ein Nutzer Push im Profil aktivieren und die Browser-Berechtigung erteilen. Ein Admin hinterlegt dafür unter **Profil > Push-Schlüssel (VAPID) für Offline-Push** den öffentlichen Web-Push-Schlüssel aus den Firebase-Projekteinstellungen. Der Worker versendet Push über FCM; das Gerät benötigt weiterhin eine Internetverbindung. Der Service Worker `firebase-messaging-sw.js` muss an der Website-Wurzel erreichbar sein.

Für den Versand müssen im Mail-Repository die GitHub Actions Secrets `SMTP_SERVER`, `SMTP_PORT`, `SMTP_USER` und `SMTP_PASSWORD` gesetzt sein. `RECIPIENTS` wird nur als Fallback für Archivdateien ohne eigene Empfängerliste benötigt.

Der reCAPTCHA-Website-Schlüssel ist öffentlich und wird vom Web-Frontend verwendet. Der dazugehörige geheime Schlüssel muss als Cloudflare-Worker-Secret `RECAPTCHA_SECRET_KEY` gesetzt werden (`npx wrangler secret put RECAPTCHA_SECRET_KEY`); er darf weder in `wrangler.toml` noch im Frontend stehen. Die Google-Prüfung akzeptiert nur die Aktion `register`, einen Score von mindestens 0,5 und den Hostnamen der aufrufenden Website.
