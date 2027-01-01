<div align="center">
  <img src="../../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# App und Mitgliederfunktionen

## Startseite

Die Startseite fasst ungelesene Chats, unbeantwortete Einladungen, kommende Termine und aktive Gutscheine zusammen. Öffne die jeweilige Karte, um zum betroffenen Bereich zu wechseln.

Bei der ersten Registrierung führt dich eine kurze, überspringbare Tour mit Hinweisen durch Startseite, Einladungen, Chat und Hilfe.

## Android-App

Unter **Einstellungen → Android-App** kannst du im Browser die aktuelle APK aus dem GitHub-Release herunterladen. In der installierten Android-App prüft dieselbe Schaltfläche, ob eine neuere Version verfügbar ist, und übergibt den Download nach deiner Zustimmung an den Android-Installer. Android verlangt gegebenenfalls, dass du Installationen aus dieser Quelle erlaubst, und fragt vor dem Installieren noch einmal nach. Der Browser zeigt keine Update-Popups; dort öffnet die Schaltfläche den APK-Download oder – solange das Release noch kein APK enthält – die Release-Seite.

## Design und Darstellung

Öffne das Seitenmenü und wähle unter **Erscheinungsbild** ein persönliches Design. Insgesamt gibt es **38 gepflegte Designs**: 18 Grund- und Plattformdesigns, zehn Farbwelten und zehn Layoutvarianten. Die Designauswahl wird mit deinem Nutzerkonto gespeichert. Der helle oder dunkle Modus ist eine getrennte Darstellungseinstellung und wird im jeweiligen Browser gespeichert. Nicht mehr angebotene ältere Spezialdesigns wechseln auf **Wald & Hütte**.

Bei den zehn ausgewählten Layoutdesigns ändern sich neben Farben auch Inhaltsbreite, Abstände, Kartenränder und die Anordnung der Startseitenkacheln. Die Layoutprofile passen sich an schmale Bildschirme an; Funktionen und Berechtigungen bleiben dabei unverändert. Eine Übersicht der angebotenen Designs sowie Erläuterungen zu Layoutfamilien und Fehlerbehebung stehen im [Wiki zu Designs und Darstellung](Designs-und-Darstellung.md).

## Einladungen und Rückmeldungen

Unter **Einladungen** findest du Termine, zu denen dein Konto eingeladen wurde. Öffne eine Einladung, lies Details und Standort und wähle **Ich komme** oder **Ich kann nicht**. Die Teilnehmerübersicht zeigt die gespeicherten Zu- und Absagen. Ein RSVP-Link aus einer E-Mail kann die Rückmeldung direkt im Portal öffnen.

Admins können Einladungen an ausgewählte Mitglieder oder an alle erstellen. Daneben können sie unabhängige Kalendertermine anlegen, ohne RSVP-Abfrage oder Einladung. Ein allgemeiner Termin ist für alle sichtbar und wird mit dem gemeinsamen Google Kalender synchronisiert; ein gezielter Termin wird nur Admins und den ausgewählten Mitgliedern angezeigt und bleibt aus dem gemeinsamen Kalender ausgeschlossen. Die jeweilige Zielgruppe erhält E-Mail- oder Push-Benachrichtigungen gemäß ihren Einstellungen; für E-Mail muss zusätzlich der globale Versand aktiv sein.

Im Kalenderbereich können Mitglieder außerdem einen persönlichen, schreibgeschützten iCalendar-Link erzeugen. Er enthält allgemeine Termine und Termine, zu denen das jeweilige Konto eingeladen oder gezielt ausgewählt ist. Admins sehen alle Termine. Erneutes Erstellen des Abolinks widerruft den vorherigen; behandle den Link daher wie ein vertrauliches Zugangsmittel.

## Chat

- Der Hauptchat ist für alle angemeldeten Mitglieder verfügbar.
- Gruppenkanäle sind abhängig von der zugewiesenen Gruppe sichtbar.
- Direktnachrichten verbinden zwei Mitglieder.
- Nachrichten können Antworten, Bilder, Videos und Dateien sowie – abhängig von Browser und Geräteberechtigungen – Spracheingabe enthalten. Bilder sind bis 10 MB, Videos bis 50 MB und andere Dateien bis 25 MB möglich. Andere Dateien werden als Download-Link angezeigt.
- Umfragen können mehrere Antwortoptionen haben; die eigene Stimme kann geändert werden.
- Online- und Lesestatus richten sich nach den gespeicherten Präsenzdaten.

## Blog und Fotoalbum

Im Blog veröffentlicht das Team Neuigkeiten. Neue Beiträge können entsprechend deiner Benachrichtigungseinstellungen E-Mail- oder Push-Mitteilungen auslösen.

Mitglieder können einen Blogbeitrag mit einer der angebotenen Reaktionen versehen und Kommentare mit bis zu 1.000 Zeichen schreiben. Eigene Kommentare lassen sich löschen; Admins können Kommentare moderieren. Reaktionen und Kommentare werden am jeweiligen Beitrag gespeichert und sind für angemeldete Mitglieder sichtbar.

Angemeldete Mitglieder können Fotos, Videos und Dateien zu Festen und Highlights hochladen. Bilder sind bis 10 MB, Videos bis 50 MB und sonstige Dateien bis 25 MB erlaubt. Die hochladende Person und Administratoren können ein Medium löschen. Fotoalbum-Medien und Videos/Dateien werden privat in Backblaze B2 gespeichert und ausschließlich über den authentifizierten Worker ausgeliefert. Profilbilder und Bloggrafiken liegen in Neon Object Storage. Nicht migrierte Altdateien können vorübergehend noch über den GitHub-Fallback oder bestehende externe Referenzen geladen werden; ältere Dateien werden nicht automatisch migriert.

Administratoren können im Blog neben Bildern auch Videos und Dateien hochladen. Videos und Dateien werden als Link in den Beitrag eingefügt und benötigen eine Anmeldung zum Abruf.

Im eigenen Profil lassen sich Bilder oder unterstützte Videos als Profilmedium verwenden. Profilbilder dürfen bis 10 MB, Profilvideos bis 50 MB groß sein. Auszeichnungs-Thumbnails bleiben auf Bilddateien beschränkt.

## Rangliste und Nutzerprofile

Die Rangliste lässt sich nach Zeitraum oder Hüttenfest betrachten. Nutzerprofile zeigen Kassenstatistiken, Festübersichten, aktive Auszeichnungen und bereits erhaltene Auszeichnungen. Feststatistiken können als Balken-, Säulen- oder Kuchendiagramm dargestellt werden.

Im Nutzerbereich kannst du Mitglieder nach Namen oder Gruppen suchen. Die gemeinsame Aktivitätsübersicht beruht auf protokollierten Buchungen und Auszeichnungen; sie zeigt keine fremden RSVP-Antworten oder Profil-E-Mail-Adressen. Öffne ein Profil, um die freigegebenen Statistiken und den Fortschritt von Auszeichnungen anzusehen. Teilnahmefortschritt ist nur im eigenen Profil sichtbar.

Auszeichnungsfortschritt ist bei Getränkezielen aus den erfassten, nicht stornierten Buchungen berechnet. Teilnahmefortschritt ist im eigenen Profil sichtbar; fremde RSVP-Details werden nicht als Profilfortschritt offengelegt.

## Gäste ohne Konto

Über **Event anfragen** auf der Anmeldeseite kannst du ohne Konto eine Anfrage senden. Bewahre den anschließend ausgegebenen Anfrage-Schlüssel auf. Mit diesem Schlüssel kannst du später Status und Nachrichtenverlauf öffnen.
