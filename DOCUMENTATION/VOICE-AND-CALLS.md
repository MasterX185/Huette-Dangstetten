# Sprachnachrichten, Sprach- und Videoanrufe

## Lokale Implementierung

- Sprachnachrichten werden im Browser beziehungsweise Capacitor-WebView mit `MediaRecorder` aufgenommen. Aufnahmen sind auf zwei Minuten und 10 MB begrenzt; Vorschau, Verwerfen, erneute Aufnahme, Abspielen und Senden sind im Chat vorhanden.
- Uploads laufen über den bestehenden privaten Worker-Medienpfad. `audio/webm` verwendet die eindeutige Dateiendung `.weba`, damit Worker und Metadaten Audio nicht mit `video/webm` verwechseln. Wiedergabe bezieht nach Berechtigungsprüfung eine signierte Medien-URL; Audio wird nicht öffentlich gespeichert.
- Der Chat-Worker validiert `messageType: "voice"`, Audio-MIME-Typ und eine Dauer von 1 bis 120 Sekunden. Message-Mutationen verwenden weiterhin den bestehenden Offline-Write-Pfad, wenn der Datei-Upload bereits abgeschlossen ist.
- Sprach- und Videoanrufe verwenden Firebase Realtime Database für Einladungen und ICE-Signalisierung. Videoanrufe handeln Audio- und Kameratracks Ende-zu-Ende über WebRTC aus; lokale und entfernte Streams werden nach Gesprächsende gestoppt. Gespräche werden nicht aufgezeichnet.
- Androids Capacitor-WebView verarbeitet `getUserMedia`-Berechtigungen über `BridgeWebChromeClient`; das Manifest deklariert `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS` und `CAMERA`. Geräte ohne Kamera bleiben installierbar; ein Videoanruf wird bei fehlender Kamera nicht stillschweigend in einen Sprachanruf umgewandelt.
- Chat-Sticker sind lokale, kategorisierte Emoji-Auswahlen und benötigen weder externe Medien noch API-Schlüssel. GIF-Dateien bis 10 MB können aus dem Gerät ausgewählt und als private Chat-Medien über den bestehenden Worker hochgeladen werden; eine externe GIF-Suche ist nicht integriert.

## Externe Voraussetzungen vor produktivem Einsatz

1. `database.rules.json` ist in `firebase.json` eingebunden, aber die hier geänderten Regeln wurden nicht deployt. Bei `PERMISSION_DENIED` im Anrufpfad ist vor einer Mikrofonfehlersuche zu prüfen, ob `callInvites` und `callSignals` im tatsächlich verwendeten Firebase-Projekt veröffentlicht sind. Nach Review müssen die Regeln im ausdrücklich bestätigten Firebase-Projekt veröffentlicht werden; es wurde kein produktiver Deploy ausgeführt.
2. Der Worker-Code wurde nicht deployt. Die produktive Worker-Version muss die Audio-MIME-Zuordnungen und 10-MB-Grenze enthalten, bevor der Client Audiodateien hochlädt.
3. Die neue Debug-APK wurde gebaut, aber nicht auf einem Android-Gerät mit tatsächlicher Mikrofonfreigabe, zwei Konten und Vorder-/Hintergrundwechseln ausprobiert.
4. Google-STUN (`stun:stun.l.google.com:19302`) wird für direkte Peer-to-Peer-Verbindungen verwendet. Es gibt keinen TURN-Relay; Verbindungen können deshalb bei restriktiven NATs, Firewalls oder Mobilfunknetzen scheitern. Die vorhandene Firebase-/Worker-Architektur stellt keinen dauerhaft laufenden TURN-Host mit UDP-Ports und Relay-Bandbreite bereit.

## Grenzen der TURN-Kosten

- Ein Open-Source-Server wie coturn kann kostenlos lizenziert sein; sein Betrieb ist damit nicht kostenlos. Er benötigt dauerhaft erreichbare Rechenleistung, öffentliche Netzwerkports und ausgehenden Relay-Datentransfer, die laufende Hosting- und Bandbreitenkosten verursachen können.
- Ein Relay, das „kostenlos für immer“ garantiert, ist keine verlässliche technische oder finanzielle Zusage. Es wurde deshalb kein öffentlicher TURN-Dienst, kein gemeinsames statisches TURN-Passwort und keine kostenpflichtige Relay-Konfiguration hinterlegt.
- Bei Bedarf muss die Projektverantwortung einen eigenen Server und dessen laufende Kosten ausdrücklich genehmigen. Danach wären kurzlebige, serverseitig ausgestellte TURN-Zugangsdaten und eine zusätzliche Berechtigungsprüfung erforderlich.

## Grenzen und Sicherheitsprüfung

- Vollständig offline aufgenommene Audiodateien werden nicht als dauerhafte Datei-Uploads in der Offline-Queue gespeichert. Die Vorschau bleibt während der laufenden Seite erhalten und kann nach Wiederherstellung der Verbindung gesendet werden; nach einem App-Neustart ist dieser Entwurf nicht garantiert. Nach erfolgreichem Upload kann die eigentliche Nachrichtenmutation die bestehende Queue verwenden.
- Eingehende Anrufe werden nur empfangen, solange die Portal-App angemeldet und geöffnet ist. Es gibt keine Hintergrund- oder Push-Anrufbenachrichtigung.
- Die Realtime-Regeln begrenzen Signalisierung auf den authentifizierten Anrufer und die UID des Empfängers, sperren SDP/ICE bis zur Annahme und erzwingen zulässige Zustandsübergänge. Sie können jedoch die Firestore-Mitgliedschaft im Direkt-Chat nicht nachschlagen; die genaue Direkt-Chat-Zuordnung wird clientseitig geprüft. Vor einem öffentlichen Rollout sollte eine serverseitige, Firestore-gestützte Prüfung dieser Raumzugehörigkeit ergänzt werden.
- Die vorhandene Media-Lifecycle-Bereinigung wird für Nachrichtenmedien wiederverwendet; verwaiste Anrufsignale werden nach Gesprächsende gelöscht oder beim späteren Öffnen der App bereinigt. Es gibt keine produktive Aufbewahrungs-/Bereinigungsprüfung dieser neuen Daten.

## Verifikation und Abnahme

- Automatisierte Tests decken Aufnahme, Abbruch, Dauerlimit, Mikrofonfehler, Offer/Answer, ICE, Ablehnung, Auflegen, Medienbereinigung im Mock und Worker-Upload/-Download ab.
- Automatisierte Tests prüfen zusätzlich das Videoangebot mit Kamera-Tracks auf beiden Anrufseiten. Vor dem Rollout sind zwei echte Konten und folgende Gerätefälle manuell zu testen: Android-Kamera-/Mikrofonberechtigung erlauben/ablehnen, Web-Kameraberechtigung, Annehmen/Ablehnen, Tabwechsel während eines Gesprächs, Netzwerkverlust/Wiederverbindung, Konto-Wechsel, Ablauf einer Einladung und Wiedergabe nach Nachrichtenlöschung.
- Emulator-/Realtime-Regeltests sowie ein produktiver Datenbank- oder Worker-Rollout wurden nicht ausgeführt.