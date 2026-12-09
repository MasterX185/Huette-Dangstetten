# Technik, Datenschutz und Support

## Technischer Aufbau

- Die Web-App besteht aus HTML, CSS und JavaScript-Modulen.
- Firebase Authentication verwaltet Anmeldungen; Cloud Firestore und Realtime Database speichern App-Daten.
- Cloud Messaging stellt Browser-Push bereit.
- Ein Cloudflare Worker verarbeitet private Bilder und E-Mail-Aufträge.
- Das Projekt wird als statische Website ausgeliefert.

Der Bild-Worker speichert auch Auszeichnungs-Thumbnails privat. Uploads für diesen Bildzweck sind auf Admins beschränkt; angemeldete Mitglieder laden die Thumbnails über den authentifizierten Bildabruf.

## Berechtigungen und Änderungen

Die App-Oberfläche blendet nicht verfügbare Admin-Funktionen aus; dies allein ist keine Zugriffskontrolle. Firestore Security Rules und serverseitige Worker-Prüfungen müssen Berechtigungen unabhängig durchsetzen.

Änderungen an Datenfeldern müssen zusammen mit den passenden Firestore-Regeln geprüft werden. Regeländerungen werden nicht automatisch durch eine Veröffentlichung der statischen Website übernommen. Authentifizierungs-Konfiguration – insbesondere TOTP-MFA – ist eine separate Firebase-Projekteinstellung.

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
4. Bei Kasse oder Berechtigungen: Hüttenfest, Nutzer, Produktstatus und Admin-Zuweisung überprüfen.
5. Sende dem Admin-Team eine kurze Problembeschreibung, Browser und ungefähre Uhrzeit. Teile niemals Passwörter, TOTP-Codes, geheime Schlüssel oder Service-Account-Dateien.

## Support

- E-Mail: [huette-dangstetten@gmx.de](mailto:huette-dangstetten@gmx.de)
- Repository: [MasterX185/Huette-Dangstetten](https://github.com/MasterX185/Huette-Dangstetten)
- [Benutzerhilfe im Repository](https://github.com/MasterX185/Huette-Dangstetten/blob/main/DOCUMENTATION/HELP.md)
