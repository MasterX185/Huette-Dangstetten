<div align="center">
  <img src="../../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Kalender und Termine

Diese Anleitung erklärt den Unterschied zwischen Einladungen und allgemeinen Terminen, wer welche Einträge sieht und wie du den persönlichen Kalender in einer Kalender-App abonnierst.

## Einladungen oder allgemeine Termine?

Eine **Einladung** ist für eine Veranstaltung gedacht, zu der Personen zu- oder absagen sollen. Öffne sie unter **Einladungen** und wähle **Ich komme** oder **Ich kann nicht**. Die gespeicherten Rückmeldungen werden für die Einladung angezeigt. Einladungen werden mit dem gemeinsamen Google Kalender synchronisiert; Startdatum und -uhrzeit sind erforderlich, eine Endzeit und ein Ort sind optional.

Ein **allgemeiner Kalendertermin** ist ein eigenständiger Eintrag ohne Einladung und ohne RSVP-Abfrage. Nur Admins können ihn erstellen. Im Bereich **Kalender & Termine** auf der Startseite können sie Titel, Datum, optionale Start- und Endzeit, Ort und Details festlegen und eine Zielgruppe bestimmen. Die Endzeit muss nach der Startzeit am selben Tag liegen:

- **Alle Mitglieder:** Der Eintrag ist für alle Mitglieder sichtbar und wird mit dem gemeinsamen Google Kalender synchronisiert.
- **Nur ausgewählte Personen:** Der Eintrag ist für die ausgewählten Mitglieder und Admins sichtbar. Er erscheint in den persönlichen Kalender-Abos der Berechtigten, aber nicht im gemeinsamen Google Kalender. Es muss mindestens eine Person ausgewählt werden.

Admins sehen alle Termine. Mitglieder sehen allgemeine Termine und Termine, zu denen sie eingeladen oder gezielt ausgewählt wurden. Bei neuen allgemeinen Terminen richtet sich eine E-Mail- oder Push-Benachrichtigung nach der Zielgruppe und deren persönlichen Einstellungen. Der globale E-Mail-Schalter betrifft E-Mails, nicht Push.

## Termine löschen

Wenn ein Admin eine Einladung löscht, wird zuerst der zugehörige Eintrag im gemeinsamen Google Kalender gelöscht und danach die Einladung im HüttenPortal. Bei einem dauerhaften Fehler der Google Calendar API bleibt die Einladung im Portal erhalten und der Fehler wird angezeigt. Allgemeine Termine für **alle Mitglieder** werden ebenfalls aus dem gemeinsamen Google Kalender entfernt. Gezielte Termine waren nie Teil dieses gemeinsamen Kalenders und werden nur im Portal und in den persönlichen Abos der ausgewählten Personen gelöscht.

Ist das Android-Gerät offline, werden Portaländerung und Google-Kalenderaktion vorgemerkt. Android versucht sie nach Rückkehr der Verbindung mit WorkManager im Hintergrund zu senden; der Zeitpunkt hängt von Android und der Netzverfügbarkeit ab. Im Browser werden vorgemerkte Aktionen beim nächsten Online-Start gesendet. Persönliche iCalendar-Abos aktualisiert Google nach eigenem Zeitplan.

## Persönlichen Kalender-Link erstellen

1. Öffne im Portal den Bereich **Kalender & Termine**.
2. Wähle **Abo-Link erstellen / erneuern**.
3. Kopiere die angezeigte URL über **Link kopieren** oder markiere sie im Feld **Persönlicher Kalender-Link**.
4. Füge die URL in der gewünschten Kalender-App hinzu (Anleitungen unten).

Der persönliche iCalendar-Feed ist **schreibgeschützt**. Er enthält nur Termine, die dein Konto sehen darf; Admins erhalten einen Feed mit allen Terminen. Behandle die URL wie ein vertrauliches Zugangsmittel und teile sie nicht. Wenn du einen neuen Link erstellst, wird der vorherige ungültig. Das persönliche Abo ist unabhängig von der Synchronisierung von Einladungen und allgemeinen Terminen in den gemeinsamen Google Kalender.

## Kalender-App einrichten

### Google Kalender

Google Kalender richtet ein Abo per URL im Webbrowser ein, nicht direkt in der Google-Kalender-App:

1. Erstelle und kopiere zuerst den persönlichen Link im Portal.
2. Öffne [Google Kalender](https://calendar.google.com/) im Browser am Computer und melde dich mit dem gewünschten Google-Konto an.
3. Wähle neben **Weitere Kalender** das **Pluszeichen** und danach **Per URL**.
4. Füge den kopierten Portal-Link in das Feld **URL des Kalenders** ein und wähle **Kalender hinzufügen**.

Das URL-Feld in Google Kalender ist zunächst leer. Der Link wird nicht automatisch aus dem Portal übernommen; du musst ihn selbst einfügen. Nach dem Hinzufügen kann der abonnierte Kalender bei aktiviertem Kontosync auch in der Google-Kalender-App erscheinen. Die Aktualisierung eines Abos wird von Google gesteuert und muss nicht unmittelbar erfolgen.

### iPhone oder iPad

Öffne die Kalender-App und wähle **Kalender → Hinzufügen → Kalenderabonnement hinzufügen**. Füge dort den kopierten Link ein und bestätige. Je nach iOS-Version kannst du im Portal stattdessen **In Kalender-App öffnen** verwenden.

### Mac

Öffne die Kalender-App und wähle **Ablage → Neues Kalenderabonnement**. Füge den Portal-Link ein und bestätige das Abonnement.

## Fehlerbehebung

### Google zeigt ein leeres URL-Feld

Das ist normal: Google stellt dort nur ein Eingabefeld bereit. Kopiere den persönlichen Link zuerst im Portal und füge ihn anschließend selbst in Google Kalender ein.

### Der persönliche Link wird nicht angezeigt

Erzeuge oder erneuere den Link im Portal. Warte auf die Statusmeldung und verwende anschließend die Schaltfläche **Link kopieren** oder tippe das Feld an, um den Inhalt auszuwählen. Wenn die Erstellung fehlschlägt, prüfe die Internetverbindung und melde den angezeigten Fehler dem Admin-Team.

### Termine fehlen oder werden nicht sofort aktualisiert

Prüfe, ob du das richtige Konto und den aktuellen Abo-Link verwendest. Mitglieder sehen keine gezielten Termine, für die sie nicht ausgewählt wurden. Ein erneuerter Link macht alte Links ungültig. Bei externen Kalenderdiensten kann die Aktualisierung verzögert sein. Die Synchronisierung in den gemeinsamen Google Kalender ist davon getrennt und kann durch eine fehlende API- oder Kalenderberechtigung beeinträchtigt sein.

### Eintrag lässt sich in der Kalender-App nicht bearbeiten

Das ist beabsichtigt: Ein persönliches Abo ist schreibgeschützt. Änderungen an Terminen müssen von einem Admin im Portal vorgenommen werden.

## Datenschutz

Ein Abo-Link gewährt Zugriff auf die Termine, die im Feed für das Konto vorgesehen sind. Wer den Link besitzt, kann ihn möglicherweise in einer Kalender-App abonnieren. Veröffentliche ihn nicht in Chats oder Screenshots. Wenn du vermutest, dass er weitergegeben wurde, erstelle im Portal einen neuen Link; damit wird der alte widerrufen.