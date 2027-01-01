# HüttenPortal Dangstetten

<div align="center">
  <img src="favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
  <p>
    <a href="https://github.com/MasterX185/huette-dangstetten"><img src="https://img.shields.io/github/last-commit/MasterX185/huette-dangstetten?style=for-the-badge&color=426655" alt="Letzte Änderung"></a>
    <a href="https://github.com/MasterX185/huette-dangstetten/releases"><img src="https://img.shields.io/github/v/release/MasterX185/huette-dangstetten?display_name=tag&style=for-the-badge&color=b77b35" alt="Neueste Version"></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/MasterX185/huette-dangstetten?style=for-the-badge&color=17382f" alt="MIT-Lizenz"></a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Web-PWA-426655?style=flat-square&logo=pwa&logoColor=white" alt="Web-App und PWA">
    <img src="https://img.shields.io/badge/Android-Capacitor-2f6f7e?style=flat-square&logo=android&logoColor=white" alt="Android-App mit Capacitor">
    <img src="https://img.shields.io/badge/Database-Neon_PostgreSQL-00a87a?style=flat-square" alt="Neon PostgreSQL">
    <img src="https://img.shields.io/badge/Backend-Cloudflare_Workers-f38020?style=flat-square&logo=cloudflare&logoColor=white" alt="Cloudflare Workers">
    <img src="https://img.shields.io/badge/Auth%20%26%20Push-Firebase-ffca28?style=flat-square&logo=firebase&logoColor=333333" alt="Firebase Authentication und Push">
  </p>
  <p><strong>Ein gemeinsamer digitaler Treffpunkt für Mitglieder und Team der Hütte Dangstetten.</strong></p>
  <p><a href="https://huette-dangstetten.vercel.app">Portal öffnen</a> · <a href="DOCUMENTATION/HELP.md">Benutzerhilfe</a> · <a href="DOCUMENTATION/CHANGELOG.md">Änderungsverlauf</a> · <a href="#projekt-credits">Credits</a></p>
</div>

Das HüttenPortal bündelt Einladungen, Absprachen und die Organisation von Hüttenfesten in einer responsiven Web-App und nativen Android-App. Mitglieder finden Chat, Kalender, Blog, Fotoalbum, Benachrichtigungen und persönliche Einstellungen an einem Ort; berechtigte Teammitglieder verwalten zusätzlich Aufgaben, Kasse und Veranstaltungen.

## App-Einblicke

| Wald & Hütte · Hell | Wald & Hütte · Dunkel |
| --- | --- |
| ![Anmeldeseite im hellen Wald-und-Hütte-Design](DOCUMENTATION/assets/screenshots/login-forest-light.png) | ![Anmeldeseite im dunklen Wald-und-Hütte-Design](DOCUMENTATION/assets/screenshots/login-forest-dark.png) |
| **Material 3 · Hell** | **Nordisch · Dunkel** |
| ![Anmeldeseite im hellen Material-3-Design](DOCUMENTATION/assets/screenshots/login-material3-light.png) | ![Anmeldeseite im dunklen nordischen Design](DOCUMENTATION/assets/screenshots/login-nordic-dark.png) |

Die Aufnahmen zeigen ausschließlich die öffentliche Anmeldeseite und enthalten keine Mitgliederdaten.

## Inhaltsverzeichnis

- [App-Einblicke](#app-einblicke)
- [Dokumentationsübersicht](#dokumentationsübersicht)
- [Für Mitglieder](#für-mitglieder)
- [Darstellung, Designs und Layouts](#darstellung-designs-und-layouts)
- [Für Administratoren](#für-administratoren)
- [Hilfe und Support](#hilfe-und-support)
- [Technischer Überblick](#technischer-überblick)
- [Offline und Android](#offline-und-android)
- [Einrichtung und Deployment](#einrichtung-und-deployment)
- [Benachrichtigungen und E-Mail-Versand](#benachrichtigungen-und-e-mail-versand)
- [Einkaufsliste](#einkaufsliste)
- [Sicherheit und Datenschutz](#sicherheit-und-datenschutz)
- [Projektdateien](#projektdateien)
- [Projekt-Credits](#projekt-credits)

## Dokumentationsübersicht

| Thema | Dokumentation |
| --- | --- |
| Einstieg und Bedienung | [Benutzerhilfe](DOCUMENTATION/HELP.md) |
| Funktionen und Migrationsstatus | [Feature-Katalog](DOCUMENTATION/FEATURES.md) |
| Architektur und technische Grenzen | [Architektur](DOCUMENTATION/ARCHITECTURE.md) |
| Entwicklung und Tests | [Entwicklungsleitfaden](DOCUMENTATION/DEVELOPMENT-GUIDE.md) |
| Offline-Synchronisierung | [Offline-Sync-Audit](DOCUMENTATION/OFFLINE-SYNC-AUDIT.md) |
| Anrufe und Medien | [Sprach- und Videoanrufe](DOCUMENTATION/VOICE-AND-CALLS.md) |
| Deployment und Betrieb | [Cloudflare Worker](image-worker/README.md) · [Android-Builds](#offline-und-android) |
| Änderungen | [Changelog](DOCUMENTATION/CHANGELOG.md) |

## Für Mitglieder

### Anmeldung und Profil

Registriere dich mit E-Mail-Adresse und Passwort oder verwende einen angebotenen Anmeldeanbieter. Bei neuen Konten führt eine kurze, überspringbare Tour durch die wichtigsten Portalbereiche. Über **Passwort vergessen?** kannst du einen Link zum Zurücksetzen anfordern. Im Profil kannst du unter anderem deinen Anzeigenamen, dein Profilbild, das Design, TOTP-Zwei-Faktor-Authentifizierung und deine Benachrichtigungseinstellungen verwalten.

### Navigation und Darstellung

Im Profil kannst du zwischen Seitenmenü und unterer Navigationsleiste wechseln. Wenn die untere Leiste aktiv ist, wählst du selbst aus, welche Bereiche dort erscheinen; nicht ausgewählte Bereiche bleiben im Seitenmenü erreichbar. Die ausgewählten Bereiche lassen sich in den Einstellungen nach oben oder unten sortieren; die Reihenfolge wird gespeichert und direkt auf die Leiste angewendet. Zur Auswahl stehen Startseite, Einladungen, Chat, Blog, Fotoalbum, Rangliste, Einstellungen, Aufgaben, Event-Anfragen, Admin-Panel und Hilfe. Nur für dein Konto nicht verfügbare Admin-Bereiche werden ausgeblendet. Die Zurück-Funktion des Browsers oder Androids navigiert durch zuvor geöffnete Bereiche und Chat-Ansichten; am Anfang der Web-App gilt wieder die normale Browsernavigation.

Das Standarddesign ist **Wald & Hütte**. Die Auswahl ist auf **38 gepflegte Designs** reduziert: 18 Grund- und Plattformdesigns, 10 Farbwelten und 10 Layoutvarianten. Hell und Dunkel sind Darstellungsmodi, keine zusätzlichen Designs. Die Layoutprofile verändern unter anderem Inhaltsbreite, Abstände, Karten und Raster und passen sich kleineren Bildschirmen an. Die Designauswahl wird mit deinem Konto gespeichert; den hellen oder dunklen Modus kannst du unabhängig davon wechseln, diese Auswahl wird im jeweiligen Browser gespeichert. Nicht mehr angebotene ältere Spezialdesigns wechseln beim nächsten Laden auf **Wald & Hütte**.

## Darstellung, Designs und Layouts

Öffne das Seitenmenü und wähle unter **Erscheinungsbild** ein Design aus. Die Designs sind nach Familien geordnet und unterscheiden sich durch Farbsysteme und Formen; zehn ausgewählte Layouts ändern zusätzlich Inhaltsbreite, Abstände, Kartenränder und Raster. Die Auswahl wirkt nur auf die Darstellung und ändert weder Inhalte noch Zugriffsrechte. Auf mobilen Bildschirmen werden mehrspaltige Startseitenraster zusammengeführt.

Die [ausführliche Design- und Layoutdokumentation](DOCUMENTATION/WIKI/Designs-und-Darstellung.md) beschreibt die kuratierte Auswahl, erklärt helle und dunkle Darstellung, Fehlerbehebung und die Erweiterung der Presets. Die [Benutzerhilfe](DOCUMENTATION/HELP.md) enthält die wichtigsten Schritte innerhalb der App.

### Startseite, Einladungen und Event-Anfragen

- Die Startseite fasst ungelesene Chats, offene Einladungen und kommende Termine zusammen.
- Die Portal-Kalenderansicht zeigt Admins alle Termine und Mitgliedern nur Termine, die für sie bestimmt sind. Über **Kalender abonnieren** erstellt jedes Mitglied einen persönlichen, schreibgeschützten ICS-Link; dieser enthält nur freigegebene Termine und kann durch Erneuern widerrufen werden.
- Admins können neben Einladungen unabhängige Kalendertermine ohne RSVP erstellen und sie für alle oder ausgewählte Mitglieder sichtbar machen. Termine für alle werden mit dem gemeinsamen Google Kalender synchronisiert; gezielte Termine bleiben im Portal und den berechtigten persönlichen Kalender-Abos.
- Die jeweilige Termin-Zielgruppe kann E-Mail- und/oder Push-Mitteilungen erhalten, abhängig von den persönlichen Kategorieeinstellungen. E-Mail setzt außerdem den globalen E-Mail-Versand voraus; dieser Schalter beeinflusst Push nicht.
- Bei einer Einladung kannst du zu- oder absagen und die Teilnehmerübersicht ansehen.
- Gäste können ohne Konto eine Event-Anfrage stellen. Mit ihrem Anfrage-Schlüssel können sie den Status und den Nachrichtenverlauf öffnen.

### Chat und Blog

Der Chat umfasst den Hauptchat, zugriffsbeschränkte Gruppenchats und private Direktnachrichten. Auf einzelne Nachrichten kann mit einem Antwort-Zitat geantwortet werden; ein Klick auf das Zitat springt zur ursprünglichen Nachricht. Je nach Plattform stehen Bilder, Sprachnachrichten, Lesebestätigungen, Abstimmungen sowie Sprach- und Videoanrufe mit Bildschirmfreigabe zur Verfügung. GIFs und Sticker können über die GIPHY-Integration gesucht werden; Details und Datenschutzgrenzen stehen in der [GIPHY-Dokumentation](DOCUMENTATION/CHAT-GIFS-AND-STICKERS.md). Administratoren können Chatnachrichten und Abstimmungen löschen.

Im Blog veröffentlicht das Team Neuigkeiten. Mitglieder können Beiträge mit Reaktionen versehen und kommentieren; eigene Kommentare lassen sich löschen. E-Mail- und Push-Mitteilungen lassen sich, soweit verfügbar, im Profil einstellen. Den separat versendeten Newsletter des Hütten-Teams musst du dort freiwillig abonnieren; dafür müssen E-Mail-Mitteilungen und der Newsletter-Schalter eingeschaltet sein. Im Admin-Panel können Admins eine Nachricht verfassen und einzelne aktive Abonnenten auswählen. Vor der Übergabe an den Versand werden Opt-in und E-Mail-Einstellung erneut geprüft.

Im **Fotoalbum** können angemeldete Mitglieder Fotos zu Festen und Highlights hochladen. Alle neuen Medien-Uploads – darunter Profil-, Blog-, Chat-, Album-, Event- und statische Medien sowie Videos – werden über den authentifizierten Cloudflare Worker in Backblaze B2 gespeichert. Bereits registrierte Dateien können weiterhin in Neon Object Storage liegen; ihr Speicherort wird anhand der Medienmetadaten bestimmt. Nicht migrierte ältere Dateien können vorübergehend noch über einen gültigen GitHub-Legacy-Eintrag oder bestehende externe Referenzen geladen werden. Die [B2-Einrichtungsanleitung](DOCUMENTATION/BACKBLAZE-SETUP.md) erklärt Bucket, Worker-Secrets und Schema.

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
- **Android-App:** Capacitor verpackt denselben lokal gebündelten Web-Build
- **Anmeldung:** Firebase Authentication
- **App-Daten:** Neon Postgres über die authentifizierte API im Cloudflare Worker
- **Offline-Lesen:** Konto-gebundener IndexedDB-Cache für zuvor abgefragte Neon-Daten
- **Präsenz und bestehende Echtzeitdaten:** Firebase Realtime Database
- **Push-Mitteilungen:** Firebase Cloud Messaging; Web-Push über `firebase-messaging-sw.js`, Android-Push über Capacitor
- **Datei-Uploads und E-Mail-Aufträge:** Cloudflare Worker
- **Kalendertermine:** Google Calendar API über den authentifizierten Cloudflare Worker
- **E-Mail-Versand:** Privates Repository `MasterX185/huette-dangstetten-email`, GitHub Actions und SMTP
- **Karten:** Leaflet und OpenStreetMap

Die Web-App wird statisch über Vercel bereitgestellt und ist aktuell unter `https://huette-dangstetten.vercel.app` erreichbar. Der Browser greift nie direkt auf Neon zu: Der Cloudflare Worker prüft Firebase-ID-Tokens und setzt Datenbankberechtigungen serverseitig durch. Firebase Authentication, Realtime Database und FCM bleiben aktiv; die frühere Firestore-Datenbank wird von der App nicht mehr abgefragt und bleibt bis zur bestätigten Datenparität nur als Backup bestehen. Die Snapshot-Kompatibilität für bisherige Firestore-Listener nutzt derzeit Neon-Abfragen im Fünf-Sekunden-Intervall.

Änderungen an Portal-Datenberechtigungen müssen in `image-worker/src/portal-policy.js` erfolgen; Firebase-Regeln schützen Neon nicht. `database.rules.json` gilt weiterhin ausschließlich für die Firebase Realtime Database. Änderungen an Benachrichtigungstypen müssen zusammen mit der Web-App auch im Cloudflare Worker veröffentlicht werden.

### Offline und Android

Die Android-App wird mit Capacitor als native Android-Hülle gebaut; die App-Oberfläche und benötigte Bibliotheken sind im APK enthalten. Für Entwickler werden Node.js/npm, JDK 21 und ein installiertes Android SDK benötigt. Die Release-App verwendet `de.huette.dangstetten.portal`; das Debug-APK erhält die separate Paket-ID `de.huette.dangstetten.portal.debug`, damit beide Varianten parallel installiert werden können. Die aktuell vorhandene Firebase-Konfiguration ist nur für die Release-ID registriert. Deshalb überspringt ein Debug-Build ohne separate Debug-Appregistrierung das Google-Services-Plugin und deaktiviert native Firebase-Push-Funktionen; der restliche Debug-Build bleibt möglich. Für native Firebase-Funktionen im Debug-Build ist eine eigene Firebase-Android-App mit der `.debug`-Paket-ID samt passenden SHA-1/SHA-256-Zertifikaten erforderlich. Die lokale `google-services.json` ist gitignored und darf nicht eingecheckt werden. Für native GitHub-Anmeldung müssen außerdem der Firebase-GitHub-Anbieter und der OAuth-Callback eingerichtet sein. Der Build übernimmt die App-Version aus `package.json` (`6.2.1` im aktuellen Quellstand). Erzeuge ein lokal installierbares Debug-APK mit:

```sh
npm ci
npm run android:debug
```

`npm run android:debug` führt `npm run build`, `npx cap sync android` und Gradle `assembleDebug` aus. Die Datei liegt danach unter `android/app/build/outputs/apk/debug/app-debug.apk`. Das ist ein Debug-Build, keine für den Play Store signierte Release-Version; eine bereits installierte Release-App kann wegen des anderen Signaturschlüssels nicht damit aktualisiert werden. Für eine erneute native Synchronisierung ohne APK-Build kannst du `npm run android:sync` ausführen und danach `npx cap open android` verwenden. Vercel baut die Web-Version mit `npm run build` in `dist/`.

### Android-Releases und Updates

Android-Releases werden durch versionierte Git-Tags erstellt. Der Tag `vMAJOR.MINOR.PATCH` ist die App-Version (`versionName`); GitHub Actions baut daraus ein signiertes APK und veröffentlicht es als `HuettenPortal.apk` im GitHub Release. Eine installierte Capacitor-App fragt beim Start den neuesten öffentlichen GitHub-Release ab und zeigt nur dann ein Update an, wenn dessen Version neuer ist. Unter **Einstellungen → Android-App** kann die native App die Prüfung manuell wiederholen; im Browser führt dieselbe Schaltfläche zum APK-Download beziehungsweise zur GitHub-Release-Seite, falls noch kein APK angehängt ist. Nach Zustimmung lädt Android das APK herunter und öffnet den System-Installer; Android verlangt weiterhin die Erlaubnis zum Installieren aus dieser Quelle und eine ausdrückliche Bestätigung. Updates können nicht unbemerkt installiert werden.

Vor dem ersten Release muss einmalig ein Android-Signaturschlüssel erstellt und sicher aufbewahrt werden. Erstelle ihn außerhalb des Repositorys und hinterlege die folgenden Werte unter **GitHub → Settings → Secrets and variables → Actions**:

- `ANDROID_KEYSTORE_BASE64`: Ausgabe von `base64 -w 0 "$HOME/huettenportal-signing/huettenportal-release.jks"`;
- `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` und `ANDROID_KEY_PASSWORD`: die Werte des Schlüssels.

Lege den Keystore zum Beispiel außerhalb des Repositorys an und kodiere ihn anschließend für GitHub:

```sh
mkdir -p "$HOME/huettenportal-signing"
keytool -genkeypair -v -keystore "$HOME/huettenportal-signing/huettenportal-release.jks" -alias huettenportal -keyalg RSA -keysize 2048 -validity 10000
base64 -w 0 "$HOME/huettenportal-signing/huettenportal-release.jks"
```

`keytool` fragt interaktiv nach dem Keystore- und Schlüsselpasswort; diese Werte werden `ANDROID_KEYSTORE_PASSWORD` und `ANDROID_KEY_PASSWORD`, der Alias hier ist `huettenportal`. Hinterlege die komplette Base64-Ausgabe als `ANDROID_KEYSTORE_BASE64` in GitHub Actions. Bewahre die `.jks`-Datei und Passwörter dauerhaft sicher auf: Jede weitere APK-Version muss mit demselben Schlüssel signiert sein, sonst verweigert Android das Update. Der Release-Workflow schlägt fehl, solange die vier Actions-Secrets fehlen. Er baut Releases nur bei gültigen Tags und vergibt für Android eine mit jedem Workflow-Lauf steigende `versionCode`.

Der Quellstand hat Version `6.2.1`; ein Release wird erst durch den passenden Git-Tag und den erfolgreichen GitHub-Actions-Lauf veröffentlicht. Das Release muss die Datei `HuettenPortal.apk` enthalten; erst dann können die App-Schaltfläche und der native Update-Checker diese APK anbieten. Ein bisher lokal installiertes Debug-APK hat normalerweise einen anderen Signaturschlüssel als ein Release-APK; für den erstmaligen Wechsel muss die alte App deinstalliert werden, sofern nicht derselbe Schlüssel verwendet wird. Durch eine Deinstallation wird auch der lokale Offline-Cache und die Warteschlange auf diesem Gerät gelöscht.

Offline-Leseergebnisse werden getrennt nach Firebase-UID in IndexedDB gespeichert; pro Nutzer sind maximal 500 Einträge und 32 MB Cache vorgesehen, einzelne Leseergebnisse dürfen höchstens 8 MB groß sein. Beim App-Start werden die sichtbaren Einladungen und Kalendertermine, Mitglieder, Gruppen, Blog, Fotoalbum und Rangliste vorgeladen. Außerdem werden die letzten 50 Nachrichten pro zugänglichem Chatraum geladen. Bei Admins kommen die Admin-Collections für Nutzer, Einladungen, Aufgaben samt Erledigungen, Kasse/Buchungen, Getränkekatalog, Einkaufsliste, Auszeichnungen/Gutscheine und Audit-Logs sowie Budget und Hinweis hinzu. Mitglieder erhalten ihre zugewiesenen Aufgaben und eigenen Erledigungsstatus. Gespeicherte Abfragen werden bei Internetverbindung aktualisiert; gefilterte Adminansichten können aus dem Cache der eigenen UID lokal abgeleitet werden. Das ist keine unbegrenzte Kopie der Neon-Datenbank: sehr große Abfragen, ältere paginierte Verläufe, nicht geladene Anhänge/Medien und Kartenkacheln können online erneut geladen werden. Die erste Anmeldung und der erste vollständige Datenabruf brauchen Internet; danach kann die gespeicherte Firebase-Sitzung zusammen mit dem lokalen Profil die Oberfläche sofort öffnen, während aktuelle Berechtigungen und Daten im Hintergrund geprüft werden.

Schreibvorgänge über die Neon-Datenbank-API werden bei fehlender Verbindung lokal vorgemerkt. Im Android-APK versucht eine dauerhafte Android-WorkManager-Queue, gespeicherte Datenbank-, Push- und Kalenderaufträge nach Wiederherstellung der Verbindung auch bei geschlossener App zu senden. WorkManager erneuert dafür das Firebase-Zugriffstoken; die Queue ist zusätzlich durch Android Keystore verschlüsselt. Android kann Hintergrundarbeit verzögern oder nach einem erzwungenen Beenden/Force-Stop blockieren; dann muss die App wieder geöffnet werden. Der Capacitor Background Runner ist keine Garantie für sofortige Ausführung und wurde nicht als parallele zweite Queue eingebaut. Im Browser werden vorgemerkte Vorgänge synchronisiert, sobald die App wieder geöffnet und online ist. Jeder Auftrag wird beim Worker erneut authentifiziert und autorisiert; abgelehnte oder mit zwischenzeitlichen Serveränderungen kollidierende Aufträge werden nicht blind angewendet und müssen geprüft werden. Nutzerbezogene Aufträge werden nicht mit einer anderen UID synchronisiert.

Änderungen an bereits geladenen Neon-Datensätzen werden lokal sofort in den aktiven Listen und Detailansichten dargestellt. Offline versendete Chat-Textnachrichten stehen direkt im Chat und tragen bis zur Bestätigung durch den Server eine kleine Uhr statt eines Zustellstatus. Offline gelöschte Nachrichten und Gastkonten verschwinden ebenfalls sofort aus der aktuellen Ansicht. Bei erfolgreicher Synchronisierung werden für vorgemerkte Benachrichtigungsaufträge die Empfänger-Einstellungen erneut geprüft und anschließend Push oder E-Mail gemäß Konfiguration versendet. Erstellen, Ändern und Löschen von Einladungen und allgemeinen Terminen werden ebenfalls vorgemerkt: Eine Einladung oder ein allgemeiner Termin für alle wird im gemeinsamen Google Kalender angelegt, aktualisiert oder gelöscht; gezielte Termine bleiben außerhalb dieses gemeinsamen Kalenders. Google ruft persönliche iCalendar-Abos weiterhin nach eigenem Zeitplan ab. Bilder, Videos und andere Anhänge benötigen beim Senden weiterhin eine Internetverbindung.

Die lokale Vorschau gilt für Schreibvorgänge über den Neon-Adapter und bereits geladene Abfragen; sie ist keine vollständige Kopie der Datenbank. Das Offline-Banner zeigt die Zahl der vorgemerkten Aufträge. Snapshot-Listener bleiben bei vorübergehenden Verbindungsfehlern aktiv und laden nach Wiederverbindung erneut.

Die dauerhafte Android-Queue umfasst Neon-Schreibvorgänge, Push-Aufträge und Kalenderaktionen. Datei-Uploads, Chat-Anhänge, Presence und weitere direkte Netzwerkaktionen benötigen weiterhin Internet; Empfänger-Push wird nur versendet, wenn deren Einstellung und FCM-Konfiguration dies erlauben. Die IndexedDB-Kopie des Portal-Caches und die Browser-Warteschlange sind nicht separat verschlüsselt; nutze auf gemeinsam verwendeten Geräten eine Bildschirmsperre und melde dich nach Abschluss der Synchronisierung ab. Der Offline-Status erscheint als schmale Leiste, die Menübedienung nicht blockiert.

In der Android-App verwendet die Spracheingabe den nativen Android-Spracherkennungsdienst; die Berechtigung wird beim ersten Start der Spracheingabe abgefragt. Verfügbarkeit und Offline-Erkennung hängen vom installierten Android-Sprachdienst und dessen Sprachpaketen ab. Im Browser bleibt die vorhandene Web-Spracheingabe verfügbar, wenn der Browser sie unterstützt.

### Medien-Uploads

Alle neuen Uploads gehen über den Cloudflare Worker nach B2. Dateien werden nicht direkt aus dem Browser in einen Bucket geschrieben; PostgreSQL speichert nur Metadaten und Objektverweise, nicht den Dateiinhalt.

| Upload-Inhalt | Zielspeicher |
| --- | --- |
| Alle neuen Medien-Uploads in allen Kategorien (Profil, Blog, Gutschein, Auszeichnung, statische Grafiken, Chat, Album, Event und Video) | Backblaze B2 |
| Bereits registrierte Medien | Provider laut `media_files` (Neon Object Storage oder Backblaze B2) |
| Noch nicht migrierte historische Dateien | Vorhandener GitHub-Legacy-Eintrag oder bestehende externe Referenz, sofern vorhanden |

Neue Uploads werden immer in B2 abgelegt; bereits migrierte Dateien behalten ihren in `media_files` registrierten Provider. Altdateien werden nicht automatisch verschoben. Details zu Secrets, Schema, optionaler Altmedien-Migration und Rollout stehen in der [B2-Einrichtungsanleitung](DOCUMENTATION/BACKBLAZE-SETUP.md) und der technischen [Medienablage-Dokumentation](image-worker/MEDIA-STORAGE.md).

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

Die Neon-Produktionsdatenbank wird über `.neon` ausgewählt. Die Migrationen `0001_portal_documents.sql` bis `0003_portal_document_transactions.sql` richten die aktive `portal_documents`-Ablage ein; `0002` kopiert Dokumente aus `raw_*`-Importtabellen. `0007_offline_mutation_receipts.sql` ergänzt dauerhafte Request-Belege, damit ein nach einem Verbindungsabbruch erneut gesendeter Offline-Schreibvorgang nicht doppelt ausgeführt wird. Sichere die Datenbank und bestätige vor dem Ausführen, dass `DATABASE_URL` auf den gewünschten Neon-Produktionsbranch zeigt; verwende die **direkte, ungepoolte** Migrationsverbindung aus dem Neon-Dashboard, nicht die gepoolte Worker-URL:

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f image-worker/migrations/0007_offline_mutation_receipts.sql
```

Die Migration muss vor dem Worker-Deployment angewendet werden. Danach `cd image-worker && npx wrangler deploy`; Frontend-Änderungen werden separat über Vercel veröffentlicht. Der Worker verwendet ausschließlich `portal_documents` und `portal_collection_versions`, nicht die zusätzlich erzeugten normalisierten Tabellen wie `public.users` oder `public.messages`.

So führst du die Migration aus: Installiere bei Bedarf den PostgreSQL-Client (`psql`), kopiere im Neon-Dashboard **Connect → Direct connection** die Verbindungszeichenfolge des richtigen Branches. Führe im Repository-Hauptordner aus; die Eingabe wird nicht im Terminal angezeigt und landet nicht im Shell-Befehl:

```sh
read -r -s -p "Direkte Neon-DATABASE_URL: " DATABASE_URL
printf '\n'
export DATABASE_URL
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f image-worker/migrations/0007_offline_mutation_receipts.sql
unset DATABASE_URL
```

Die Option `ON_ERROR_STOP=1` bricht bei einem SQL-Fehler ab. Die Migration erstellt/verändert ausschließlich die Offline-Quittungstabelle und die dazugehörige Funktion; sie löscht keine Portal-Datensätze. Führe sie für den produktiven Branch vor dem Worker-Deploy aus und speichere die Verbindungszeichenfolge weder im Repository noch in einem Chat oder Screenshot.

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

Web und native Android-App verwenden getrennte Registrierungen. **Web-Push** verwendet `firebase-messaging-sw.js` und den öffentlichen VAPID-Schlüssel; ein Admin hinterlegt den Schlüssel in der App-Konfiguration, und Mitglieder erlauben Push im Browser und aktivieren es im Profil. **Android-Push** verwendet Capacitor `@capacitor/push-notifications` und Firebase Cloud Messaging (FCM); für Android wird kein VAPID-Schlüssel verwendet. Der Android-Token wird dedupliziert unter `users/{uid}.pushTokens` gespeichert und beim Kontowechsel nicht zwischen Nutzern geteilt. Der Notification-Worker versendet beide Kanäle per FCM HTTP v1 und entfernt Tokens, die Google als ungültig meldet. Bei Android öffnen Benachrichtigungslinks das passende Portal und gegebenenfalls den betroffenen Termin.

Für natives Android-FCM:

1. Öffne in der [Firebase Console](https://console.firebase.google.com/) das bestehende Projekt `huette-dangstetten-3a737` und prüfe unter **Projekteinstellungen → Allgemein → Deine Apps**, dass eine Android-App mit der Paket-ID `de.huette.dangstetten.portal` existiert.
2. Lade für genau diese Release-Android-App die `google-services.json` herunter und lege sie lokal unter `android/app/google-services.json` ab. Diese Konfiguration deckt die Release-Paket-ID ab. Für natives Firebase im Debug-Build brauchst du zusätzlich eine separate Firebase-Appregistrierung für `de.huette.dangstetten.portal.debug`; ohne sie deaktiviert das Debug-Build native Firebase-Push-Funktionen und überspringt das Google-Services-Plugin. Benenne die lokale Datei nicht um und committe sie nicht; sie wird absichtlich von Git ignoriert.
3. Der Release-Workflow baut die APK in GitHub Actions und benötigt zusätzlich das Actions-Secret `ANDROID_GOOGLE_SERVICES_JSON_BASE64`. Erzeuge den Wert im Projekt-Hauptordner mit `base64 -w 0 android/app/google-services.json` und hinterlege die vollständige Ausgabe unter **GitHub → Settings → Secrets and variables → Actions → New repository secret** mit genau diesem Namen. Die Ausgabe nicht in Git committen oder öffentlich teilen.
4. Für signierte Releases müssen außerdem `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` und `ANDROID_KEY_PASSWORD` als GitHub-Actions-Secrets gesetzt sein. `ANDROID_KEYSTORE_BASE64` ist die Base64-Ausgabe des dauerhaft aufzubewahrenden Release-Keystores; ohne dieselbe Signatur kann Android spätere APKs nicht als Update installieren.
5. Für `FIREBASE_SERVICE_ACCOUNT_JSON` öffne **Firebase Console → Projekteinstellungen → Dienstkonten → Firebase Admin SDK → Neuen privaten Schlüssel generieren**. Die heruntergeladene JSON-Datei enthält einen privaten Schlüssel. Stelle in der Google Cloud Console unter **IAM & Verwaltung** sicher, dass das Servicekonto die Rolle **Firebase Cloud Messaging API Admin** (oder eine gleichwertige Berechtigung zum Senden von FCM-Nachrichten) besitzt. Dann im Ordner `image-worker/` `npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON` ausführen und den kompletten JSON-Inhalt nur in die Wrangler-Eingabe einfügen. Wrangler speichert den Wert als Cloudflare-Secret; er wird nicht in `wrangler.toml` eingetragen und kann später nicht als Klartext aus Cloudflare zurückgelesen werden. Eine lokal vorhandene Datei namens `huette-dangstetten-3a737-firebase-adminsdk-…json` könnte bereits ein solcher Schlüssel sein: prüfe lokal, dass sie zum richtigen Firebase-Projekt gehört, und poste oder committe ihren Inhalt niemals.
6. `FIREBASE_PROJECT_ID` ist im aktuellen `image-worker/wrangler.toml` bereits als Worker-Variable `huette-dangstetten-3a737` eingetragen; es ist bei dieser Konfiguration kein zusätzliches Secret. Der Worker braucht außerdem `DATABASE_URL` als Cloudflare-Secret: nimm dafür im Neon-Dashboard **Connect** die gepoolte Verbindungszeichenfolge des richtigen Branches. Die Migration `0007_offline_mutation_receipts.sql` benötigt dagegen die direkte, ungepoolte Neon-Verbindung und muss auf dem produktiven Branch vor dem Worker-Deploy angewendet sein. Danach im Ordner `image-worker/` `npx wrangler deploy` ausführen.
7. Wenn Konfiguration, Migration und Worker bereit sind, baue später lokal mit `npm ci` und `npm run android:debug`; das APK liegt unter `android/app/build/outputs/apk/debug/app-debug.apk`. Installiere es mit `adb install -r android/app/build/outputs/apk/debug/app-debug.apk` (bei abweichendem Signaturschlüssel muss die vorhandene App vorher deinstalliert werden). Melde dich auf dem Gerät an, aktiviere Push unter **Profil/Einstellungen**, erlaube Android-Benachrichtigungen und sende eine Test-Push.

**Was die GitHub-Secrets bedeuten:** `ANDROID_GOOGLE_SERVICES_JSON_BASE64` ist die Base64-Darstellung der Firebase-Konfigurationsdatei aus Schritt 2; sie ist nicht der Service-Account-Schlüssel für den Worker. Im Repository-Hauptordner zeigt `base64 -w 0 android/app/google-services.json` den Wert, den du unter **GitHub-Repository → Settings → Secrets and variables → Actions → New repository secret** unter exakt diesem Namen speicherst. Die vier `ANDROID_KEYSTORE_*`-/`ANDROID_KEY_*`-Secrets kommen aus deinem Android-Release-Keystore: `ANDROID_KEYSTORE_BASE64` ist dessen Base64-Inhalt; `ANDROID_KEYSTORE_PASSWORD` ist das Keystore-Passwort, `ANDROID_KEY_ALIAS` der beim Erstellen gewählte Alias und `ANDROID_KEY_PASSWORD` das Passwort des Alias-Schlüssels. Erzeuge den Keystore einmal mit dem zuvor beschriebenen `keytool`-Befehl **außerhalb des Repositorys**, sichere Datei und Passwörter dauerhaft und verwende denselben Schlüssel für alle Updates. Der Worker-Service-Account, seine JSON-Datei und die Android-Signaturdatei sind drei verschiedene Dinge und dürfen nicht miteinander verwechselt werden.

Die `google-services.json` aktiviert das Google-Services-Gradle-Plugin. Ohne sie wird native FCM-Registrierung nicht konfiguriert. Weder ein Gradle-Build noch ein Firebase-Regel-Deployment richtet Worker-Secret oder Neon-Migration automatisch ein.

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
- `android/releases/HüttenPortal.apk` – vorhandene Release-APK; Debug-Builds liegen separat unter `android/app/build/outputs/apk/debug/`
- `DOCUMENTATION/HELP.md` – ausführliche Benutzerhilfe
- `DOCUMENTATION/CHANGELOG.md` – Änderungsverlauf
- `image-worker/README.md` – Worker-Einrichtung

## Projekt-Credits

Das HüttenPortal wird von [MasterX185](https://github.com/MasterX185) entwickelt. Danke an die Projekte und Anbieter, deren Werkzeuge und Dienste die App ermöglichen:

| Credit | Verwendung |
| --- | --- |
| [kurdanfell auf Flaticon](https://www.flaticon.com/de/kostenlose-icons/hutte) | Hütten-Icon |
| [Capacitor](https://capacitorjs.com/) von Ionic | Native Android-App |
| [Firebase](https://firebase.google.com/) | Authentifizierung, Realtime Database und Cloud Messaging |
| [Neon](https://neon.tech/) | PostgreSQL-Datenbank |
| [Cloudflare Workers](https://developers.cloudflare.com/workers/) | Authentifizierte Backend-API |
| [Backblaze B2](https://www.backblaze.com/cloud-storage) | Speicher für neue Medien-Uploads |
| [GIPHY](https://giphy.com/) | GIF- und Sticker-Suche im Chat; Nutzung gemäß [GIPHY-Bedingungen](https://developers.giphy.com/terms/) |
| [Leaflet](https://leafletjs.com/) und [OpenStreetMap](https://www.openstreetmap.org/copyright) | Kartenoberfläche und Kartendaten |

Der Quellcode steht unter der MIT-Lizenz; siehe [LICENSE](LICENSE). Die Credits der jeweils eingebundenen Drittanbieter und Ressourcen gelten zusätzlich zu dieser Projektlizenz.
