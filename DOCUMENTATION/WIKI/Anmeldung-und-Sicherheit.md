<div align="center">
  <img src="../../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Anmeldung und Kontosicherheit

## Konto erstellen und anmelden

Du kannst dich mit E-Mail-Adresse und Passwort registrieren oder einen auf der Anmeldeseite angebotenen Anbieter wie Google oder GitHub verwenden. Bei einer Passwortregistrierung wird eine Bestätigungs-E-Mail verschickt. Bestätige die Adresse, damit Kontofunktionen wie die Zwei-Faktor-Authentifizierung verfügbar sind.

Wenn du dein Passwort vergessen hast:

1. Trage auf der Anmeldeseite deine E-Mail-Adresse ein.
2. Klicke auf **Passwort vergessen?**.
3. Öffne den Link aus der E-Mail und vergebe ein neues Passwort.

Wenn ein Anbieter-Popup im Browser nicht aufgeht, erlaube Popups für das Portal und prüfe Erweiterungen, die Anmeldung oder Weiterleitungen blockieren. In der Android-App verwendet GitHub stattdessen den nativen Anmeldeweg.

In der Android-App startet GitHub die native Firebase-Anmeldung außerhalb des WebViews. Dafür muss `android/app/google-services.json` die installierte Paket-ID (`de.huette.dangstetten.portal` für Release, `de.huette.dangstetten.portal.debug` für Debug) enthalten; hinterlege für die jeweiligen Signaturschlüssel auch SHA-1 und SHA-256 im Firebase-Projekt. Aktiviere GitHub unter Firebase Authentication und verwende in der GitHub-OAuth-App die dort angezeigte Firebase-Callback-URL. Nach dem Ändern der Konfiguration muss die App neu synchronisiert, gebaut und installiert werden. Eine fehlende Android-Konfiguration wird in der App als konkrete Fehlermeldung angezeigt. Für die sichere Sitzungsübergabe benötigt der Worker außerdem die Secrets `FIREBASE_PROJECT_ID` und `FIREBASE_SERVICE_ACCOUNT_JSON`.

## Erste Schritte im Portal

Nach der ersten Registrierung zeigt das Portal eine kurze geführte Tour mit Pfeilhinweisen zu Startseite, Einladungen, Chat und Hilfe. Über **Weiter** beziehungsweise **Zurück** kannst du dich durch die Schritte bewegen; mit **Überspringen** beendest du die Tour. Sie wird pro Konto gespeichert und erscheint nach dem Abschluss nicht erneut.

## Zwei-Faktor-Authentifizierung (TOTP)

Das Portal unterstützt zeitbasierte Einmalcodes (TOTP) aus einer Authenticator-App. Die Anmeldung benötigt nach der Aktivierung zusätzlich zum ersten Anmeldefaktor den aktuellen sechsstelligen Code.

### Aktivierung

1. Melde dich an und bestätige deine E-Mail-Adresse.
2. Öffne **Einstellungen** → **Zwei-Faktor-Authentifizierung**.
3. Wähle die erneute Bestätigung über Passwort, Google oder GitHub. Bei Passwortanmeldung gib dein aktuelles Passwort ein.
4. Übertrage den angezeigten geheimen Schlüssel oder die Einrichtungs-URI in eine TOTP-Authenticator-App.
5. Gib einen aktuellen sechsstelligen Code ein und bestätige die Aktivierung.

Der Schlüssel wird nicht an einen QR-Code-Dienst oder andere Dritte übermittelt. Verwahre ihn während der Einrichtung vertraulich und lösche ihn anschließend aus Zwischenablage, Downloads oder Screenshots.

### Bei der nächsten Anmeldung

Nach Passwort oder Anbieteranmeldung fragt das Portal nach dem TOTP-Code. Gib den gerade gültigen Code ein. Bei mehreren Authenticatoren kannst du den passenden Faktor auswählen.

### Faktor entfernen und Wiederherstellung

Unter **Einstellungen** kannst du einen angemeldeten Faktor nach erneuter Bestätigung entfernen. Wenn du dein Gerät verlierst und dich nicht mehr anmelden kannst, wende dich an das Admin-Team. Es gibt keine SMS-Wiederherstellung oder ausgegebenen Wiederherstellungscodes. Bewahre deshalb den Zugang zu deiner Authenticator-App sicher auf.

## Darstellung und Navigation

**Wald & Hütte** ist das Standarddesign. In **Erscheinungsbild** kannst du ein anderes Design wählen und den hellen oder dunklen Modus verwenden. Die Auswahl wird für dein Konto gespeichert.

Über das Menü erreichst du Startseite, Einladungen, Blog, Fotoalbum, Rangliste, Nutzer, Chat, Einstellungen, Aufgaben und Hilfe. Alternativ kannst du die untere Navigationsleiste konfigurieren. Die Browser-Zurück-Taste navigiert durch zuvor geöffnete App-Bereiche.

## Profil und Benachrichtigungen

Im Profil kannst du dein Profilbild, deine E-Mail-Adresse sowie E-Mail- und Push-Benachrichtigungen verwalten. Push-Mitteilungen benötigen die Browser-Berechtigung und können zusätzlich vom Betriebssystem eingeschränkt werden.

Wähle für E-Mail und Push jeweils die Kategorien aus, über die du informiert werden möchtest. Benachrichtigungseinstellungen ändern keine Zugriffsrechte auf Portalbereiche.
