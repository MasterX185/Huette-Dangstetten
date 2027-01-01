<div align="center">
  <img src="../../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Technik, Datenschutz und Support

## Technischer Aufbau

- Die Web-App besteht aus HTML, CSS und JavaScript-Modulen.
- Neon PostgreSQL ist die maßgebliche Datenbank für Portal- und Chatdaten. Der Browser greift ausschließlich über den authentifizierten Cloudflare Worker auf Neon zu.
- Firebase Authentication verwaltet die Anmeldung. Die Firebase Realtime Database wird nur für Live-Presence und Tippstatus verwendet; Firebase Cloud Messaging (FCM) liefert Browser-Push.
- Private Medien liegen je nach Kategorie in Neon Object Storage oder Backblaze B2 und werden ausschließlich über den Worker abgerufen. Der Browser greift nicht direkt auf die Buckets zu.
- Der Cloudflare Worker prüft Datenbankberechtigungen und verarbeitet private Medien sowie E-Mail-Aufträge.
- Das Projekt wird als statische Website ausgeliefert.

## Android-App für Entwickler bauen

Voraussetzungen sind Node.js/npm, JDK 21 und ein eingerichtetes Android SDK. Die Firebase Android-App muss im Firebase-Projekt mit der Paket-ID `de.huette.dangstetten.portal` registriert sein; lade deren `google-services.json` nach `android/app/google-services.json`. Diese Datei ist lokal und wird von Git ignoriert. Prüfe, dass sie die richtige Firebase-App enthält, bevor du Push testen möchtest.

Im Repository-Hauptverzeichnis kannst du die Abhängigkeiten installieren und das Debug-APK bauen:

```sh
npm ci
npm run android:debug
```

Der Befehl baut die Web-Oberfläche, synchronisiert Capacitor und führt Gradle `assembleDebug` aus. Das APK liegt unter `android/app/build/outputs/apk/debug/app-debug.apk`; seine `versionName` kommt aus `package.json` (aktuell `6.2.0`). `npm run android:sync` baut/synchronisiert die Web-Dateien ohne APK; anschließend öffnet `npx cap open android` das Projekt in Android Studio.

Für einen veröffentlichten Release wird nicht das lokale Debug-APK verwendet: Der GitHub-Actions-Workflow baut bei einem Tag wie `v6.2.0` ein signiertes APK. Vor dem ersten Release müssen die vier Signaturwerte `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` und `ANDROID_KEY_PASSWORD` als GitHub-Actions-Secrets eingerichtet sein. Die Release-Build-Schritte und Installationshinweise stehen in der [README](../../README.md#android-releases-und-updates).

Der Bild-Worker speichert auch Auszeichnungs-Thumbnails privat. Uploads für diesen Bildzweck sind auf Admins beschränkt; angemeldete Mitglieder laden die Thumbnails über den authentifizierten Bildabruf.

## Berechtigungen und Änderungen

Die App-Oberfläche blendet nicht verfügbare Admin-Funktionen aus; dies allein ist keine Zugriffskontrolle. Zugriffe auf Neon-Daten prüft der Worker anhand von `image-worker/src/portal-policy.js`; Datenbankänderungen werden über die versionierten SQL-Migrationen verwaltet. `database.rules.json` gilt nur für die Firebase Realtime Database (Presence und Tippstatus). Die frühere Firestore-Datenbank wird von der App nicht mehr verwendet und bleibt bis zur bestätigten Datenparität als Backup bestehen; ihre Sicherheitsregeln schützen nicht die Neon-Portal-Datenbank.

Änderungen an Portal-Datenfeldern müssen zusammen mit `image-worker/src/portal-policy.js`, dem Neon-Schema und passenden Migrationen geprüft werden. Änderungen an Realtime-Database-Daten müssen zu `database.rules.json` passen. Authentifizierungs-Konfiguration – insbesondere TOTP-MFA – ist eine separate Firebase-Projekteinstellung.

Das einmalige Aktivierungsskript `npm run setup:mfa` schaltet den TOTP-Anbieter für das konfigurierte Firebase-Projekt frei. Es benötigt eine lokale Service-Account-Datei über `FIREBASE_SERVICE_ACCOUNT_PATH` oder Application Default Credentials sowie die nötige Berechtigung für Firebase Authentication. Die Datei und Zugangsdaten dürfen nicht eingecheckt oder geteilt werden. Die Aktivierung schaltet die Option für Konten frei, meldet aber nicht automatisch Nutzer für einen zweiten Faktor an; Mitglieder richten ihren eigenen Faktor in den Portal-Einstellungen ein.

## Datenschutz und Geheimnisse

- Niemals Firebase-Service-Account-Dateien, private Tokens, Passwörter oder SMTP-Zugangsdaten committen.
- Private E-Mail-Aufträge enthalten personenbezogene Empfängerinformationen und gehören nur in ein privates Repository.
- Der TOTP-Einrichtungsschlüssel ist wie ein Passwort zu behandeln.
- Logs und Fehlermeldungen vor dem Teilen auf E-Mail-Adressen, IDs und andere personenbezogene Daten prüfen.
- Buchungen und Auszeichnungen ersetzen keine medizinische oder steuerliche Beratung.

## Hilfe und Fehlerbehebung

1. Lade das Portal neu und kontrolliere, ob die Internetverbindung stabil ist.
2. Bei Anmeldung: Popups und Weiterleitungen für die Portal-Adresse erlauben; bei MFA die Uhrzeit des Geräts automatisch synchronisieren.
3. Bei Push: Browserberechtigung und Benachrichtigungseinstellungen des Betriebssystems prüfen.
4. Bei nicht ladenden Medien zuerst den Netzwerkfehler des Worker-Aufrufs prüfen: `/media-url` mit `404` deutet meist auf einen fehlenden/falschen Neon-Chatverweis oder fehlende Raum-Berechtigung; `502` deutet auf Worker-, Neon-Metadaten- oder Storage-Konfiguration hin. Die Browser-CORS-Einstellung des B2-Buckets ist nicht erforderlich, solange die App ausschließlich den Worker-Endpunkt verwendet.
5. Bei Kasse oder Berechtigungen: Hüttenfest, Nutzer, Produktstatus und Admin-Zuweisung überprüfen.
6. Sende dem Admin-Team eine kurze Problembeschreibung, Browser, HTTP-Status und ungefähre Uhrzeit. Teile niemals Passwörter, TOTP-Codes, geheime Schlüssel oder Service-Account-Dateien.

## Support

- E-Mail: [huette-dangstetten@gmx.de](mailto:huette-dangstetten@gmx.de)
- Repository: [MasterX185/Huette-Dangstetten](https://github.com/MasterX185/Huette-Dangstetten)
- [Benutzerhilfe im Repository](https://github.com/MasterX185/Huette-Dangstetten/blob/main/DOCUMENTATION/HELP.md)
