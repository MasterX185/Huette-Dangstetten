<div align="center">
  <img src="../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Changelog

Alle wichtigen Änderungen am HüttenPortal werden hier dokumentiert[cite: 7].

Das Format orientiert sich an [Keep a Changelog](https://keepachangelog.com/de/1.1.0/)[cite: 7].

## [Unreleased]

### Hinzugefügt

- Android-GitHub-Anmeldung zeigt den Startstatus an und meldet fehlende native Firebase-Konfiguration mit Paket-ID-Hinweis.
- Native Android-Registrierung über Capacitor FCM mit Konto-gebundener Tokenpflege, Berechtigungsabfrage, Hintergrund-/Vordergrund-Empfang und sicheren Links zu Einladungen und Kalenderterminen.
- Admin-Daten werden beim Start des angemeldeten Admin-Portals zusätzlich in den UID-getrennten Offline-Cache vorgeladen; der Einstellungsbereich nennt Capacitor in den Credits.
- Optionale Endzeit und Ort für Einladungen und allgemeine Kalendertermine, inklusive Google-Calendar-Sync und iCalendar-Feed.
- Kalender-Erstellen, -Ändern und -Löschen werden offline vorgemerkt und in der Android-App zusätzlich über die vorhandene WorkManager-Queue wiederholt; native Kopieraktionen verwenden das Capacitor-Clipboard-Plugin.
- Gespeicherte Profile können den Portal- und Admin-Start sofort anzeigen, während Profil und Rolle im Hintergrund aktualisiert werden; gefilterte Ansichten werden aus dem UID-getrennten vollständigen Collection-Cache aufgebaut.
- Offline vorgemerkte Datenbankänderungen erscheinen sofort in Chat- und Listenansichten; Chatnachrichten zeigen bis zur Synchronisierung eine Uhr. Cache-Abfragen werden beim App-Start aktualisiert, und Listener bleiben bei kurzfristigen Netzwerkfehlern aktiv.
- Android-APK-Download und manuelle Updateprüfung unter den Profileinstellungen ergänzt; lokale Entwickler-Builds und der geplante Release `v6.2.0` dokumentiert.
- Persönliche Startseite mit Überblick über ungelesene Nachrichten, unbeantwortete Einladungen und bestätigte anstehende Termine.
- Frühere Erweiterung der Designbibliothek um Farb- und Layoutpresets; die aktuelle kuratierte Auswahl umfasst 38 Designs. Hell- und Dunkelmodus sind keine zusätzlichen Designs; eine Übersicht steht im Wiki.
- Datenschutzbeschränkte Portal-Kalenderansicht mit persönlichen, schreibgeschützten ICS-Abos; Sichtbarkeit richtet sich nach Rolle und Termin-Zielgruppe. Admins können unabhängige Termine für alle oder ausgewählte Mitglieder erstellen; nur Termine für alle werden mit dem gemeinsamen Google Kalender synchronisiert.
- Allgemeine Kalendertermine erzeugen keine Einladung oder RSVP-Abfrage. Die jeweils berechtigte Zielgruppe erhält Benachrichtigungsaufträge; E-Mail und Push folgen den persönlichen Einstellungen, reguläre E-Mails außerdem dem globalen E-Mail-Schalter.
- Admin-Newsletter unabhängig von Blogbeiträgen: Admins wählen Empfänger aus, der Worker prüft Newsletter-Opt-in und E-Mail-Einstellung erneut und archiviert den Auftrag im privaten E-Mail-Repository. Das Profil erklärt, wie Mitglieder den Newsletter freiwillig abonnieren; auswählbar sind abonnierte Konten mit gültiger E-Mail-Adresse.
- Registrierung durch serverseitig geprüfte Google-reCAPTCHA-v3-Tokens geschützt.
- Umschaltbare kompakte Bottom-Navigation; die Einstellung wird pro Nutzer in Firestore gespeichert.
- „Wald & Hütte“ bleibt das Standarddesign; alle Designs unterstützen helle und dunkle Darstellung.
- Ausnahmeliste für den E-Mail-Versand: ausdrücklich konfigurierte Empfänger können auch bei global pausiertem Versand E-Mails erhalten.
- Kennzahlenauswahl und Balken-, Säulen- oder Kuchendiagramm für persönliche Statistiken je Hüttenfest.
- Lagerverwaltung mit manueller Inventur, automatischem Abzug nicht stornierter Getränkeausgaben und 90-Tage-Verbrauchsprognose.
- Finanzübersicht für Kassenumsätze, bekannte Getränkekosten und getrennt ausgewiesene Einkaufslistenwerte.
- Fotoalbum für angemeldete Mitglieder mit sofortiger Veröffentlichung und Löschrecht für Uploader oder Admins.
- Registrierungsgutschein mit Bestätigungs-Popup und Anzeige aktiver Gutscheine samt Fortschritt auf der Startseite.

### Geändert

- Designauswahl auf 38 gepflegte Designs (18 Grund-/Plattformdesigns und 20 Presets) gekürzt; nicht mehr verfügbare gespeicherte Designs fallen auf „Wald & Hütte“ zurück.
- Chat-Lesestatus wird getrennt vom Profil in der privaten Sammlung `users/{uid}/chatReads` gespeichert.
- Cloudflare Worker und privates E-Mail-Repository verwenden dieselbe `EMAIL_ALWAYS_ALLOWED_RECIPIENTS`-Liste; bei pausiertem Versand werden ausschließlich passende Empfänger versendet.
- Nicht in der unteren Navigationsleiste ausgewählte Bereiche bleiben im Seitenmenü erreichbar.
- Browser- und Android-Zurücknavigation durchläuft die App-Bereiche sowie Menü- und mobile Chat-Ansichten über den History-Stack.
- Neue Profil-, Blog-, Chat- und Albumfotos werden im privaten GitHub-Repository gespeichert und nur über Firebase-authentifizierte Worker-Anfragen ausgeliefert.
- Die Auszeichnungsverwaltung zeigt auch Getränke an, die nicht als alkoholfrei markiert oder archiviert sind, und kennzeichnet, warum sie nicht auswählbar sind.
- Liquid Glass wurde aus der Designauswahl entfernt; alte gespeicherte Auswahlen fallen auf „Wald & Hütte“ zurück.

### Behoben

- Die gespeicherte Reihenfolge der unteren Navigation wird nun auch auf die sichtbaren Schaltflächen und das Überlaufmenü angewendet.
- Ungültige FCM-Tokens werden aus dem Nutzerprofil entfernt, ohne erfolgreich zugestellte Pushes durch einen HTTP-Fehler unnötig erneut zu versenden.
- Das Löschen von Einladungen und allgemeinen Terminen entfernt auch den vorhandenen Eintrag im gemeinsamen Google Kalender.
- Liquid Glass überschreibt nicht länger die Positionierung von Menü und App-Leiste: Das Menü bleibt viewport-hoch fixiert, die App-Leiste sticky.

### Geplant

- Weitere Optimierungen der mobilen Chatansicht[cite: 7]
- Erweiterte Profilbild-Verwaltung[cite: 7]

## [2026-09-17]

### Behoben

- **E-Mail-Button-Darstellung:** Leere Action-Buttons (`href=""`) in E-Mails bei fehlenden Links (z. B. bei Blogbeiträgen oder Einladungen ohne Standort) behoben[cite: 6].
- Dynamische Steuerung der Button-Sichtbarkeit (`maps_display`, `status_display`) via Inline-CSS im Cloudflare Worker (`index.js`) und EmailJS-Template integriert[cite: 6].

## [2026-09-13]

### Hinzugefügt

- Public Event-Anfragesystem für Gäste ohne Account über ein modales Formular[cite: 7, 8].
- Generierung und Verwaltung von Anfrage-Schlüsseln (`accessKey`) für Gäste zur Statusabfrage und Kommunikation[cite: 7, 8].
- Cloudflare Worker Endpunkt `/event-request` zur sicheren serverseitigen Verarbeitung von Event-Anfragen und Gastnachrichten[cite: 6, 7].
- Admin-Verwaltung für Event-Anfragen in einem zwei-spaltigen Grid-Layout[cite: 7, 8].
- Statusverwaltung (*Neu*, *In Prüfung*, *Angenommen*, *Abgelehnt*) und Notizfunktion für Event-Anfragen[cite: 7, 8].
- Dynamische Einbettung der GitHub-Dokumentation `DOCUMENTATION/HELP.md` im Hilfe-Tab sowie in einem eigenen Login-Modal[cite: 7, 8].
- Zentriertes Fadenkreuz-Overlay (`.map-crosshair`) für die präzise Standortauswahl auf Leaflet-Karten[cite: 7, 8].

### Geändert

- Hilfefunktion über ein eigenes Modal (`#help-modal`) direkt auf dem Login-Bildschirm zugänglich gemacht[cite: 7, 8].
- Einheitliches Button-Design (`.btn-primary`, `.btn-secondary`, `.small-btn`, `.btn-danger`) über die gesamte Anwendung hinweg umgesetzt[cite: 7, 8].
- Profil-Badges und Tag-Anzeigen in Chatnachrichten und Benutzerlisten integriert[cite: 7, 8].
- Mobile Navigation für Chats mit Zurück-Button-Optimierung verbessert[cite: 7, 8].

### Behoben

- Fehler beim Öffnen der Hilfe-Anleitung auf dem Anmeldebildschirm behoben[cite: 7, 8].
- Abweichende URLs zwischen HTML-Links und JavaScript-Fetching für die Hilfedokumentation vereinheitlicht[cite: 7, 8].

## [2026-09-11]

### Hinzugefügt

- Blog-Bereich für eingeloggte Nutzer[cite: 7]
- Admin-Blogeditor mit Markdown-Formatierung[cite: 7]
- Überschriften, Untertitel, Zitate, Listen, Links, Codeblöcke und Trennlinien[cite: 7]
- Dynamische Blog-Tokens `{{date}}`, `{{time}}` und `{{datetime}}`[cite: 7]
- Eingebettete Bilder aus Markdown-URLs[cite: 7]
- Externer Bild-Upload über einen Cloudflare Worker und ImgBB[cite: 7]
- Profilbild-Upload für Nutzer[cite: 7]
- Profilbilder in Direktchat-Listen und Chatnachrichten[cite: 7]
- Frosted-Glass-App-Shell mit seitlichem Menü[cite: 7]
- Landingpage-Verlinkung[cite: 7]

### Geändert

- Dark Mode mit System-Voreinstellung und gespeicherter Nutzerauswahl ergänzt[cite: 7]
- App-Shell auf kontrastreiche, theme-fähige Oberflächen umgestellt[cite: 7]
- Bewegte Blur-Hintergründe und teure Glass-Effekte durch statische, leichtere Ebenen ersetzt[cite: 7]
- Fokuszustände für Eingabefelder verbessert[cite: 7]
- Cloudflare Worker um geschützten `/notify`-Endpunkt für FCM und E-Mail erweitert[cite: 6, 7]
- Blog-, Chat- und Einladungsvorgänge an den Benachrichtigungsversand angebunden[cite: 7]
- Einladungs-E-Mails vom Client in den Worker verlagert, um Doppelversand zu vermeiden[cite: 6, 7]
- Benachrichtigungseinstellungen für Push, E-Mail, Blog, Chat und Einladungen ergänzt[cite: 7]
- Firebase-Cloud-Messaging-Tokenregistrierung und Hintergrund-Pushs im Service Worker vorbereitet[cite: 7]
- Benachrichtigungspräferenzen werden pro Nutzer in Firestore gespeichert[cite: 6, 7]
- App-Navigation von Bottom-Navigation auf Drawer-Menü umgestellt[cite: 7]
- Blog- und Chatdarstellung für Profilbilder erweitert[cite: 7]
- Hintergrundanimation und Glasunschärfe für bessere Performance reduziert[cite: 7]
- Externe JavaScript-Abhängigkeiten mit `defer` geladen[cite: 7]
- Cloudflare-Worker-CORS auf GitHub Pages und lokale Entwicklung begrenzt[cite: 6, 7]
- Admin-Berechtigung für Blogbild-Uploads automatisch über Firestore-Rolle geprüft[cite: 6, 7]

### Sicherheit

- ImgBB-API-Key wird nicht mehr im Browser eingegeben oder ausgeliefert[cite: 7]
- Bild-Uploads benötigen ein gültiges Firebase-ID-Token[cite: 6, 7]
- Blogbild-Uploads sind auf Nutzer mit `role: "admin"` beschränkt[cite: 6, 7]
- Fremde CORS-Origins werden vom Upload-Worker abgewiesen[cite: 6, 7]

### Behoben

- Markdown-Formatierungen wurden teilweise als Rohtext angezeigt[cite: 7]
- Bild-Markdown wurde nicht als eingebettetes Bild gerendert[cite: 7]
- Profilbilder wurden in Chatnachrichten nicht angezeigt[cite: 7]
- Worker-CORS-Preflight blockierte den `Authorization`-Header[cite: 7]
- Doppelte Firebase-Listener konnten bei erneuter Authentifizierung entstehen[cite: 7]