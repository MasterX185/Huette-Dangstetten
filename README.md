# HüttenPortal Dangstetten

Das HüttenPortal unterstützt die Mitglieder der Hütte Dangstetten bei Einladungen, Absprachen und der Organisation von Hüttenfesten. Es umfasst eine Web-App mit Chat, Blog-Reaktionen und Kommentaren, Fotoalbum, Benachrichtigungen, Getränkerangliste, Mitgliederstatistiken sowie Feedback- und Supportkontakt.

## Inhaltsverzeichnis

- [Für Mitglieder](#für-mitglieder)
- [Darstellung, Designs und Layouts](#darstellung-designs-und-layouts)
- [Für Administratoren](#für-administratoren)
- [Hilfe und Support](#hilfe-und-support)
- [Technischer Überblick](#technischer-überblick)
- [Einrichtung und Deployment](#einrichtung-und-deployment)
- [Benachrichtigungen und E-Mail-Versand](#benachrichtigungen-und-e-mail-versand)
- [Einkaufsliste](#einkaufsliste)
- [Sicherheit und Datenschutz](#sicherheit-und-datenschutz)
- [Projektdateien](#projektdateien)

## Für Mitglieder

### Anmeldung und Profil

Registriere dich mit E-Mail-Adresse und Passwort oder verwende einen angebotenen Anmeldeanbieter. Bei neuen Konten führt eine kurze, überspringbare Tour durch die wichtigsten Portalbereiche. Über **Passwort vergessen?** kannst du einen Link zum Zurücksetzen anfordern. Im Profil kannst du unter anderem deinen Anzeigenamen, dein Profilbild, das Design, TOTP-Zwei-Faktor-Authentifizierung und deine Benachrichtigungseinstellungen verwalten.

### Navigation und Darstellung

Im Profil kannst du zwischen Seitenmenü und unterer Navigationsleiste wechseln. Wenn die untere Leiste aktiv ist, wählst du selbst aus, welche Bereiche dort erscheinen; nicht ausgewählte Bereiche bleiben im Seitenmenü erreichbar. Zur Auswahl stehen Startseite, Einladungen, Chat, Blog, Fotoalbum, Rangliste, Einstellungen, Aufgaben, Event-Anfragen, Admin-Panel und Hilfe. Nur für dein Konto nicht verfügbare Admin-Bereiche werden ausgeblendet. Die Zurück-Funktion des Browsers oder Androids navigiert durch zuvor geöffnete Bereiche und Chat-Ansichten; am Anfang der Web-App gilt wieder die normale Browsernavigation.

Das Standarddesign ist **Wald & Hütte**. Es gibt **229 auswählbare Designs**: 29 fest gestaltete Designs plus 200 zusätzliche Presets. Von den zusätzlichen Presets sind 100 Farb- und Formvarianten und 100 Layoutdesigns aus zehn Layoutfamilien. Hell und Dunkel sind Darstellungsmodi, keine zusätzlichen Designs. Die Layoutprofile verändern unter anderem Inhaltsbreite, Abstände, Karten und Raster und passen sich kleineren Bildschirmen an. Die Designauswahl wird mit deinem Konto gespeichert; den hellen oder dunklen Modus kannst du unabhängig davon wechseln, diese Auswahl wird im jeweiligen Browser gespeichert.

## Darstellung, Designs und Layouts

Öffne das Seitenmenü und wähle unter **Erscheinungsbild** ein Design aus. Die Designs sind nach Familien geordnet und unterscheiden sich durch Farbsysteme, Formen und – bei den 100 Layoutdesigns – durch individuelle Inhaltsbreiten, Abstände, Kartenränder und Raster. Die Auswahl wirkt nur auf die Darstellung und ändert weder Inhalte noch Zugriffsrechte. Auf mobilen Bildschirmen werden mehrspaltige Startseitenraster zusammengeführt.

Die [ausführliche Design- und Layoutdokumentation](DOCUMENTATION/WIKI/Designs-und-Darstellung.md) führt alle neuen Designfamilien auf, erklärt helle und dunkle Darstellung, Fehlerbehebung und die Erweiterung der Presets. Die [Benutzerhilfe](DOCUMENTATION/HELP.md) enthält die wichtigsten Schritte innerhalb der App.

### Startseite, Einladungen und Event-Anfragen

- Die Startseite fasst ungelesene Chats, offene Einladungen und kommende Termine zusammen.
- Die Portal-Kalenderansicht zeigt Admins alle Termine und Mitgliedern nur Termine, die für sie bestimmt sind. Über **Kalender abonnieren** erstellt jedes Mitglied einen persönlichen, schreibgeschützten ICS-Link; dieser enthält nur freigegebene Termine und kann durch Erneuern widerrufen werden.
- Admins können neben Einladungen unabhängige Kalendertermine ohne RSVP erstellen und sie für alle oder ausgewählte Mitglieder sichtbar machen. Termine für alle werden mit dem gemeinsamen Google Kalender synchronisiert; gezielte Termine bleiben im Portal und den berechtigten persönlichen Kalender-Abos.
- Die jeweilige Termin-Zielgruppe kann E-Mail- und/oder Push-Mitteilungen erhalten, abhängig von den persönlichen Kategorieeinstellungen. E-Mail setzt außerdem den globalen E-Mail-Versand voraus; dieser Schalter beeinflusst Push nicht.
- Bei einer Einladung kannst du zu- oder absagen und die Teilnehmerübersicht ansehen.
- Gäste können ohne Konto eine Event-Anfrage stellen. Mit ihrem Anfrage-Schlüssel können sie den Status und den Nachrichtenverlauf öffnen.

### Chat und Blog

Der Chat umfasst den Hauptchat, zugriffsbeschränkte Gruppenchats und private Direktnachrichten. Auf einzelne Nachrichten kann mit einem Antwort-Zitat geantwortet werden; ein Klick auf das Zitat springt zur ursprünglichen Nachricht. Je nach Browser sind außerdem Bilder, Spracheingabe, Lesebestätigungen und Abstimmungen verfügbar. Administratoren können Chatnachrichten und Abstimmungen löschen.

Im Blog veröffentlicht das Team Neuigkeiten. Mitglieder können Beiträge mit Reaktionen versehen und kommentieren; eigene Kommentare lassen sich löschen. E-Mail- und Push-Mitteilungen lassen sich, soweit verfügbar, im Profil einstellen. Den separat versendeten Newsletter des Hütten-Teams musst du dort freiwillig abonnieren; dafür müssen E-Mail-Mitteilungen und der Newsletter-Schalter eingeschaltet sein. Im Admin-Panel können Admins eine Nachricht verfassen und einzelne aktive Abonnenten auswählen. Vor der Übergabe an den Versand werden Opt-in und E-Mail-Einstellung erneut geprüft.

Im **Fotoalbum** können angemeldete Mitglieder Fotos zu Festen und Highlights hochladen. Neue Profil-, Chat-, Blog- und Albumfotos liegen im privaten GitHub-Repository und werden über den authentifizierten Cloudflare Worker geladen. Nur angemeldete Mitglieder sehen diese Bilder; die hochladende Person und Admins können Albumfotos löschen. Bereits vorhandene ImgBB-Bilder werden nicht automatisch migriert und bleiben bis zum erneuten Hochladen beim bisherigen Anbieter.

### Rangliste und Aufgaben

Die Rangliste zeigt erfasste Getränke- und Flatratebuchungen. Sie kann nach Hüttenfest und Kennzahl gefiltert werden. Aufgaben erscheinen im Aufgabenbereich; Mitglieder können ihnen zugewiesene Aufgaben abhaken und erhalten bei einer neuen Zuweisung eine Mitteilung gemäß ihren Benachrichtigungseinstellungen.

## Für Administratoren

### Admin-Panel und Buchungen

Das Admin-Panel ist über den Menüpunkt **Admin-Panel** erreichbar. Dort können Administratoren:

- Personen und Hüttenfeste für Buchungen auswählen;
- die Kasse im Vollbild oder im vereinfachten Kompetenzmodus öffnen und dort Gastkonten direkt hinzufügen;
- Getränke und Flatrates über den eigenen Tab **Produkte & Preise** verwalten und Buchungen erfassen;
- Buchungen nach Tag prüfen und Favoriten nach häufig gebuchten Artikeln ansehen;
- Hütten-Aufgaben erstellen, mehreren Personen zuweisen und verwalten;
- ein Budget und eine Einkaufsliste verwalten;
- im Tab **Lagerverwaltung** gezählte Getränkebestände erfassen und den voraussichtlichen Verbrauch berechnen;
- in der **Finanzübersicht** Kassenumsätze, bekannte Getränkekosten und Einkaufslistenwerte getrennt prüfen;
- Kassenrabatte für den gesamten Warenkorb oder ausgewählte Artikel in Prozent oder Euro vergeben;
- Auszeichnungen für mehrere alkoholische oder alkoholfreie Getränke oder vergangene Hüttenfest-Zusagen einrichten und zwischen Nachricht, Gratisgetränk oder Einmalrabatt als Belohnung wählen.
- Im Tab **Startseiten-Hinweis** eine Nachricht, Warnung oder Wartungsinformation für Mitglieder veröffentlichen, ausblenden oder entfernen.
- Im Admin-Tab **Newsletter** unabhängige E-Mails an Mitglieder mit aktivem Newsletter-Abonnement verfassen und an den Versand übergeben.

Eine Buchung enthält einen Snapshot der damals gültigen Preise und Artikel. Gekaufte Flatrates machen die enthaltenen Getränke für dieselbe Person und dasselbe Fest automatisch kostenlos; die Getränke bleiben in der Statistik sichtbar. Stornierungen werden aus der Rangliste herausgerechnet; Auditdaten bleiben erhalten.

Die Kassenstatistik zeigt Einnahmen nach Rabatten, Rabattbeträge, ausgegebene Getränke und verkaufte Flatrates für den Gesamtzeitraum sowie das ausgewählte Fest und den ausgewählten Tag. Rabatte werden als unveränderliche Buchungsdaten gespeichert; Profilstatistiken und Ranglisten berücksichtigen den tatsächlich zu zahlenden Betrag. Für Getränke können optionale Stückkosten gepflegt werden; der ausgewiesene Überschuss zieht nur bekannte Getränkekosten ab und ist keine steuerliche Gewinnberechnung. Ältere Buchungen ohne Kostensnapshot sind darin als fehlende Kosten markiert. Admins können ein Fest beenden und die Artikel- und Ausgabenstatistik an Personen mit Zusage über deren aktivierte E-Mail- und Push-Kanäle übermitteln. Eine Promille-Schätzung wird nicht angezeigt, weil Buchungsdaten keine verlässliche Messung des Blutalkoholspiegels ermöglichen.

Die Lagerverwaltung benötigt eine manuelle Anfangsinventur je Getränk. Anschließend zieht sie nicht stornierte Ausgaben automatisch ab und schätzt die Reichweite anhand des durchschnittlichen Verbrauchs im verfügbaren Zeitraum der letzten 90 Tage. Herstellungs- und Produktionskosten können mit drei Nachkommastellen in Euro erfasst werden. Die Finanzübersicht vergleicht Einnahmen und bekannte Getränkekosten pro Hüttenfest zusätzlich im Balkendiagramm. Das ist eine Orientierung, keine Liefer-, Verbrauchs- oder Steuerberechnung. Einkaufslistenwerte sind Planungswerte und werden nicht zusätzlich vom Kassenüberschuss abgezogen.

Im **Nutzer**-Bereich können alle Mitglieder nach Namen oder Gruppen suchen und Profile mit Kassenstatistiken, Festübersichten, Auszeichnungsfortschritt, Aktivitätsverlauf und erreichten Auszeichnungen öffnen. Eine gemeinsame Übersicht zeigt Portal-Gesamtsummen und jüngste Buchungs- und Auszeichnungsaktivitäten; private Profildaten und fremde RSVP-Zusagen erscheinen dort nicht. Die Feststatistik kann eine ausgewählte Kennzahl über mehrere Hüttenfeste als Balken-, Säulen- oder Kuchendiagramm vergleichen. Admins legen Getränke-Auszeichnungen nach mehreren Getränken, Zielmenge und zählenden Buchungsarten (Einzelkauf, Geschenk, Flatrate-Getränk) fest; alkoholische Getränke und verschiedene Größen können gemeinsam zählen. Alternativ kann eine Auszeichnung vergangene Hüttenfeste mit RSVP-Zusage zählen; eine Zielmenge von 10 ergibt zum Beispiel „Schon 10 Hüttenfeste besucht“. Da es keine separate Anwesenheitskontrolle gibt, ist eine Zusage nur ein Näherungswert für die Teilnahme. Zu jeder Auszeichnung kann außerdem ein Vorschaubild hochgeladen werden, das im Profil und bei erhaltenen Auszeichnungen erscheint. Eine Auszeichnung wird einmalig vergeben und löst eine Mitteilung gemäß den persönlichen Benachrichtigungseinstellungen aus. Die Auswertung läuft, wenn ein Admin das Admin-Panel geöffnet hat; wird der Schwellwert bei geschlossenem Panel erreicht, erfolgt die Vergabe beim nächsten Öffnen.

Eine Auszeichnung kann einen Einmalgutschein für ein alkoholfreies Gratisgetränk oder einen Rabattgutschein enthalten. Admins lösen ihn im Kassen-Checkout ein; der Gutschein wird zusammen mit der Buchung atomar als verwendet markiert und kann nicht ein zweites Mal eingesetzt werden. Manuelle Checkout-Rabatte und Gutscheine werden als getrennte Rabatte auf die betreffenden Positionen gespeichert.

Neue Konten erhalten automatisch den persönlichen Gutschein **10 kaufen + 1 gratis**; bei der Registrierung erscheint eine Bestätigung. Aktive Gutscheine und der Fortschritt sind direkt auf der Startseite sichtbar. Dafür zählen ab Beginn eines Hüttenfests zehn bezahlte Einzelkäufe alkoholfreier Getränke bei genau diesem Fest; Käufe über mehrere Feste werden nicht zusammengerechnet. Geschenke, Flatrate-Getränke, stornierte Buchungen und der Gutschein-Drink selbst zählen nicht. Eine Flatrate bei demselben Fest schließt den Gutschein für dieses Fest aus. Mit dem Beenden des Fests verfällt der Fortschritt. Der eingelöste Gratisdrink muss ein als alkoholfrei gekennzeichneter Einzelkauf sein; die Einlösung ist einmalig und wird atomar mit der Kassenbuchung gespeichert. Nach der Einlösung verschwindet der Gutschein aus der Liste aktiver Gutscheine.

Gastkonten sind reine Kassenprofile ohne Login. Sobald die Person ein echtes Portal-Konto hat, kann ein Admin alle Käufe auf dieses Konto übertragen. Nach erfolgreicher Übertragung wird das Gastprofil gelöscht und der Vorgang protokolliert.

### Einladungen, Blog und Event-Anfragen

Administratoren können Einladungen und unabhängige Kalendertermine erstellen, Empfänger auswählen, Kartenstandorte speichern, Blogbeiträge veröffentlichen und Event-Anfragen beantworten. Neue Einladungen werden automatisch im gemeinsamen Google-Kalender eingetragen; beim Aktualisieren wird derselbe Kalendereintrag geändert. Allgemeine Kalendertermine können für alle oder nur ausgewählte Mitglieder gespeichert werden; nur Termine für alle werden in den gemeinsamen Google Kalender übertragen. Admin-Funktionen prüfen Berechtigungen zusätzlich serverseitig in der Neon-API.

Im Admin-Tab **Newsletter** werden nur Mitglieder mit aktivem Opt-in, eingeschalteten E-Mail-Mitteilungen und einer formal gültigen E-Mail-Adresse angeboten. Die Empfängerauswahl kann angepasst werden; der Versandauftrag wird nach Bestätigung im privaten E-Mail-Repository gespeichert und von GitHub Actions verarbeitet. Die Anzeige „übergeben“ bestätigt die Annahme des Auftrags, nicht die Zustellung im Postfach. Der globale E-Mail-Versand muss eingeschaltet sein.

## Hilfe und Support

Im Bereich **Hilfe & Support** kannst du zwischen der [Benutzerhilfe](DOCUMENTATION/HELP.md), dieser Projekt-README und dem [GitHub-Wiki](https://github.com/MasterX185/Huette-Dangstetten/wiki) wechseln. Über **Feedback senden** und **Support kontaktieren** erreichst du das Entwicklerteam per E-Mail. Die ausführlichen Wiki-Quellen liegen zusätzlich unter `DOCUMENTATION/WIKI/`.

Bei Problemen wende dich an das Admin-Team. Bitte sende keine Passwörter, Firebase-Schlüssel oder Worker-Secrets im Chat.

## Technischer Überblick

- **Web-App:** HTML, CSS und JavaScript-Module
- **Anmeldung:** Firebase Authentication
- **App-Daten:** Neon Postgres über die authentifizierte API im Cloudflare Worker
- **Präsenz und bestehende Echtzeitdaten:** Firebase Realtime Database
- **Push-Mitteilungen:** Firebase Cloud Messaging und `firebase-messaging-sw.js`
- **Datei-Uploads und E-Mail-Aufträge:** Cloudflare Worker
- **Kalendertermine:** Google Calendar API über den authentifizierten Cloudflare Worker
- **E-Mail-Versand:** Privates Repository `MasterX185/huette-dangstetten-email`, GitHub Actions und SMTP
- **Karten:** Leaflet und OpenStreetMap

Die Web-App wird statisch über Vercel bereitgestellt und ist aktuell unter `https://huette-dangstetten.vercel.app` erreichbar. Der Browser greift nie direkt auf Neon zu: Der Cloudflare Worker prüft Firebase-ID-Tokens und setzt Datenbankberechtigungen serverseitig durch. Firebase Authentication, Realtime Database und FCM bleiben aktiv; die frühere Firestore-Datenbank wird von der App nicht mehr abgefragt und bleibt bis zur bestätigten Datenparität nur als Backup bestehen. Die Snapshot-Kompatibilität für bisherige Firestore-Listener nutzt derzeit Neon-Abfragen im Fünf-Sekunden-Intervall.

Änderungen an Portal-Datenberechtigungen müssen in `image-worker/src/portal-policy.js` erfolgen; Firebase-Regeln schützen Neon nicht. `database.rules.json` gilt weiterhin ausschließlich für die Firebase Realtime Database. Änderungen an Benachrichtigungstypen müssen zusammen mit der Web-App auch im Cloudflare Worker veröffentlicht werden.

### Medien-Uploads

Neue Uploads werden vom Cloudflare Worker anhand von Kategorie und MIME-Typ zugeordnet. Dateien werden nicht direkt aus dem Browser in einen Bucket geschrieben; PostgreSQL speichert nur Metadaten und Objektverweise, nicht den Dateiinhalt.

| Upload-Inhalt | Zielspeicher |
| --- | --- |
| Profilbilder und Avatare, Blogbilder, Gutschein- und Auszeichnungsbilder, Logos, Banner und statische Grafiken | Neon Object Storage |
| Chatbilder, Dokumente und Anhänge; Fotoalbum- und Hüttenfestbilder; Event-Anhänge | Backblaze B2 |
| Videos aller Kategorien, auch Videos aus Profilen | Backblaze B2 |

Die Zuordnung gilt für neue Uploads und bereits migrierte Medien. Nicht migrierte Altdateien können vorübergehend noch über den GitHub-Fallback oder bestehende externe Referenzen (z. B. ImgBB) geladen werden; sie werden nicht automatisch verschoben. Details zu Secrets, Migration und Rollout stehen in [`image-worker/MEDIA-STORAGE.md`](image-worker/MEDIA-STORAGE.md).

## Einrichtung und Deployment

### Voraussetzungen

- Firebase-Projekt mit Authentication, Realtime Database und Cloud Messaging;
- Neon-Projekt mit den Schema-Migrationen aus `image-worker/migrations/`;
- Cloudflare-Konto und Wrangler für den Worker;
- privates E-Mail-Repository mit konfigurierten GitHub-Actions-Secrets;

### Firebase

Die Web-Konfiguration befindet sich in `app.js`. Verwende dort die Konfiguration des eigenen Firebase-Projekts. Authentication, Realtime Database und FCM bleiben aktiv; Neon-Appdaten werden nicht über Firebase-Zugangsdaten gelesen oder geschrieben.

Die Realtime-Database-Regeln werden separat mit `firebase deploy --only database` veröffentlicht, falls sie geändert wurden. Die frühere Firestore-Datenbank ist kein aktiver App-Datenpfad; ihre bestehenden Cloud-Daten werden durch diese Dokumentations- und Repository-Bereinigung nicht gelöscht.

### Neon-Datenbank

Die Neon-Produktionsdatenbank wird über `.neon` ausgewählt. Die Migrationen `0001_portal_documents.sql` bis `0003_portal_document_transactions.sql` richten die aktive `portal_documents`-Ablage ein; `0002` kopiert Dokumente aus `raw_*`-Importtabellen. Der Worker verwendet ausschließlich `portal_documents` und `portal_collection_versions`, nicht die zusätzlich erzeugten normalisierten Tabellen wie `public.users` oder `public.messages`.

`0004_remove_unused_relational_import.sql` entfernt diese ungenutzten normalisierten Importziele. Die `raw_*`-Tabellen sind Importkopien, nicht der aktive App-Speicher; sie bleiben erhalten, bis Abweichungen zwischen Export und Live-Daten abgeglichen und eine weitere Sicherung erstellt wurden. Beim letzten dokumentierten Abgleich wichen sechs importierte Dokumente vom Firestore-Live-Stand ab und zwei Live-Dokumente fehlten im Import. `neon_auth`-Tabellen werden nicht verändert. Den alten Firestore-Bestand nicht löschen, bevor die Abweichungen geklärt und die Sicherungen geprüft wurden.

Der Worker benötigt die **gepoolte** Neon-Verbindung als Cloudflare-Secret `DATABASE_URL`. Verwende für Schema-Migrationen dagegen eine direkte, ungepoolte Verbindung. Die Verbindungszeichenfolge darf weder in die Web-App, `wrangler.toml`, `.git` noch in Logs gelangen.

Neon verwendet hier keine separat deploybaren Firebase-artigen Datenbankregeln: Die Portal-Zugriffe werden vom Worker in `image-worker/src/portal-policy.js` geprüft. Änderungen daran werden mit `cd image-worker && npx wrangler deploy` veröffentlicht; eine SQL-Migration ist nur erforderlich, wenn sich das Datenbankschema ändert. `firebase deploy --only database` veröffentlicht ausschließlich Regeln für Firebase Realtime Database und ändert keinen Neon-Zugriff.

Der App-Cutover auf Neon ist erfolgt: Das veröffentlichte Frontend verwendet den Neon-Adapter und der Worker liest und schreibt über `portal_documents`. Die Datenparität mit dem bisherigen Firestore-Bestand ist jedoch noch nicht bestätigt; die `raw_*`-Tabellen und der alte Firestore-Bestand dienen bis zum Abgleich als Sicherung. Firebase Authentication, Realtime Database und FCM bleiben bei Firebase.

### Cloudflare Worker

Im Ordner `image-worker/` Abhängigkeiten installieren, bei Cloudflare anmelden und die Secrets setzen:

```sh
cd image-worker
npm install
npx wrangler login
npx wrangler secret put DATABASE_URL
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put GITHUB_PHOTOS_TOKEN
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put RECAPTCHA_SECRET_KEY
npx wrangler deploy
```

Die statische Web-App wird über das in Vercel konfigurierte Git-Deployment veröffentlicht. Der Cloudflare Worker wird unabhängig davon mit Wrangler deployed. Prüfe vor einer Veröffentlichung, dass `DATABASE_URL` im Worker auf die Neon-Produktionsbranch zeigt.

Erstelle zuvor das private Repository `MasterX185/huette-dangstetten-fotos`. `GITHUB_PHOTOS_TOKEN` muss ein Fine-grained Personal Access Token mit `Contents: Read and write` sein, das ausschließlich dieses Foto-Repository erreicht. Das bestehende `GITHUB_TOKEN` bleibt separat für das private E-Mail-Repository. Der Worker verwendet außerdem die in `image-worker/wrangler.toml` hinterlegte Repository- und Firebase-Projekt-Konfiguration. Secrets werden bei Wrangler interaktiv eingegeben und niemals in die TOML-Datei oder den Quellcode geschrieben. Alte Bilder bei ImgBB werden nicht automatisch migriert.

Der KI-Assistent nutzt `GEMINI_API_KEY` ausschließlich als Cloudflare-Worker-Secret. Ohne dieses Secret liefert der Worker für KI-Anfragen einen klaren Konfigurationsfehler. Der Worker prüft Firebase-Anmeldung und Adminrolle; er schlägt nur erlaubte Aktionen vor. Einstellungen, Aufgaben, Buchungen und Inventuränderungen werden erst nach ausdrücklicher Bestätigung in einem eigenen Bestätigungsfenster über die Neon-API geschrieben; `image-worker/src/portal-policy.js` setzt die Berechtigungen serverseitig durch. Passende Hilfe- und Wiki-Auszüge stehen für Dokumentationsfragen bereit; bei Statistikfragen werden die eigenen Kennzahlen und anonyme Portal-Gesamtsummen übermittelt, während die Mitglieder-Topliste Admins vorbehalten bleibt. Admins können außerdem den aktuellen Getränkekatalog und die erfassten Getränke- und Zutatenbestände abfragen. Chat-Kontext ist standardmäßig deaktiviert. Bei Zustimmung werden nur der Textverlauf des aktuell geöffneten Chatraums und zugängliche Einladungen an Gemini übermittelt; Medien und andere Räume werden nicht einbezogen.

Für die Registrierung wird reCAPTCHA v3 mit dem öffentlichen Website-Schlüssel in `index.html` geladen. Hinterlege den dazugehörigen geheimen Schlüssel ausschließlich als Cloudflare-Worker-Secret `RECAPTCHA_SECRET_KEY` (im Ordner `image-worker/` mit `npx wrangler secret put RECAPTCHA_SECRET_KEY` oder im Cloudflare-Dashboard unter Worker → Settings → Variables and Secrets). Trage ihn weder in `wrangler.toml` noch in die Website ein. In der reCAPTCHA-Konsole müssen die tatsächlich verwendeten Website-Domains für diesen Website-Schlüssel freigegeben sein.

### Push-Mitteilungen

Die Datei `firebase-messaging-sw.js` muss zusammen mit der Web-App veröffentlicht werden. Der Client registriert sie relativ zur App-Adresse, damit auch GitHub-Pages-Projektpfade wie `/Huette-Dangstetten/` unterstützt werden. Ein Admin hinterlegt den öffentlichen VAPID-Schlüssel in der App-Konfiguration. Jeder Nutzer muss Push im Browser erlauben und in seinem Profil aktivieren.

## Benachrichtigungen und E-Mail-Versand

Mitglieder können E-Mail- und Push-Mitteilungen einzeln verwalten. Der globale E-Mail-Schalter im Admin-Profil pausiert den regulären E-Mail-Versand; Push und In-App-Mitteilungen sind davon unabhängig. Bei aktiviertem globalem Versand werden die vorgesehenen Empfänger berücksichtigt.

Der Newsletter ist eine separate Versandart und unabhängig von Blogbeiträgen. Mitglieder müssen ihn unter **Einstellungen → E-Mail-Benachrichtigungen** ausdrücklich aktivieren; der Admin-Tab zeigt die Zahl der erreichbaren Abonnenten. Newsletter werden nur bei aktiviertem globalem E-Mail-Versand angenommen und im privaten E-Mail-Repository an GitHub Actions zur Zustellung übergeben.

Ausdrücklich freigegebene Empfänger können auch bei pausiertem globalem Versand E-Mails erhalten. Dafür muss `EMAIL_ALWAYS_ALLOWED_RECIPIENTS` sowohl als Cloudflare-Worker-Secret als auch als GitHub-Actions-Secret im privaten E-Mail-Repository gesetzt sein. Trage nur die gewünschten Adressen ein und trenne mehrere Einträge durch Kommas oder Semikolons. Bei pausiertem Versand filtert der Mail-Workflow die archivierten Empfänger anhand dieser Liste; nicht freigegebene Empfänger erhalten keine E-Mail. Ist die Liste leer oder gibt es keinen Treffer, wird nichts versendet.

Der Worker benötigt für E-Mail-Aufträge ein Fine-grained GitHub-Token mit Zugriff nur auf das private E-Mail-Repository und den erforderlichen Contents-/Variables-Berechtigungen. SMTP-Zugangsdaten werden als GitHub-Actions-Secrets im E-Mail-Repository hinterlegt; `EMAIL_ENABLED` ist dort eine Repository-Variable. Empfängeradressen stehen in den archivierten E-Mail-Aufträgen; das Repository muss daher privat bleiben.

## Einkaufsliste

Administratoren können ein Budget festlegen und Artikel mit Namen, manuell eingetragenem Preis und optionalem Produktlink verwalten. Produkte ohne eingetragenen Preis werden nicht in die Gesamtsumme eingerechnet, bis der Preis ergänzt wurde.

## Sicherheit und Datenschutz

- Keine privaten Schlüssel, Passwörter oder Service-Account-Dateien committen.
- `portal-policy.js` und Worker-Adminprüfungen sind Teil der Neon-Zugriffskontrolle; UI-Ausblendungen allein schützen keine Daten.
- Das E-Mail-Archiv enthält personenbezogene Empfängerinformationen und bleibt privat.
- Beim Veröffentlichen von Änderungen immer das richtige Firebase-Projekt und den richtigen Cloudflare-Worker prüfen.

## Projektdateien

- `index.html` – App-Struktur und Ansichten
- `app.js` – Anmeldung, Navigation, Daten und Benachrichtigungen
- `style.css` – Layouts, Designs und Dark Mode
- `firebase-messaging-sw.js` – Hintergrundbehandlung von Web-Push
- `admin.html`, `admin.js` – Admin-Panel und Buchungssystem
- `image-worker/src/portal-policy.js` – Neon-Datenbankberechtigungen
- `image-worker/src/index.js` – Cloudflare Worker
- `DOCUMENTATION/HELP.md` – ausführliche Benutzerhilfe
- `DOCUMENTATION/CHANGELOG.md` – Änderungsverlauf
- `image-worker/README.md` – Worker-Einrichtung

Das Projekt steht unter der MIT-Lizenz; siehe [LICENSE](LICENSE).
