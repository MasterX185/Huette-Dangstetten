<div align="center">
  <img src="../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Sprachnachrichten, Sprach- und Videoanrufe

## Lokale Implementierung

- Sprachnachrichten werden im Browser beziehungsweise Capacitor-WebView mit `MediaRecorder` aufgenommen. Aufnahmen sind auf zwei Minuten und 10 MB begrenzt; Vorschau, Verwerfen, erneute Aufnahme, Abspielen und Senden sind im Chat vorhanden.
- Uploads laufen über den bestehenden privaten Worker-Medienpfad. `audio/webm` verwendet die eindeutige Dateiendung `.weba`, damit Worker und Metadaten Audio nicht mit `video/webm` verwechseln. Wiedergabe bezieht nach Berechtigungsprüfung eine signierte Medien-URL; Audio wird nicht öffentlich gespeichert.
- Der Chat-Worker validiert `messageType: "voice"`, Audio-MIME-Typ und eine Dauer von 1 bis 120 Sekunden. Message-Mutationen verwenden weiterhin den bestehenden Offline-Write-Pfad, wenn der Datei-Upload bereits abgeschlossen ist.
- Sprach- und Videoanrufe verwenden Firebase Realtime Database für Einladungen und ICE-Signalisierung. Videoanrufe handeln Audio- und Kameratracks Ende-zu-Ende über WebRTC aus; lokale und entfernte Streams werden nach Gesprächsende gestoppt. Gespräche werden nicht aufgezeichnet.
- Während eines Videoanrufs kann die lokale Kamera durch eine Bildschirmfreigabe ersetzt werden. Browser verwenden `getDisplayMedia`, sofern der Browser und das Gerät dies anbieten; Android verwendet den nativen MediaProjection-Dialog und überträgt Bildschirmbilder über einen lokalen Canvas-WebRTC-Track. Android fragt vor der Erfassung systemseitig nach Zustimmung. Beim Beenden oder Wechseln des Anrufs werden Bildschirmtrack und Capture-Listener gestoppt.
- Der Anrufdialog zeigt das Profil der anderen Person in einem randlosen Vollbild im Android-/Pixel-Stil und bietet Swipe- und Tipp-Gesten zum Annehmen sowie Ablehnen, Stummschalten und lokales Auflegen. Das lokale Audio wird sofort beendet; bei langsamer RTDB-Bestätigung wird der Auflege-Status nachträglich sichtbar aktualisiert.
- Android erhält Anrufe als hoch priorisierte FCM-Datennachrichten und zeigt sie über eine `NotificationCompat.CallStyle`-Mitteilung mit Annehmen-/Ablehnen-Aktionen an. Dafür müssen Push beim Konto und für das Gerät aktiviert sein, ein Push-Token registriert sein und Android-Mitteilungen zulassen. Der CallStyle kennzeichnet die Mitteilung für Android als Anruf, ersetzt aber keine eigenständige Telecom-/Dialer-Integration.
- Der Angerufene und der Anrufer dürfen einen angenommenen Anruf auf `ended` setzen; die RTDB-Regel verlangt dabei unveränderte Anrufdaten und Antwort-SDP. Android zeigt Chat-Pushes mit „Antworten“ (Inline-Antwort) und „Gelesen“ sowie Einladungen mit „Zusagen“/„Absagen“. Das Öffnen einer Mitteilung führt über den typisierten Deep-Link in den passenden Chat, Termin, Einladungs-, Blog-, Hilfe- oder Profilbereich.
- Android-Pushes außer CallStyle werden als Datennachrichten verarbeitet und vom nativen Dienst angezeigt. Dadurch können Inline-Aktionen und App-Deep-Links genutzt werden; die Web-Push-Darstellung bleibt davon getrennt.
- Androids Capacitor-WebView verarbeitet `getUserMedia`-Berechtigungen über `BridgeWebChromeClient`; das Manifest deklariert `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS` und `CAMERA`. Geräte ohne Kamera bleiben installierbar; ein Videoanruf wird bei fehlender Kamera nicht stillschweigend in einen Sprachanruf umgewandelt.
- Chat-Sticker umfassen lokale Emoji-Auswahlen sowie die optionale GIPHY-Suche. Für GIFs und Sticker bleiben API-Schlüssel und Suchanfragen serverseitig über den authentifizierten Cloudflare Worker geschützt; GIPHY-Medien werden direkt vom Anbieter geladen. Details zu Limits, Kennzeichnung und Datenschutz stehen in [`CHAT-GIFS-AND-STICKERS.md`](CHAT-GIFS-AND-STICKERS.md). Lokale GIF-Dateien bis 10 MB können ebenfalls ausgewählt und als private Chat-Medien über den bestehenden Worker hochgeladen werden.

## Externe Voraussetzungen vor produktivem Einsatz

1. `database.rules.json` ist in `firebase.json` eingebunden, aber die hier geänderten Regeln wurden nicht deployt. Das neue beidseitige Auflegen greift erst nach Veröffentlichung der Regeln. Bei `PERMISSION_DENIED` im Anrufpfad ist vor einer Mikrofonfehlersuche zu prüfen, ob `callInvites` und `callSignals` im tatsächlich verwendeten Firebase-Projekt veröffentlicht sind. Nach Review müssen die Regeln im ausdrücklich bestätigten Firebase-Projekt veröffentlicht werden; es wurde kein produktiver Deploy ausgeführt.
2. Der Worker-Code wurde nicht deployt. Die produktive Worker-Version muss sowohl die Android-Datennachrichten und Benachrichtigungsziele als auch die Audio-MIME-Zuordnungen und 10-MB-Grenze enthalten, bevor diese Änderungen beziehungsweise Audiodateien produktiv genutzt werden.
3. Die Debug-APK wurde gebaut, installiert und auf dem verbundenen Android-Gerät gestartet. Ein echter Anruf mit zwei Konten, Mikrofonfreigabe und Vorder-/Hintergrundwechseln wurde noch nicht Ende-zu-Ende geprüft.
4. Google-STUN (`stun:stun.l.google.com:19302`) wird für direkte Peer-to-Peer-Verbindungen verwendet. Es gibt keinen TURN-Relay; Verbindungen können deshalb bei restriktiven NATs, Firewalls oder Mobilfunknetzen scheitern. Die vorhandene Firebase-/Worker-Architektur stellt keinen dauerhaft laufenden TURN-Host mit UDP-Ports und Relay-Bandbreite bereit.

## Grenzen der TURN-Kosten

- Ein Open-Source-Server wie coturn kann kostenlos lizenziert sein; sein Betrieb ist damit nicht kostenlos. Er benötigt dauerhaft erreichbare Rechenleistung, öffentliche Netzwerkports und ausgehenden Relay-Datentransfer, die laufende Hosting- und Bandbreitenkosten verursachen können.
- Ein Relay, das „kostenlos für immer“ garantiert, ist keine verlässliche technische oder finanzielle Zusage. Es wurde deshalb kein öffentlicher TURN-Dienst, kein gemeinsames statisches TURN-Passwort und keine kostenpflichtige Relay-Konfiguration hinterlegt.
- Bei Bedarf muss die Projektverantwortung einen eigenen Server und dessen laufende Kosten ausdrücklich genehmigen. Danach wären kurzlebige, serverseitig ausgestellte TURN-Zugangsdaten und eine zusätzliche Berechtigungsprüfung erforderlich.

## Grenzen und Sicherheitsprüfung

- Vollständig offline aufgenommene Audiodateien werden nicht als dauerhafte Datei-Uploads in der Offline-Queue gespeichert. Die Vorschau bleibt während der laufenden Seite erhalten und kann nach Wiederherstellung der Verbindung gesendet werden; nach einem App-Neustart ist dieser Entwurf nicht garantiert. Nach erfolgreichem Upload kann die eigentliche Nachrichtenmutation die bestehende Queue verwenden.
- Eingehende Einladungen werden über RTDB empfangen, solange die Portal-App angemeldet und geöffnet ist. Android kann zusätzlich im Hintergrund eine CallStyle-Push-Mitteilung anzeigen, sofern die obigen Push-Voraussetzungen erfüllt sind. Eine getrennte native Telecom-/Dialer-Integration gibt es nicht.
- Die Android-Debug-Variante verwendet die Paket-ID `de.huette.dangstetten.portal.debug`. Der Debug-Build aktiviert das Google-Services-Plugin und Native Push, wenn `google-services.json` genau diese Paket-ID enthält; andernfalls bleibt Native Push deaktiviert. Die aktuell vorhandene Konfiguration enthält sowohl die Debug- als auch die Release-Paket-ID. GitHub-Anmeldung setzt zusätzlich einen aktivierten GitHub-Provider mit gültigen OAuth-Zugangsdaten in Firebase Authentication voraus.
- Die Realtime-Regeln begrenzen Signalisierung auf den authentifizierten Anrufer und die UID des Empfängers, sperren SDP/ICE bis zur Annahme und erzwingen zulässige Zustandsübergänge. Sie können jedoch die Firestore-Mitgliedschaft im Direkt-Chat nicht nachschlagen; die genaue Direkt-Chat-Zuordnung wird clientseitig geprüft. Vor einem öffentlichen Rollout sollte eine serverseitige, Firestore-gestützte Prüfung dieser Raumzugehörigkeit ergänzt werden.
- Die vorhandene Media-Lifecycle-Bereinigung wird für Nachrichtenmedien wiederverwendet; verwaiste Anrufsignale werden nach Gesprächsende gelöscht oder beim späteren Öffnen der App bereinigt. Es gibt keine produktive Aufbewahrungs-/Bereinigungsprüfung dieser neuen Daten.

## Verifikation und Abnahme

- Automatisierte Tests decken Aufnahme, Abbruch, Dauerlimit, Mikrofonfehler, Offer/Answer, ICE, Ablehnung, Auflegen, Medienbereinigung im Mock und Worker-Upload/-Download ab.
- Automatisierte Tests prüfen zusätzlich das Videoangebot mit Kamera-Tracks auf beiden Anrufseiten. Vor dem Rollout sind zwei echte Konten und folgende Gerätefälle manuell zu testen: Android-Kamera-/Mikrofonberechtigung erlauben/ablehnen, Web-Kameraberechtigung, Annehmen/Ablehnen, Tabwechsel während eines Gesprächs, Netzwerkverlust/Wiederverbindung, Konto-Wechsel, Ablauf einer Einladung und Wiedergabe nach Nachrichtenlöschung.
- Emulator-/Realtime-Regeltests sowie ein produktiver Datenbank- oder Worker-Rollout wurden nicht ausgeführt.