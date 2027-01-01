<div align="center">
  <img src="../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Benutzerhandbuch & Hilfe – HüttenPortal Dangstetten

Willkommen beim **HüttenPortal Dangstetten**! Dieses Handbuch erklärt dir alle Funktionen der Plattform – egal ob du spontan ein Event anfragen möchtest, Mitglied einer Gruppe bist oder die Hütte als Admin verwaltest.

---

## 1. Erste Schritte & Anmeldung

* **Registrierung & Login:** Bei einer Registrierung mit E-Mail-Adresse und Passwort prüft reCAPTCHA v3 die Sicherheitsanfrage. Du kannst dich alternativ direkt mit dem **Mit Google anmelden**-Button anmelden.
* **Passwort vergessen:** Gib deine E-Mail-Adresse im Anmeldefeld ein und klicke auf **Passwort vergessen?**. Du erhältst umgehend einen Link zum Zurücksetzen per E-Mail.
* **E-Mail ändern:** Eingeloggte Nutzer können unter **Einstellungen** ihre E-Mail-Adresse aktualisieren.
* **Zwei-Faktor-Authentifizierung:** Aktiviere sie unter **Einstellungen** mit einer Authenticator-App. Die Anmeldung benötigt danach zusätzlich zum Passwort den sechsstelligen Einmalcode.
* **Erste Anmeldung:** Bei einem neuen Konto führt dich eine kurze Tour mit Hinweisen durch Startseite, Einladungen, Chat und Hilfe. Du kannst sie jederzeit überspringen.
* **Darstellung:** Das Standarddesign ist **Wald & Hütte**. Unter **Erscheinungsbild → Design** stehen **38 gepflegte Designs** bereit: 18 Grund- und Plattformdesigns, zehn Farbwelten und zehn Layoutvarianten. Layoutdesigns variieren zusätzlich Breite, Abstände, Karten und Raster. Hell und Dunkel sind getrennte Darstellungsmodi und zählen nicht als weitere Designs. Die Designauswahl wird mit deinem Profil gespeichert; die Modusauswahl wird im jeweiligen Browser gespeichert. Nicht mehr angebotene ältere Spezialdesigns wechseln beim Laden auf **Wald & Hütte**.
* **Startseite:** Neben Nachrichten, Einladungen, Terminen und Gutscheinen siehst du den persönlichen Hüttenfest-Kalender sowie aktuelle Hinweise oder Wartungswarnungen des Admin-Teams. Über **Kalender abonnieren** kannst du deinen persönlichen Kalender in einer Kalender-App abonnieren; der Link darf nicht weitergegeben werden.
* **KI-Assistent:** Über die schwebende KI-Schaltfläche kannst du Fragen zur App und Dokumentation sowie zu deinen Statistiken stellen und eigene Darstellungs- oder Benachrichtigungseinstellungen ändern. Der Assistent bietet Gesprächsverlauf, Schnellfragen, Kopieren, Neu-generieren und Abbrechen. Passende Hilfeauszüge und bei Statistikfragen deine eigenen Kennzahlen sowie anonyme Portal-Gesamtsummen werden an Gemini übermittelt; Admins können zusätzlich eine Mitglieder-Topliste abfragen. Profil-E-Mail-Adressen werden nicht als Statistikfelder übermittelt, aber Chat-Nachrichten können selbst eingegebene Angaben enthalten. Änderungen werden erst nach deiner Bestätigung ausgeführt.

Eine Übersicht der angebotenen Designfamilien, Layoutunterschiede und Hinweise zur Fehlerbehebung findest du in der [Design- und Layoutdokumentation](https://github.com/MasterX185/Huette-Dangstetten/blob/main/DOCUMENTATION/WIKI/Designs-und-Darstellung.md).

---

## 2. Zwei-Faktor-Authentifizierung einrichten

1. Melde dich an und bestätige zuerst deine E-Mail-Adresse.
2. Öffne **Einstellungen** → **Zwei-Faktor-Authentifizierung** und bestätige deine Anmeldung erneut mit Passwort, Google oder GitHub.
3. Füge den angezeigten geheimen Schlüssel oder die Einrichtungs-URI in eine TOTP-Authenticator-App ein.
4. Gib den aktuellen sechsstelligen Code ein und aktiviere den Faktor.
5. Bei künftigen Anmeldungen gibst du nach Passwort oder Anbieteranmeldung den Code aus der App ein.

Der Einrichtungsschlüssel ist wie ein Passwort geheim zu halten. Er wird nur während der Einrichtung angezeigt. Bewahre deine Authenticator-App sicher auf; eine separate Wiederherstellung per SMS ist nicht eingerichtet. Ein Admin muss TOTP für das Firebase-Projekt aktiviert haben.

## 3. Event anfragen (Für Gäste ohne Account)

Du benötigst kein Benutzerkonto, um eine Buchungs- oder Event-Anfrage an das Hütten-Team zu stellen.

1. Klicke auf der Anmeldeseite auf **Event anfragen**.
2. Fülle das Formular aus (Name, E-Mail, Wunschdatum und Details zur Veranstaltung).
3. Nach dem Absenden erhältst du einen **Anfrage-Schlüssel** (z. B. `REQ-XXXXXX`).
4. **Wichtig:** Speichere diesen Schlüssel gut!
5. Gib deinen Schlüssel auf der Anmeldeseite unter **Anfrage-Schlüssel eingeben** ein und klicke auf **Status öffnen**, um Rückmeldungen des Teams zu lesen oder neue Nachrichten zu senden.

---

## 4. Einladungen & Rückmeldungen (RSVP)

Als angemeldetes Mitglied erhältst du persönliche Einladungen zu Hütten-Events.

* **Einladungen einsehen:** Unter dem Menüpunkt **Einladungen** findest du alle aktiven Termine, zu denen du eingeladen wurdest.
* **Zusagen oder Absagen:** Klicke auf eine Einladung, um Details und den Standort auf der Karte zu sehen. Wähle **Ich komme** (Zusage) oder **Ich kann nicht** (Absage).
* **Teilnehmerliste:** In der Detailansicht siehst du live, wer bereits zugesagt oder abgesagt hat.
* **Google Maps Link:** Über den Button *Standort auf Google Maps öffnen* kannst du die Route direkt in deiner Karten-App starten.

---

## 5. Chat & Kommunikation

Das HüttenPortal bietet drei Arten von Chaträumen:

* **Hütten-Hauptchat (`global`):** Öffentlicher Gruppenchat für alle registrierten Mitglieder.
* **Gruppen-Kanäle (`#Kanalname`):** Spezialisierte Kanäle (z. B. `#Orga`, `#Küche`). Diese Räume sind nur für Mitglieder sichtbar, denen die entsprechende Gruppe zugewiesen wurde.
* **Direktnachrichten (DM):** Private 1-zu-1-Chats mit anderen Mitgliedern. Klicke im Chatbereich auf **Neu**, um ein Mitglied auszuwählen.
* **Ungelesen-Zähler:** Die Startseite zeigt neue Nachrichten pro Chat an. Öffnest du einen Chat, werden die angezeigten Nachrichten als gelesen markiert.

### Zusätzliche Chat-Funktionen
* **Medien teilen:** Klicke auf das Upload-Symbol neben dem Eingabefeld, um Bilder, Videos oder Dateien im Chat zu teilen. Bilder sind bis 10 MB, Videos bis 50 MB und sonstige Dateien bis 25 MB erlaubt. Nicht-mediale Dateien werden sicher als Download angeboten.
* **Spracheingabe:** Klicke auf das Mikrofon-Symbol, um deinen Text einzusprechen (erfordert Mikrofon-Freigabe im Browser).
* **Auf Nachrichten antworten:** Nutze den Antwort-Pfeil an einer Nachricht. Die Antwort zeigt einen Ausschnitt der zitierten Nachricht; ein Klick darauf springt zurück zur ursprünglichen Nachricht.

---

## 6. Blog & Neuigkeiten

Im Bereich **Blog** veröffentlicht das Hütten-Team Ankündigungen, Berichte und Neuigkeiten rund um die Hütte.

* **Artikel lesen:** Neue Beiträge erscheinen chronologisch sortiert mit Erstelldatum und Autor.
* **Reagieren und kommentieren:** Du kannst Beiträge mit einer Reaktion versehen und einen Kommentar mit bis zu 1.000 Zeichen schreiben. Eigene Kommentare kannst du löschen; Admins können Kommentare moderieren.
* **Benachrichtigungen:** Du wirst per E-Mail informiert, sobald ein neuer Blogbeitrag oder ein Update veröffentlicht wird (einstellbar im Profil).

## Fotoalbum

Im **Fotoalbum** können alle angemeldeten Mitglieder Fotos, Videos und Dateien zu einem Fest oder Highlight hochladen. Bilder dürfen bis 10 MB, Videos bis 50 MB und andere Dateien bis 25 MB groß sein. Neue Medien sind sofort für andere angemeldete Mitglieder sichtbar. Die hochladende Person und Admins können den Eintrag löschen. Fotoalbum-Medien und Videos/Dateien werden privat in Backblaze B2 gespeichert und ausschließlich über den authentifizierten Worker ausgeliefert. Profilbilder und Bloggrafiken liegen in Neon Object Storage. Nicht migrierte Altdateien können vorübergehend noch über GitHub oder vorhandene externe Referenzen geladen werden.

---

## 7. Einstellungen & Benachrichtigungen

Unter **Einstellungen** kannst du dein Konto und die Navigation anpassen:

### Android-App herunterladen und aktualisieren

Unter **Android-App** kannst du im Browser die APK des neuesten GitHub-Releases herunterladen. In der installierten Android-App prüft **APK herunterladen / Updates prüfen**, ob eine neuere Version verfügbar ist. Wenn du das Update bestätigst, lädt Android es herunter und öffnet den System-Installer; gegebenenfalls musst du Installationen aus dieser Quelle erlauben und den Installationsdialog bestätigen. Ein Release kann erst heruntergeladen werden, wenn das GitHub-Release die Datei `huettenportal.apk` enthält.

### Kalender abonnieren
Im Bereich **Kalender & Termine** kannst du einen persönlichen Kalender-Link erstellen. Tippe auf **Abo-Link erstellen / erneuern**; danach wird die URL im Feld **Persönlicher Kalender-Link** angezeigt. Das Feld ist auf Mobilgeräten antippbar und kann zum Markieren oder Kopieren verwendet werden; alternativ tippe auf **Link kopieren**. Behandle den Link vertraulich. Wenn du ihn erneuerst, wird der vorherige sofort ungültig.
Das persönliche Abo dient nur zum Anzeigen und ersetzt nicht die bisherige Synchronisierung von Einladungen in den gemeinsamen Google Kalender. Es enthält allgemeine Termine sowie gezielte Termine, für die du ausgewählt wurdest; Admins sehen alle Termine.

* **Google Kalender:** Erstelle und kopiere zuerst den Link im Portal. Öffne dann `calendar.google.com` in einem Browser am Computer und wähle **Weitere Kalender → + → Per URL**. Das Feld **URL des Kalenders** auf der Google-Seite ist zunächst leer: Füge dort den zuvor kopierten Portal-Link ein und bestätige mit **Kalender hinzufügen**. Google übernimmt den Link nicht automatisch aus dem Portal. Die Google-Kalender-App kann ein Abo nicht selbst einrichten; nach dem Hinzufügen erscheint es bei aktiviertem Sync im selben Google-Konto auch in der App.
* **iPhone oder iPad:** In der Kalender-App **Kalender → Hinzufügen → Kalenderabonnement hinzufügen** wählen und den kopierten Link einfügen. Alternativ im Portal **In Kalender-App öffnen** verwenden.
* **Mac:** In Kalender **Ablage → Neues Kalenderabonnement** auswählen, den Link einfügen und abonnieren.

* **Chat-Kontext für den KI-Assistenten:** Optional und standardmäßig deaktiviert. Wenn du zustimmst, kann Gemini die letzten Textnachrichten des aktuell geöffneten Chatraums und deine zugänglichen Einladungen für eine Antwort erhalten. Medien und andere Chatrooms werden nicht einbezogen. Dokumentationsauszüge und angefragte Statistiken sind davon getrennt; Profil-E-Mail-Adressen werden nicht als Statistikfelder übermittelt, aber Textnachrichten können selbst eingegebene Angaben enthalten. Du kannst die Zustimmung jederzeit wieder ausschalten.
* **Navigation:** Aktiviere **Untere Navigationsleiste verwenden**, um die Hauptnavigation kompakt am unteren Bildschirmrand anzuzeigen. Wähle darunter aus, welche Bereiche dort erscheinen sollen; nicht ausgewählte Bereiche bleiben im Seitenmenü erreichbar. Mit den Pfeilen kannst du die ausgewählten Bereiche sortieren. Auswahl und Reihenfolge werden für dein Konto gespeichert und direkt auf die Leiste angewendet.
* **Zurück navigieren:** Der Zurück-Pfeil im Browser oder die Zurück-Taste auf Android führt durch zuvor geöffnete Bereiche. Im Chat führt Zurück zuerst von einem geöffneten Chatraum zur Chatliste; ein geöffnetes Seitenmenü wird zuerst geschlossen. Am Anfang des Verlaufs greift die normale Browsernavigation.
* **Profilbild:** Lade ein eigenes Bild (bis 10 MB) oder Video (bis 50 MB) hoch. Es wird neben deinen Chatnachrichten und in Direktchats angezeigt.
* **Navigation:** Die untere Navigationsleiste ist bei neuen Accounts standardmäßig eingeschaltet.
* **E-Mail-Benachrichtigungen:** Lege individuell fest, wofür du Benachrichtigungen erhalten möchtest:
  - **Newsletter abonnieren:** Schalte zuerst **E-Mail-Benachrichtigungen** und danach **Newsletter des Hütten-Teams** ein. Das Abonnement ist freiwillig und zunächst ausgeschaltet. Im Admin-Newsletter werden nur Konten mit aktivem Opt-in und formal gültiger E-Mail-Adresse angeboten; wenn der globale E-Mail-Versand pausiert ist, werden keine regulären Newsletter zugestellt.
  - Neue allgemeine Kalendertermine, die für dich sichtbar sind. Bei einem Termin nur für ausgewählte Personen erhalten nur diese Mitglieder den Auftrag; Admins können den Termin unabhängig davon sehen.
  - Neue & geänderte Blogbeiträge
  - Neue Chatnachrichten
  - Neue & geänderte Einladungen
  - Zuweisung zu Hütten-Aufgaben
  - Abschlussstatistik eines Hüttenfests
  - Neue Auszeichnungen
  - Neue Event-Anfragen (nur Admins)
* **Push-Benachrichtigungen:** Aktiviere Push im Browser und wähle anschließend im Profil die gewünschten Push-Kategorien aus, darunter neue allgemeine Kalendertermine. Für den Empfang müssen Push im Profil und die Browserberechtigung aktiviert sein; Push ist unabhängig vom globalen E-Mail-Schalter. Hintergrundzustellung hängt außerdem von Browser, Betriebssystem und Netzwerk ab.
* **Globaler E-Mail-Schalter:** Ein Admin kann den regulären E-Mail-Versand vorübergehend pausieren. Push- und In-App-Mitteilungen bleiben davon unberührt. Für Newsletter muss dieser Schalter ebenfalls aktiv sein; ausdrücklich konfigurierte Ausnahmeadressen können je nach Versandart weiterhin E-Mails erhalten.
* **Automatische Button-Anpassung in E-Mails:** E-Mails werden dynamisch optimiert. Links und Buttons (wie Google Maps oder Status-Buttons) werden nur dann in der E-Mail angezeigt, wenn für die jeweilige Benachrichtigung entsprechende Daten vorhanden sind[cite: 6].

### Chat
* Chats zeigen den Online- oder zuletzt-online-Status und, wenn jemand schreibt, einen Tippindikator.
* Eigene gesendete Nachrichten erhalten eine Lesebestätigung, sobald ein anderer Teilnehmer den Chat geöffnet hat.
* Über das Abstimmungs-Symbol kannst du eine Umfrage mit 2 bis 6 Antwortmöglichkeiten starten und deine Stimme später ändern.
* Chatnachrichten und Umfragen können E-Mail-Benachrichtigungen auslösen. Empfänger steuern dies in **Einstellungen** → **E-Mail-Benachrichtigungen**.

---

## 8. Getränkerangliste

Im Tab **Rangliste** sehen alle angemeldeten Mitglieder die Ausgaben und Getränke aller Accounts. Die Rangliste kann für den gesamten Zeitraum oder eine einzelne Einladung (das jeweilige Hüttenfest) angezeigt und nach Ausgaben, Getränken, Einzelkäufen oder gekauften Flatrates sortiert werden.

Angezeigt werden Gesamtausgaben nach Rabatten, alle ausgegebenen Getränke, Einzelkäufe, Flatrate-Getränke, Geschenke und gekaufte Flatrates. Getränke und Flatrate-Käufe werden als getrennte Buchungen gespeichert.

### Getränkesystem verwalten (Nur für Admins)
* Der KI-Assistent kann nach ausdrücklicher Bestätigung Aufgaben erstellen, Getränkekäufe für Mitglieder buchen sowie Inventurwerte für Getränke und Zutaten speichern. Namen und Mengen werden vor dem Speichern in einer Vorschau angezeigt; die vorhandenen Admin-Berechtigungen gelten weiterhin.
* Admins können den Assistenten außerdem nach dem aktuellen Getränkekatalog und den erfassten Getränke- und Zutatenbeständen fragen. Fehlende Inventurwerte werden als nicht erfasst behandelt; die KI erhält nur die Bestandsdaten für ihre Antwort und ändert sie nicht ohne eine separate Bestätigung.
* Ein Hüttenfest wird durch eine bestehende Einladung identifiziert. Für ein neues Fest muss daher eine Einladung angelegt werden.
* Getränke und Flatrates lassen sich erstellen, bearbeiten, archivieren oder endgültig löschen. Löschungen und Änderungen werden im Admin-Auditprotokoll festgehalten; aktive Flatrates müssen zuerst von einem Getränk getrennt werden, bevor dieses gelöscht oder archiviert werden kann.
* Über **Produkte & Preise** im Admin-Panel oder **Produkte & Flatrates verwalten** in der Kasse öffnest du die zentrale Katalogverwaltung.
* Für den Registrierungsgutschein muss ein Getränk ausdrücklich als **alkoholfrei** markiert sein. Getränk-Auszeichnungen können aktive alkoholische und alkoholfreie Getränke umfassen; mehrere Sorten und Größen zählen gemeinsam. Archivierte Getränke sind nicht auswählbar.
* Beim Flatrate-Kauf werden Hüttenfest, Mitglied, Preis und enthaltene Getränke als Snapshot gespeichert. Eine Flatrate gilt ausschließlich für dieses Fest.
* Getränke, die von einer für dieses Mitglied und Hüttenfest gekauften Flatrate abgedeckt sind, werden in der Kasse automatisch als kostenlos angezeigt und als Flatrate-Getränk gebucht. Sie zählen weiterhin in der Getränkestatistik.
* Für nicht abgedeckte Getränke wählst du Einzelkauf oder Geschenk; eine passende gekaufte Flatrate wird automatisch angewendet:
  - **Einzelkauf:** der Getränkepreis wird berechnet.
  - **Flatrate:** kostenlos, aber nur mit einer vorher für dasselbe Mitglied und Fest gekauften Flatrate, die das Getränk enthält.
  - **Geschenk:** kostenlos und getrennt von bezahltem Konsum ausgewiesen.
* Frühere Einzelkäufe bleiben Einzelkäufe, wenn später eine Flatrate gekauft wird. Admins können auch sich selbst Getränke zuteilen oder Flatrates buchen.
* Admins können fehlerhafte Buchungen aus der Liste der letzten Buchungen löschen. Sie werden aus den Ranglisten entfernt, aber als stornierte Buchung im Auditprotokoll erhalten. Kataloglöschungen entfernen nur die Vorlage; bereits erfasste Buchungen enthalten weiterhin ihre gespeicherten Snapshots.
* Mit **Vollbild** kannst du die Kassenansicht vergrößern. Beende den Vollbildmodus über den Button oder die Escape-Taste.
* **Kompetenzmodus** öffnet eine vereinfachte Kasse. Wenn der Browser Vollbild unterstützt, wird es verwendet; andernfalls läuft der Modus als bildschirmfüllende Ansicht im Browserfenster. Im Namensschritt kann über **+ Gastkonto hinzufügen** ein Gast direkt angelegt werden. Mit **Kompetenzmodus beenden** oder Escape kehrst du zur normalen Ansicht zurück.
* Im Warenkorb kannst du einen prozentualen oder festen Rabatt auf alle kostenpflichtigen Positionen oder nur auf ausgewählte Artikel anwenden. Gutscheine aus Auszeichnungen gelten für das hinterlegte alkoholfreie Getränk und lassen sich nur einmal einlösen.
* Die Kassenübersicht zeigt Einnahmen nach Rabatten, gewährte Rabatte, ausgegebene Getränke und verkaufte Flatrates für den gesamten Zeitraum sowie für das ausgewählte Hüttenfest und den gewählten Tag.
* Beim Bearbeiten eines Getränks kannst du optionale Herstellungs-/Produktionskosten pro Getränk mit drei Nachkommastellen eintragen (z. B. `0,125 €`). Der angezeigte Überschuss zieht nur bekannte Getränkekosten ab; Steuern und sonstige Kosten sind nicht berücksichtigt. Alte Buchungen ohne Kostensnapshot und Getränke ohne eingetragene Kosten werden als fehlende Kosten ausgewiesen.
* Im Tab **Lagerverwaltung** erfasst du den gezählten Bestand und die Einheit eines Getränks. Danach werden nicht stornierte Getränkeausgaben automatisch vom gezählten Bestand abgezogen. Die Reichweite ist eine Schätzung auf Basis des durchschnittlichen Verbrauchs der letzten 90 Tage; ohne Inventur oder Verbrauchsdaten wird keine Reichweite behauptet.
* Die **Finanzübersicht** zeigt die Kassenwerte für den Gesamtzeitraum und je Hüttenfest und vergleicht Einnahmen sowie bekannte Getränkekosten zusätzlich in einem Balkendiagramm. Einkaufskosten und Einkaufsliste sind getrennt ausgewiesen; Einkaufslistenwerte werden nicht zusätzlich vom Überschuss abgezogen, um eine mögliche Doppelzählung zu vermeiden.
* Über **Hüttenfest beenden & Bericht senden** sperrst du weitere Buchungen für dieses Fest. Mitglieder mit Zusage erhalten ihre Artikel- und Ausgabenstatistik über ihre aktivierten Benachrichtigungskanäle. Berichte, die über keinen Kanal angenommen wurden, können erneut angestoßen werden; bereits übermittelte Empfänger werden übersprungen.
* Neue Aufgaben-Zuweisungen lösen ebenfalls eine Benachrichtigung gemäß den persönlichen E-Mail- und Push-Einstellungen aus.
* Das Portal zeigt keine Promille-Schätzung an: Eine Berechnung aus erfassten Käufen wäre keine verlässliche Messung des Blutalkoholspiegels.
* Unter **Gastkonten verwalten** kann ein Admin für eine Person ohne Portal-Konto ein Kassenprofil anlegen. Es ist kein Login und taucht nicht als registrierter Nutzer in Chats oder Aufgaben auf.
* Sobald die Person ein richtiges Konto erstellt hat, wähle dieses beim Gastprofil aus und bestätige **Verknüpfen & Käufe übertragen**. Alle Buchungen einschließlich Stornos werden dem echten Konto zugeordnet; Buchungsdaten und Zeitpunkte bleiben erhalten. Danach wird das Gastprofil gelöscht und die Verknüpfung im Auditprotokoll festgehalten. Bei einem unterbrochenen Transfer kann ein Admin ihn für dasselbe Zielkonto fortsetzen.

### Registrierungsgutschein
* Bei einem neu erstellten Konto wird automatisch ein persönlicher Gutschein **10 kaufen + 1 gratis** angelegt. Nach der Registrierung erscheint ein Popup; der Gutschein und sein Fortschritt stehen auf der Startseite.
* Für den Fortschritt zählen ab Beginn eines Hüttenfests zehn bezahlte Einzelkäufe von Getränken, die als alkoholfrei markiert sind. Alle zehn müssen beim selben Fest gekauft werden; Käufe über mehrere Feste werden nicht zusammengerechnet. Geschenke, Flatrate-Getränke, stornierte Buchungen und der Gutschein-Drink selbst zählen nicht.
* Eine gekaufte Flatrate bei diesem Hüttenfest schließt den Gutschein für genau dieses Fest aus. Beim Beenden des Hüttenfests verfällt der dortige Fortschritt.
* Sobald 10 Käufe erreicht sind, kann ein Admin beim selben Fest den Gutschein für ein alkoholfreies Einzelkauf-Getränk auswählen. Die Einlösung ist einmalig und wird atomar mit der Buchung gespeichert; danach verschwindet der Gutschein aus den aktiven Gutscheinen.

### Nutzerprofile und Auszeichnungen
* Unter **Nutzer** kannst du Namen und Gruppen durchsuchen und Mitglieder öffnen. Die Übersicht zeigt gemeinsame Kennzahlen und jüngste Aktivitäten aus erfassten Buchungen und Auszeichnungen; Profile zeigen die jeweiligen Kassenstatistiken, Festübersichten, Auszeichnungsfortschritte und erreichten Auszeichnungen.
* E-Mail-Adressen und andere private Profildaten werden nicht in der Suche angezeigt. RSVP-Antworten anderer Mitglieder sind kein Bestandteil des öffentlichen Aktivitätsverlaufs.
* Die Feststatistik lässt sich als Balken-, Säulen- oder Kuchendiagramm darstellen. Wähle dafür zuerst eine Kennzahl wie Ausgaben, Rabatte oder Getränke; das Diagramm vergleicht diese Kennzahl über die Hüttenfeste.
* Admins richten Auszeichnungen im Admin-Panel ein. Als Ziel kannst du mehrere Getränke (auch alkoholische Sorten und verschiedene Größen) plus Zielmenge wählen oder eine Anzahl vergangener Hüttenfeste festlegen (z. B. Zielmenge 10 für „Schon 10 Hüttenfeste besucht“). Zu jeder Auszeichnung kann ein Thumbnail hochgeladen werden. Bei Getränken wählst du außerdem, ob Einzelkäufe, Geschenke und/oder Flatrate-Getränke zählen.
* Hüttenfest-Auszeichnungen zählen vergangene Feste mit RSVP-Zusage **„Ich komme“**. Es gibt keine separate Anwesenheitskontrolle; Zusagen sind daher die Datenbasis und können von der tatsächlichen Teilnahme abweichen. Bei Getränke-Zielen werden stornierte Buchungen und eingelöste Gutschein-Getränke nicht mitgezählt.
* Bei Erreichen gibt es eine Nachricht oder einen Einmalgutschein für ein alkoholfreies Gratisgetränk beziehungsweise einen Rabatt. Push und E-Mail richten sich nach den Benachrichtigungseinstellungen der Person. Auszeichnungen werden ausgewertet, sobald ein Admin das Admin-Panel geöffnet hat; bei geschlossenem Panel erfolgt die Vergabe beim nächsten Öffnen.

---

## 9. Administrator-Anleitung (Nur für Admins)

Als Administrator stehen dir erweiterte Verwaltungsfunktionen zur Verfügung.

### Event-Anfragen verwalten
* Öffne den Menüpunkt **Event-Anfragen**.
* Wähle eine Anfrage aus der Liste, um die Details zu prüfen.
* Ändere den Status (*Neu*, *In Prüfung*, *Angenommen*, *Abgelehnt*) und trage Notizen für den Gast ein.
* Schreibe direkt im Nachrichtenverlauf mit dem Anfrager.

### Einladungen erstellen & versenden
1. Gehe zu **Einladungen** → **Neue Einladung erstellen**.
2. Wähle die Empfänger einzeln über die Nutzer-Chips aus oder nutze **Alle auswählen**.
3. Wähle Datum und Uhrzeit über den Kalender.
4. (Optional) Lade eine gespeicherte **Vorlage** für Betreff und Text.
5. Setze den Karten-Pin auf der interaktiven Karte oder wähle einen gespeicherten Ort aus.
6. Klicke auf **Einladung senden**. Die Empfänger erhalten eine E-Mail sowie eine In-App-Benachrichtigung.

### Allgemeine Kalendertermine erstellen
* Wähle auf der Startseite im Bereich **Kalender & Termine** die Schaltfläche **Termin erstellen**. Nur Admins sehen und verwenden diese Verwaltung.
* Trage einen Titel (maximal 200 Zeichen) und ein Datum ein. Eine Uhrzeit ist optional; ohne Uhrzeit wird der Termin ganztägig angelegt. Details sind optional und auf 2.000 Zeichen begrenzt.
* Wähle **Alle Mitglieder** oder **Nur ausgewählte Personen**. Bei einer gezielten Auswahl muss mindestens ein Mitglied gewählt werden. Nur diese Personen und Admins sehen den Termin im Portal; er erscheint außerdem in den persönlichen Kalender-Abos der berechtigten Mitglieder. Gezielte Termine werden nicht in den gemeinsamen Google Kalender übertragen.
* Termine für alle Mitglieder werden zusätzlich mit dem gemeinsamen Google Kalender synchronisiert. Beide Terminarten sind unabhängige Kalendereinträge und lösen keine Einladung oder RSVP-Abfrage aus.
* Die Zielgruppe erhält einen Benachrichtigungsauftrag. E-Mail und Push richten sich nach den jeweiligen persönlichen Einstellungen; reguläre E-Mails setzen zusätzlich den globalen E-Mail-Schalter voraus. Eine fehlgeschlagene Google-Synchronisierung oder Benachrichtigung löscht den bereits im Portal gespeicherten Termin nicht; die Statusmeldung nach dem Speichern zeigt den jeweiligen Fehler an.

### Hinweise auf der Mitglieder-Startseite
* Öffne im Admin-Panel den Tab **Startseiten-Hinweis**.
* Trage Titel und Nachricht ein und wähle **Hinweis**, **Warnung** oder **Wartungsarbeiten**.
* Aktiviere **Auf der Mitglieder-Startseite anzeigen**, um die Meldung live für angemeldete Mitglieder einzublenden. Deaktiviere die Option, um sie vorübergehend auszublenden, oder entferne sie vollständig.

### Newsletter versenden
* Der Tab **Newsletter** ist nur für Admins sichtbar. Verfasse eine eigene Nachricht unabhängig von Blogbeiträgen; Markdown wird unterstützt. Der Betreff darf höchstens 120 Zeichen, der Text höchstens 4.500 Zeichen enthalten.
* Wähle Empfänger einzeln aus oder nutze **Alle auswählen** beziehungsweise **Auswahl aufheben**. Zur Auswahl stehen nur Mitglieder mit aktivem Newsletter-Opt-in, eingeschalteten E-Mail-Mitteilungen und einer formal gültigen E-Mail-Adresse. Eine gleiche E-Mail-Adresse wird beim Versand nicht mehrfach angeschrieben.
* Prüfe die Empfängerauswahl und bestätige den Versand. Der Worker prüft Opt-in, E-Mail-Einstellung und Adressen erneut, bevor er den Auftrag annimmt. Der globale E-Mail-Schalter muss eingeschaltet sein.
* Der Auftrag wird im privaten E-Mail-Repository archiviert und von GitHub Actions verarbeitet. Die Erfolgsmeldung bedeutet, dass der Auftrag zur Zustellung übergeben wurde; sie bestätigt nicht, dass die E-Mail im Posteingang angekommen ist. Prüfe bei fehlender Zustellung auch Spam-Ordner und Mailserver-Protokolle.

### Blogbeiträge verfassen
* Gehe zu **Blog** → **Neuen Blogbeitrag erstellen**.
* Der Editor unterstützt **Markdown** (Fett, Kursiv, Überschriften, Listen, Zitate, Links).
* **Platzhalter nutzen:** Mit `{{date}}`, `{{time}}` oder `{{datetime}}` fügst du das aktuelle Datum bzw. die Uhrzeit ein. Beim Speichern des Beitrags werden die Platzhalter durch feste Werte ersetzt.
* **Bilder einbetten:** Nutze eine externe Bild-URL oder die Upload-Funktion direkt im Editor.
* **E-Mail-Vorschau:** Beim Versenden von Blogbenachrichtigungen werden standortbezogene Buttons automatisch ausgeblendet, damit die E-Mail übersichtlich bleibt[cite: 6].
* Mitglieder können auf veröffentlichte Beiträge reagieren und kommentieren. Admins können Kommentare entfernen.

### Nutzer & Gruppen verwalten
* Unter **Einstellungen** → **Admin-Verwaltung**:
  - **Rollen ändern:** Nutzer zu Admins befördern oder zurückstufen.
  - **Gruppen/Tags zuweisen:** Hakst du bei einem Nutzer z. B. `Orga` an, erhält dieser automatisch Zugriff auf den Chat-Kanal `#Orga`.
  - **Orte & Vorlagen:** Speichere häufig genutzte Standorte oder E-Mail-Texte für die Wiederverwendung.

### Globalen E-Mail-Versand steuern
* Der globale E-Mail-Schalter pausiert den regulären E-Mail-Versand. In-App- und Push-Mitteilungen werden davon nicht abgeschaltet.
* Für ausdrücklich freigegebene Ausnahmeadressen kann der Versand trotz Pause weiterlaufen. Die Adressen werden zentral über `EMAIL_ALWAYS_ALLOWED_RECIPIENTS` im Cloudflare Worker und im privaten E-Mail-Repository konfiguriert.
* Ist die Ausnahmeliste nicht eingerichtet oder enthält eine E-Mail keinen passenden Empfänger, wird bei pausiertem Versand nichts gesendet. Die Ausnahmeliste kann nur von Personen mit Zugriff auf die technischen Einstellungen verwaltet werden.

---

## 10. Ausführliches Wiki

Das [GitHub-Wiki des HüttenPortals](https://github.com/MasterX185/Huette-Dangstetten/wiki) enthält ergänzende Schritt-für-Schritt-Anleitungen. Öffne im Tab **Hilfe & Support** den Eintrag **GitHub-Wiki** und wähle anschließend im Seitenmenü das gewünschte Thema: Anmeldung, App, Finanzen, Getränke und Auszeichnungen, Administration oder Technik. Die Wiki-Seiten lassen sich auch direkt auf GitHub öffnen.

## 11. Support & Kontakt

Solltest du Fragen haben, dein Konto löschen wollen oder Hilfe benötigen, wende dich bitte an das Admin-Team:
* **Chat:** Sende einen Chat an einen der Admins im **Chat-Tab**
* **E-Mail:** huette-dangstetten@gmx.de
* **GitHub Repository:** [MasterX185/Huette-Dangstetten](https://github.com/MasterX185/Huette-Dangstetten)
