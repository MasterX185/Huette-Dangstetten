# HüttenPortal Worker

Der Worker speichert neue Profil-, Chat-, Blog- und Albumfotos im privaten Repository `MasterX185/huette-dangstetten-fotos` und archiviert E-Mail-Aufträge getrennt im privaten Repository `MasterX185/huette-dangstetten-email`. GitHub Actions versendet sie dort per SMTP. Zugangsdaten bleiben serverseitig im Worker bzw. in GitHub Actions.

## Einrichtung

```bash
cd image-worker
npm install
npx wrangler login
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put GITHUB_PHOTOS_TOKEN
npx wrangler deploy
```

Lege das Foto-Repository als **privates** GitHub-Repository an. `GITHUB_PHOTOS_TOKEN` ist ein Fine-grained Personal Access Token, das ausschließlich auf dieses Foto-Repository beschränkt ist und dort `Contents: Read and write` besitzt. `GITHUB_TOKEN` bleibt separat für `MasterX185/huette-dangstetten-email` mit `Contents: Read and write` sowie `Variables: Read and write`. `FIREBASE_SERVICE_ACCOUNT_JSON` ist der komplette JSON-Inhalt eines Firebase-Service-Accounts. Niemals Secrets committen oder in `wrangler.toml` eintragen.

Der produktive Worker ist unter `https://huettenportal-image-worker.j-s-schulze.workers.dev` erreichbar. Die App verwendet `/upload` für neue Bilder, `/photo/...` für authentifizierte Bildabrufe und das Löschen eigener Albumfotos, `/notify` für FCM-Push und archivierte E-Mail-Aufträge sowie `/email-settings` für den nur Admins zugänglichen globalen Versand-Schalter. Bilddateien werden nur nach Prüfung eines Firebase-ID-Tokens ausgeliefert; das GitHub-Token befindet sich nie im Browser. Erlaubt sind JPEG, PNG, WebP, GIF und AVIF bis 10 MB. Push wird unabhängig vom E-Mail-Versand verarbeitet; der Profil-Button **Test-Push** sendet einen echten FCM-Test ohne E-Mail. Der E-Mail-Schalter steuert die GitHub Actions Repository Variable `EMAIL_ENABLED`; fehlt sie, bleibt der E-Mail-Versand aus Sicherheitsgründen deaktiviert.

Empfängeradressen und Namen stehen im Frontmatter der archivierten Markdown-Datei. `category` und `notification_type` unterscheiden unter anderem Blogbeiträge (`blog`), Chatnachrichten (`chat`) und Einladungen (`invitations`); das Mail-Repository muss deshalb privat bleiben. Bei Einladungen werden nur ausgewählte Empfänger archiviert und angeschrieben; dieselben Adressen bestimmen weiterhin den Zugriff auf die Einladung im Portal.

Der Worker akzeptiert Firebase-ID-Tokens. Für Blog- und Auszeichnungsbild-Uploads sowie globale E-Mail-Einstellungen prüft er `role == "admin"`; Profil-, Chat- und Albumuploads sind für angemeldete Nutzer erlaubt. Auszeichnungsbilder werden unter `/photo/achievement/...` gespeichert und erscheinen bei Auszeichnungen und Mitgliederprofilen. Albumfotos erscheinen sofort für alle angemeldeten Mitglieder. Nur die hochladende Person oder ein Admin kann ein Albumfoto löschen. Vorhandene ImgBB-Bilder werden nicht automatisch verschoben und bleiben bis zum erneuten Hochladen bei ImgBB. Der globale Schalter pausiert neue E-Mail-Aufträge, bricht aber keine bereits laufenden E-Mail-Versände ab und verändert keine In-App-Inhalte.

Für Push bei geschlossener App muss ein Nutzer Push im Profil aktivieren und die Browser-Berechtigung erteilen. Ein Admin hinterlegt dafür unter **Profil > Push-Schlüssel (VAPID) für Offline-Push** den öffentlichen Web-Push-Schlüssel aus den Firebase-Projekteinstellungen. Der Worker versendet Push über FCM; das Gerät benötigt weiterhin eine Internetverbindung. Der Service Worker `firebase-messaging-sw.js` muss an der Website-Wurzel erreichbar sein.

Für den Versand müssen im Mail-Repository die GitHub Actions Secrets `SMTP_SERVER`, `SMTP_PORT`, `SMTP_USER` und `SMTP_PASSWORD` gesetzt sein. `RECIPIENTS` wird nur als Fallback für Archivdateien ohne eigene Empfängerliste benötigt.
