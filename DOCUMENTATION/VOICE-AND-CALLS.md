# Sprachnachrichten und Sprachanrufe

## Lokale Implementierung

- Sprachnachrichten werden im Browser beziehungsweise Capacitor-WebView mit `MediaRecorder` aufgenommen. Aufnahmen sind auf zwei Minuten und 10 MB begrenzt; Vorschau, Verwerfen, erneute Aufnahme, Abspielen und Senden sind im Chat vorhanden.
- Uploads laufen über den bestehenden privaten Worker-Medienpfad. `audio/webm` verwendet die eindeutige Dateiendung `.weba`, damit Worker und Metadaten Audio nicht mit `video/webm` verwechseln. Wiedergabe bezieht nach Berechtigungsprüfung eine signierte Medien-URL; Audio wird nicht öffentlich gespeichert.
- Der Chat-Worker validiert `messageType: "voice"`, Audio-MIME-Typ und eine Dauer von 1 bis 120 Sekunden. Message-Mutationen verwenden weiterhin den bestehenden Offline-Write-Pfad, wenn der Datei-Upload bereits abgeschlossen ist.
- Sprachanrufe verwenden Firebase Realtime Database für Einladungen und ICE-Signalisierung. Der WebRTC-Datenstrom enthält ausschließlich Audio und wird nicht aufgezeichnet. Der Anrufdienst bleibt während Tabwechseln aktiv, solange die angemeldete Portal-App offen ist.
- Androids Capacitor-WebView verarbeitet `getUserMedia`-Berechtigungen über `BridgeWebChromeClient`; das Manifest deklariert `RECORD_AUDIO` und `MODIFY_AUDIO_SETTINGS`.

## Externe Voraussetzungen vor produktivem Einsatz

1. `database.rules.json` ist in `firebase.json` eingebunden, aber die hier geänderten Regeln wurden nicht deployt. Bei `PERMISSION_DENIED` im Anrufpfad ist vor einer Mikrofonfehlersuche zu prüfen, ob `callInvites` und `callSignals` im tatsächlich verwendeten Firebase-Projekt veröffentlicht sind. Nach Review müssen die Regeln im ausdrücklich bestätigten Firebase-Projekt veröffentlicht werden; es wurde kein produktiver Deploy ausgeführt.
2. Der Worker-Code wurde nicht deployt. Die produktive Worker-Version muss die Audio-MIME-Zuordnungen und 10-MB-Grenze enthalten, bevor der Client Audiodateien hochlädt.
3. Die neue Debug-APK wurde gebaut, aber nicht auf einem Android-Gerät mit tatsächlicher Mikrofonfreigabe, zwei Konten und Vorder-/Hintergrundwechseln ausprobiert.
4. Google-STUN (`stun:stun.l.google.com:19302`) wird verwendet. Es gibt keinen TURN-Relay; Verbindungen können deshalb bei restriktiven NATs, Firewalls oder Mobilfunknetzen scheitern. Es wurde kein kostenpflichtiger Anbieter eingerichtet.

## Grenzen und Sicherheitsprüfung

- Vollständig offline aufgenommene Audiodateien werden nicht als dauerhafte Datei-Uploads in der Offline-Queue gespeichert. Die Vorschau bleibt während der laufenden Seite erhalten und kann nach Wiederherstellung der Verbindung gesendet werden; nach einem App-Neustart ist dieser Entwurf nicht garantiert. Nach erfolgreichem Upload kann die eigentliche Nachrichtenmutation die bestehende Queue verwenden.
- Eingehende Anrufe werden nur empfangen, solange die Portal-App angemeldet und geöffnet ist. Es gibt keine Hintergrund- oder Push-Anrufbenachrichtigung.
- Die Realtime-Regeln begrenzen Signalisierung auf den authentifizierten Anrufer und die UID des Empfängers, sperren SDP/ICE bis zur Annahme und erzwingen zulässige Zustandsübergänge. Sie können jedoch die Firestore-Mitgliedschaft im Direkt-Chat nicht nachschlagen; die genaue Direkt-Chat-Zuordnung wird clientseitig geprüft. Vor einem öffentlichen Rollout sollte eine serverseitige, Firestore-gestützte Prüfung dieser Raumzugehörigkeit ergänzt werden.
- Die vorhandene Media-Lifecycle-Bereinigung wird für Nachrichtenmedien wiederverwendet; verwaiste Anrufsignale werden nach Gesprächsende gelöscht oder beim späteren Öffnen der App bereinigt. Es gibt keine produktive Aufbewahrungs-/Bereinigungsprüfung dieser neuen Daten.

## Verifikation und Abnahme

- Automatisierte Tests decken Aufnahme, Abbruch, Dauerlimit, Mikrofonfehler, Offer/Answer, ICE, Ablehnung, Auflegen, Medienbereinigung im Mock und Worker-Upload/-Download ab.
- Vor dem Rollout sind zwei echte Konten und folgende Gerätefälle manuell zu testen: Android-Berechtigung erlauben/ablehnen, Web-Mikrofonberechtigung, Annehmen/Ablehnen, Tabwechsel während eines Gesprächs, Netzwerkverlust/Wiederverbindung, Konto-Wechsel, Ablauf einer Einladung und Wiedergabe nach Nachrichtenlöschung.
- Emulator-/Realtime-Regeltests sowie ein produktiver Datenbank- oder Worker-Rollout wurden nicht ausgeführt.