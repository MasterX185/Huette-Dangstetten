<div align="center">
  <img src="../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# UX-Audit HüttenPortal

**Stand:** 22.12.2026  
**Branch:** `develop`  
**Methode:** Statische Bestandsaufnahme von `index.html`, `app.js`, `style.css`, `admin.html`, `admin.js`, `design-presets.mjs` und den vorhandenen Tests. Es wurde kein manueller Browser-/Viewport-Test durchgeführt; die Bewertung beschreibt daher implementierte Abläufe und codebasierte UX-Risiken, keine gemessenen Nutzertests.

## Ausgangslage und Architektur

- Die vorherige SPA-Migrationsstufe ist im aktuellen Arbeitsstand vorhanden: `index.html` lädt `src/main.js`; dieses lädt die bestehende Fachlogik aus `app.js`. Die Einträge in `src/tabs/` delegieren noch an die bestehende Tab-Auswahl. Die Daten-, Echtzeit- und Interaktionslogik ist damit weiterhin überwiegend in `app.js` (11.671 Zeilen im geprüften Stand), statt bereits fachlich aus der Datei migriert zu sein.
- `style.css` (8.518 Zeilen) ist das gemeinsame Stylesheet für App und Admin-Oberflächen. Es enthält bestehende Theme-, Layout-, responsive und tabbezogene Regeln; Markup, Handler und CSS sind eng an vorhandene IDs, Klassen und `data-*`-Attribute gekoppelt.
- Das separate `admin.html` enthält eine Admin-Kopfzeile und neun Verwaltungsbereiche. `admin.js` prüft das geladene Profil und die Rolle; `configurePanels()` blendet für Nicht-Admins Verwaltungsbereiche aus und führt sie zu den erlaubten Aufgaben. Diese client- und serverseitigen Zugriffskontrollen sind kein Redesign-Spielraum.
- Die Bestandsaufnahme und Baseline beziehen sich auf den bereits geänderten Arbeitsstand der vorausgegangenen SPA-Migration (u. a. `index.html`, `app.js`, `admin.js`, `src/` und `test/`), nicht auf einen unveränderten Checkout.

## App-Bereiche und wichtige Abläufe

| Bereich | Vorhandene Funktionen / UX-Kontext |
| --- | --- |
| Startseite | Aktiver Startseiten-Hinweis, ungelesene Chatnachrichten, unbeantwortete Einladungen, anstehende Termine, Gutscheine und ein Kalender mit Monatswechsel, Abo sowie rollenabhängiger Terminerstellung. Die Übersicht begrenzt einige Listen bereits auf fünf Einträge und bietet Status-/Empty-Text. |
| Einladungen | Einladungsliste und für Admins ein umfangreicher Editor mit Empfängern, Vorlagen, Datum/Uhrzeit, Ort/Karte und Details. Einladung und allgemeiner Termin teilen sich nahe beieinanderliegende Abläufe, haben aber unterschiedliche Sichtbarkeit und Benachrichtigungsregeln. |
| Chat | Raum-/Kanal-Seitenleiste, Chat-Hauptfenster, Präsenz, Tippstatus, Lesestatus, Antworten, Anhänge/Medien, Spracheingabe und Umfragen. Unter 768 px werden Raumliste und Chatansicht nacheinander bedienbar; die vorhandenen Echtzeitlistener und Chat-IDs müssen erhalten bleiben. |
| Rangliste / Abrechnung | Getränke und Ausgaben insgesamt oder je Hüttenfest, Sortierung nach Ausgaben, Getränken, Einzelkäufen und Flatrates; Admin-Verwaltung führt ins separate Admin-Panel. Status und Kennzahlen sollten verständlich bleiben und dürfen nicht nur über Farbe codiert werden. |
| Nutzer / Profile | Verzeichnis, Aktivitätsübersichten, Statistikdiagramme und nutzerbezogene Ereignisse; Profil-/Mitgliederinteraktionen hängen an bestehenden Auswahl- und Darstellungsfunktionen. |
| Blog | Beitragsliste und Admin-Editor mit umfangreicher Markdown-Werkzeugleiste, Datei-/Medieneinbettung, Vorschau und Veröffentlichen/Bearbeiten. Editor und Liste teilen eine Ansicht. |
| Fotoalbum | Upload-Formular mit Anlass, Beschreibung und Datei sowie Medien-Grid; Uploadstatus und Hinweise zu Größenlimits sind bereits vorhanden. |
| Event-Anfragen | Eigene, standardmäßig verborgene Ansicht für eingehende Gästeanfragen und Antwortdetails; Admin-Zugriff und Navigation sind rollenabhängig. |
| Einstellungen | Suchbare Bereiche für Profil, Darstellung, Benachrichtigungen, Konto & Sicherheit, App & Infos sowie Administration. Enthält Profilmedium/Avatar, Navigation, Push/E-Mail, MFA, Abmeldung und Admin-Werkzeuge; die Design- und Hell/Dunkel-Steuerung liegt derzeit noch im Seitenmenü statt in den Darstellungseinstellungen. |
| Hilfe & Support | Hilfe-/Dokumentansicht mit geladenen Dokumentinhalten; separate Hilfemodal- und Einführungs-/Tour-Abläufe bleiben zusätzlich bestehen. |
| Übergreifende Dialoge | Anmeldung/Registrierung, MFA, Termin-/Kalenderformulare, Event-Anfrage, Chat-Umfragen/-Medien, Tour, Gutscheine und Statusmeldungen sind Teil derselben zentralen HTML-Seite. Änderungen müssen modale Tastaturbedienung und bestehende Handler beachten. |

## Ist-/Soll-Matrix der Informationsarchitektur

Die Ist-Beschreibung folgt den vorhandenen Ansichten und Funktionen in `index.html`/`admin.html` sowie den zugehörigen Handlern. Die Soll-Struktur ordnet vorhandene Inhalte neu; sie führt keine zusätzlichen fachlichen Funktionen ein.

| Bereich | Aktuelle Reibung / Ist-Aufbau | Zielgruppe und reduzierte Struktur | Sichtbar lassen / in Unterbereiche oder Kontext verlagern |
| --- | --- | --- | --- |
| Startseite | Ankündigung, Einladungs-/Chatstatus, Eventübersicht, Gutscheinhinweis und Kalender konkurrieren um Aufmerksamkeit. | **Übersicht:** Begrüßung und kompakter Status → Wichtiges → nächstes Event → Aktivität. | Zeitkritische Hinweise und nächste Aktion zuerst; Kalender- und Listenansichten über klare „Alle anzeigen“-Zugänge erreichen; Schnellzugriffe auf wenige häufige Ziele begrenzen. |
| Einladungen und Termine | Einladungsliste und umfangreicher, rollenabhängiger Editor liegen im selben Bereich; Kalenderfunktionen erscheinen zusätzlich auf der Startseite. | **Termine & Einladungen:** Übersicht/Kalender → kommende und vergangene Termine → Einladungen; Event-Anfragen als eigener Admin-Unterbereich. | Status, Datum und nächste Antwortaktion sichtbar; Erstellen/Bearbeiten, Vorlagen und seltene Einstellungen in den passenden Editor-/Detailzustand. Kalenderdaten nicht doppelt laden. |
| Chat | Raumliste, Konversation, Präsenz, Status, Medien und weitere Aktionen bilden einen dichten Kommunikationsbereich. | **Community → Chat:** Raum-/Unterhaltungsauswahl → fokussierte Nachrichtenansicht → Medien/Details und weitere Aktionen bei Bedarf. | Nachrichten und Eingabe im Vordergrund; seltene Aktionen kontextuell anbieten. Raumwechsel, Echtzeitlistener, Lesestatus und bestehende Chat-Hooks erhalten. |
| Mitglieder / Profile | Verzeichnis, Aktivität, Kennzahlen und ausgewählte Profile liegen nahe beieinander; Einstellungen enthalten zusätzlich das eigene Profil. | **Community → Mitglieder:** Suche/Filter → Mitgliederliste → einzelnes Profil; eigenes Profil bleibt unter Einstellungen/Profil. | Suche und Kontakt-/Profilaktionen zugänglich halten; Statistik-/Aktivitätsdetails an das jeweilige Profil binden, nicht redundant in der Liste darstellen. |
| Blog | Beitragsübersicht und umfangreicher Admin-Editor samt Markdown, Medien und Vorschau teilen den Bereich. | **Medien → Blog:** Beiträge/Filter → Lesemodus → Erstellen/Bearbeiten nur bei berechtigter Rolle. | Lesen und Beitragstitel/Autor/Datum im Vordergrund; Werkzeugleiste und Vorschau erst im Editor zeigen, Upload- und Veröffentlichungsaktionen erhalten. |
| Fotoalbum | Upload-Formular und Medien-Grid konkurrieren innerhalb derselben Ansicht; Filter/Informationen ergänzen den Medienbereich. | **Medien → Fotoalbum:** Alben/Übersicht → Fotos → Upload → Medieninformationen. | Grid und kompakte Filter zuerst; Upload als klarer eigener Zustand, Metadaten/seltene Aktionen zur ausgewählten Datei. Storage- und URL-Verhalten bleibt gleich. |
| Rangliste / Abrechnung / Gutscheine | Kennzahlen unterscheiden Getränke, Einzelkäufe, Flatrates und Zeiträume; Gutscheinansichten/-aktionen sind zusätzlich an Dialoge und berechtigte Verwaltungsabläufe gebunden. | **Hüttenbetrieb → Abrechnung:** Flatrates, Getränke, Einzelkäufe/Geschenke, Gutscheine und Historie als klar beschriftete Unterbereiche. | Gesamtstatus und Zeitraum zuerst; Buchungsart textlich ausweisen, Historie und Details kontextuell. Buchungs-, Gutschein- und Abrechnungslogik nicht ändern. |
| Event-Anfragen | Eigene administrative Ansicht für Gästepostfach und Anfragedetails, für normale Konten nicht verfügbar. | **Termine & Einladungen → Event-Anfragen (Admin):** Liste → ausgewählte Anfrage und Antwortverlauf. | Offene Anfragen/Status schnell erfassbar; Antwortdetails an Auswahl binden. Bestehende Rollen- und Serverprüfungen unverändert lassen. |
| Einstellungen | Bereits vorhandene Such-/Kategorienavigation für Profil, Darstellung, Benachrichtigungen, Konto/Sicherheit, App/Info und Administration; in den Panels viele Optionen und teils lange Abschnitte. Designauswahl und Hell/Dunkel-Schalter verbleiben zusätzlich im Seitenmenü. | **Einstellungen als Muster:** Kategorieübersicht → fokussierter Unterbereich → zusammenhängende Optionen mit erklärendem Text und Statusfeedback. | Suchbarkeit, Kategorien und Rückorientierung als Referenz für andere Bereiche verwenden; Design-/Darstellungssteuerung in den passenden Einstellungsbereich integrieren; Admin-Einstellungsgruppen weiterhin rollenabhängig. Keine Präferenzen zurücksetzen. |
| Hilfe / sonstige Dialoge | Hilfe, Tour, Anmeldung/MFA, Termin-/Chat-/Gutschein-Dialoge liegen als eigenständige Overlay- oder Einstiegserlebnisse vor. | **Mehr → Hilfe & Support**; Dialoge bleiben kontextbezogene Abläufe des jeweiligen Bereichs. | Dialog nur bei Aktion öffnen, klare Schließen-/Zurückbedienung und verständlicher Status; keine zweite Navigation in Dialoge einbauen. |
| Admin: Hüttenbetrieb | Kasse, Hütten-Aufgaben und Einkaufsliste sind bereits gruppiert; die Kasse umfasst mehrere Kennzahlen, Buchungsschritte, Suche, Gastverwaltung und Aktionen. | **Betrieb:** Kasse → Aufgaben → Einkauf; Kassenablauf selbst als Schrittfolge Namen → Produkte/Buchung beibehalten. | Laufende Buchungsaktion und Status vorn; Gastverwaltung und seltene Werkzeuge aufklappbar, gefährliche Eventabschluss-Aktion ausdrücklich bestätigt lassen. |
| Admin: Verwaltung / Bestand | Produkte & Preise, Auszeichnungen und Lagerverwaltung existieren als zusammengehörige Gruppe; Rollenattribute schränken diese Ziele ein. | **Verwaltung:** Produkte/Preise → Lager → Auszeichnungen. | Häufige Bestands-/Produktaktion auffindbar, Details in jeweiligem Panel; Nicht-Admins erhalten keine zusätzlichen Ziele oder Aktionen. |
| Admin: Finanzen / Kommunikation | Finanzübersicht, Startseiten-Hinweis und Newsletter sind derzeit gemeinsam gruppiert, obwohl sie unterschiedliche Aufgaben haben. Ein eigenes Dashboard ist nicht vorhanden. | **Finanzen** und **Kommunikation:** Finanzübersicht; Startseiten-Hinweis und Newsletter. | Gruppenüberschriften an die tatsächlichen Funktionen anpassen; kein künstliches Dashboard hinzufügen und alle vorhandenen Admin-Gates erhalten. |

### Vorgeschlagene Navigation

Die Gruppen sind eine Orientierungsebene über den bereits vorhandenen Zielen, keine Löschung oder Umbenennung der individuellen Ziele. Nutzer können weiterhin einzelne Ziele nach eigener Wahl in Leiste, „Mehr“ und/oder Seitenmenü platzieren.

| Gruppe | Vorhandene Ziele / Unterbereiche | Platzierung und Sichtbarkeit |
| --- | --- | --- |
| Start | Startseite / Übersicht | Standardmäßig direkt und prominent; Nutzer dürfen die Platzierung ändern. |
| Termine & Einladungen | Einladungen, Kalenderübersicht (Startseite), Event-Anfragen | Einladungen als reguläres Ziel; Event-Anfragen nur nach bestehendem Admin-Rollengate. |
| Community | Chat, Mitglieder/Nutzer, Profile | Chat und Mitglieder als direkte Community-Ziele; Profilbearbeitung unter Einstellungen. |
| Medien | Blog, Fotoalbum | Beide bestehenden Ziele gruppieren; keine neuen Medien-Unterseiten erfinden. |
| Hüttenbetrieb | Rangliste/Abrechnung/Gutscheine, Hütten-Aufgaben | Öffentliche Ansichten und Admin-Einstiege rollenabhängig unterscheiden; bestehende Ziele erhalten. |
| Mehr | Einstellungen, Hilfe & Support sowie persönliche Leisten-Overflow-Ziele | „Mehr“ nur bei Overflow; übrige Ziele über Seitenmenü weiterhin erreichbar. |
| Administration | Admin-Panel und Event-Anfragen | Nur für berechtigte Rollen sichtbar; bestehende Rollen-/Serverkontrollen maßgeblich. |

Diese Gruppierung ist die Informationsarchitektur für die nächsten Umsetzungsschritte. Die individuelle Navigation bleibt absichtlich unabhängig: Dasselbe Ziel darf mehrfach erreichbar sein, während „Mehr“ ausschließlich die nicht direkt sichtbaren, ausgewählten unteren Leisten-Ziele enthält.

## Navigation und Personalisierung

- Es existieren zwei Navigationsflächen: `#app-menu` als Seitenmenü und `#bottom-nav` als mobile Leiste. Beide verwenden für Tabwechsel gemeinsame `data-menu-tab`-Ziele; `app.js` aktualisiert die aktive Markierung, den Titel und die Browser-History.
- `BOTTOM_NAV_ITEMS` kennt zwölf Ziele (`home`, `invite`, `chat`, `blog`, `gallery`, `leaderboard`, `members`, `profile`, `hut-tasks`, `event-requests`, `admin-panel` und `help`). Die Einstellungen enthalten einen Kapazitätsregler von 1 bis 12, je eine Checkboxliste für Leiste und Seitenmenü sowie ein bedingtes „Mehr“ für ausgewählte Leisten-Ziele über der Kapazität.
- Die Profilpräferenzen heißen `bottomNavigation`, `bottomNavigationItems`, `sidebarNavigationItems` und `bottomNavigationCapacity`. Admin-only-Ziele bleiben rollenabhängig verborgen; `hut-tasks` und Admin-Panel verweisen auf Ansichten in `admin.html`, teils mit `view`-Parameter. Ein externer Landingpage-Link ist zusätzlich im Seitenmenü.
- Das Seitenmenü ordnet vorhandene Ziele jetzt den Gruppen Start, Termine & Einladungen, Community, Medien, Hüttenbetrieb, Mehr und Administration zu. Gruppen ohne sichtbare Ziele verschwinden, sodass persönliche Auswahl und Rollenfilter keine leeren Kategorien hinterlassen.
- `handleNavigationPlacementChange()` speichert beide Listen unabhängig; dasselbe Ziel kann daher zugleich in Leiste und Seitenmenü erscheinen. Wird ein Ziel aus einer Liste entfernt, bleibt seine andere Platzierung aktiv; wird die letzte untere Leisten-Auswahl entfernt, verhindert die bestehende Regel eine leere aktive Leiste.
- Wenn die untere Navigation deaktiviert ist, werden alle App-Ziele im Seitenmenü gezeigt. Im Leistenmodus erscheinen dort nur explizit gewählte Seitenleisten-Ziele; das „Mehr“-Menü enthält ausschließlich ausgewählte Leisten-Ziele oberhalb des Kapazitätslimits. Legacy-Defaults, Admin-Filter, aktive Markierung und Tastaturbedienung bleiben erhalten.

## Themes, Tokens und UI-Muster

- `app.js` stellt 29 benannte Basisdesigns und 200 zusätzliche Designs aus `design-presets.mjs` bereit. Die Tests decken die zusätzlichen Designs sowie jeweils vollständige, unterschiedliche helle und dunkle Paletten ab. `applyDesign()` setzt Design-/Layout-Datenattribute; `applyTheme()` schaltet hell/dunkel, und Nutzerauswahl wird im Profil gespeichert. Die Theme-Umschaltung verwendet außerdem `localStorage` für den hell/dunkel-Zustand.
- Zentrale CSS-Tokens umfassen `--background`, `--surface`, `--surface-container`, `--surface-container-high`, `--text`, `--text-muted`, `--border`, `--border-strong`, `--primary`, `--primary-dark`, `--primary-light`, `--secondary`, `--accent`, `--danger`, `--success`, `--radius-*`, `--shadow` und `--focus-ring`. Helle/dunkle Defaults liegen in `:root` und `:root[data-theme="dark"]`; Designpaletten können Werte überschreiben.
- Wiederverwendete Muster sind u. a. `.card`, `.btn-primary`, `.btn-secondary`, `.form-group`, `.notification-option`, `.settings-section`, Badges/Status-Badges, Modaldialoge, Chat- und Medienkomponenten. Diese bestehenden Muster sind die Grundlage; ein neues UI-Framework ist nicht erforderlich.
- Die Styles nutzen bereits Theme-Variablen, enthalten aber auch Inline-Stile und einzelne feste Farbwerte (z. B. Statusfarben bzw. Button-/Warnungsfarben). Neue oder vereinheitlichte Regeln sollten deshalb Tokens und sichere Fallbacks bevorzugen und bestehende Speziallayouts nicht durch globale Overrides nivellieren.
- Das Stylesheet enthält Reduced-Motion-Regeln und zahlreiche `:focus-visible`-Stile, aber ihre Abdeckung und Sichtbarkeit sind nicht in einem Browser oder für alle Themes geprüft. Die globale Reduced-Motion-Regel reduziert Animationen und Transitionen; neue Animationen müssen sich daran orientieren.

## Responsive und barrierebezogene Beobachtungen

- Der Stylesheet-Scan fand 32 width-basierte `@media`-Regeln mit unterschiedlichen Schwellen, unter anderem 420, 540, 640, 760/767, 768, 900 und 1000 px. Es gibt spezifische Mobilregeln für Chat, Einstellungen, Dialoge sowie einzelne Design-/Layoutfamilien.
- Die Oberfläche enthält bereits benannte Bereiche, `aria-label`, `aria-controls`, `aria-expanded`, Live-Statusregionen und einige Tastatur-/Fokusbehandlungen. Diese bestehenden Verträge müssen bei Änderungen überprüft statt ersetzt werden.
- Noch nicht verifiziert sind reale Viewports (kleines/großes Smartphone, Tablet, Desktop), horizontaler Überlauf, Touch-Zielgrößen, Fokusführung in Dialogen, Screenreader-Ansagen und Kontrast für mehrere Designfamilien. Das ist ein Validierungsbedarf, kein aus Quelltext allein belegter Fehler.

## Admin-Panel und Berechtigungsgrenzen

- `admin.html` gruppiert neun Bereiche: Kasse, Newsletter, Produkte & Preise, Auszeichnungen, Lagerverwaltung, Finanzübersicht, Startseiten-Hinweis, Hütten-Aufgaben und Einkaufsliste. Kassenabläufe enthalten zusätzlich Schrittführung, Suche, Buchungsstatus und einen Kompetenzmodus; Tabellen, Formulare und gefährliche Aktionen müssen den jeweiligen Arbeitskontext behalten.
- `admin.js` setzt die Rolle nach Profilprüfung, verbirgt Nicht-Admin-Ansichten und erlaubt ihnen die vorgesehenen Aufgabenfunktionen. Admin-Bereiche sind im Markup teilweise mit `data-admin-only` versehen; in der UI vorhandene Sichtbarkeit ist kein Ersatz für die vorhandenen Daten-/Serverprüfungen.
- Gestaltung kann Gruppierung, Lesbarkeit und responsive Bedienung verbessern, darf aber weder `configurePanels()`-Logik, Auth-Weiterleitungen, Rollenprüfungen noch serverseitige Regeln ändern.

## Priorisierte UX-Verbesserungen

Die Priorisierung beschreibt den im Ausgangs-Audit festgestellten Bedarf; den Umsetzungsstand dieses Nachtrags dokumentiert der folgende Abschnitt.

1. **P0 – Navigation unabhängig personalisierbar machen:** Den vorhandenen Kapazitätsregler, Leisten-/Seitenmenü-Checkboxen und bedingtes „Mehr“ beibehalten, aber die gegenseitige Abwahl desselben Ziels entfernen. Das Profil muss beide Platzierungen und die Reihenfolge speichern können; Nutzer müssen Ziele auch ausdrücklich aus beiden Flächen entfernen können. Legacy-Defaults, Admin-Filter, Overflow und Tastatur-/History-Verhalten absichern.
2. **P1 – Themefähige gemeinsame Grundlagen:** Bestehende Karten, Buttons, Formulare, Status, Empty States, Dialoge und Fokuszustände konsistent ausrichten, ohne für alle Screens denselben Kartenaufbau zu erzwingen. Tokens, kontrastreiche Designs, Layout-Presets und Reduced Motion als feste Prüffälle verwenden.
3. **P1 – Startseite fokussieren:** Vorhandene Live-Daten wiederverwenden, Ankündigung und zeitkritische Termine/Einladungen vor nachrangigen Übersichten priorisieren, Listen begrenzen und Lade-/Fehler-/Leerzustände klar halten. Kalenderaktionen und Badges nicht doppelt laden.
4. **P1 – Informationsarchitektur über Bereiche umsetzen:** Die Ist-/Soll-Matrix als Leitlinie für fokussierte Startseite, Bereichsgruppen und kontextuelle Aktionen verwenden. Dichte Abläufe in Einladungseditor, Chat, Blog/Medien, Galerie, Mitglieder/Profile und Abrechnung entlasten, ohne IDs, Handler, Upload-/Storage-Verhalten, Realtime-Listener oder Statusinformationen zu verlieren.
5. **P2 – Einstellungen und Admin-Informationen gliedern:** Bereits vorhandene Such-/Unterbereichsnavigation beibehalten, Beschreibungen/Feedback stärken und lange Administrations- bzw. Finanzansichten besser auf Suche, Status, Tabellenbreite und gefährliche Aktionen ausrichten, ohne Zugangsgates anzutasten.
6. **P2 – Responsive und barrierebezogene Prüfung:** Viewports und Theme-Kombinationen manuell ablaufen, Tastaturfokus/Dialogs, Touch-Bedienung, Reduced Motion, Statuskontrast und Textüberläufe dokumentieren; reine CSS-Anpassungen mit App- und Android-Build regressionsprüfen.

## Risiken und Leitplanken

- `index.html` ist umfangreich und enthält viele feste IDs sowie Inline-Stile; keine Tab-Markups oder Handler-Verträge ohne zwingenden Grund umstrukturieren.
- `app.js` enthält Navigation, Datenladen, Chat-Echtzeitlogik, Theme-/Profilpräferenzen und zahlreiche Funktionen. Die vorherige Modulstruktur delegiert derzeit noch an diesen Bestand; UX-Schritte sollen keine Doppelinitialisierung oder Backend-/Datenarchitekturänderung einführen.
- `style.css` ist lang und besitzt zahlreiche responsive sowie designbezogene Regeln. Änderungen gezielt an vorhandene Komponenten und Breakpoints anschließen, keine globalen Theme-Sonderfälle stapeln.
- Die Navigation speichert persönliche Präferenzen im bestehenden Profil; neue Kapazitäts-, Reihenfolge- und Platzierungseinstellungen benötigen rückwärtskompatible Defaults, dürfen aber eine ausdrücklich leere Auswahl nicht erneut aktivieren.
- `configurePanels()` und weitere Admin-/Serverprüfungen bleiben unverändert. Keine Datenbankmigration und keine Änderung an Firebase-, Neon-, Worker-, Storage- oder Android-Architektur.

## Umgesetzte Informationsarchitektur

- **Navigation:** Die Platzierungskontrollen sind unabhängig; ein Ziel kann in unterer Leiste und Seitenmenü gleichzeitig auftauchen. Das Seitenmenü ist in Start, Termine & Einladungen, Community, Medien, Hüttenbetrieb, Mehr und Administration gruppiert. „Mehr“ enthält weiterhin ausschließlich den Overflow der ausgewählten Leisten-Ziele.
- **Startseite:** Begrüßung und Ankündigung stehen vor einer gewichteten Übersicht. Es erscheinen höchstens das nächste bestätigte Event, drei offene Einladungen und drei Räume mit ungelesenen Nachrichten; Datum/ganztägig, Ort und RSVP sind beschriftet. Zwei aktuelle Blogbeiträge nutzen denselben bestehenden Live-Listener und werden nicht separat nachgeladen. Kalender und Gutscheine sind sekundär einklappbar.
- **Termine und Chat:** Der Admin-Einladungseditor bleibt rollenabhängig und ist zunächst eingeklappt. Raumliste, Konversation und Eingabe bleiben der Chat-Hauptfluss; Datei, Spracheingabe und Umfrage sind in einem fokussierbaren „Weitere Chat-Aktionen“-Menü gebündelt.
- **Blog und Fotoalbum:** Blogliste und Editor sind getrennte, zugängliche Ansichten; der Editor-Tab ist nur für Admins sichtbar. Der Galerie-Upload ist einklappbar, während die Medienübersicht primär bleibt.
- **Mitglieder, Profile und Rangliste:** Das Mitgliederverzeichnis steht vor Aktivitäts-/Statistikdetails. Auszeichnungen, Verlauf, Gutscheine und Statistiken je Hüttenfest in Einzelprofilen sowie die eventbezogene Rangliste sind bei Bedarf aufklappbar; Gesamt-Rangliste und Profil-Kerninformationen bleiben schnell sichtbar.
- **Admin-Panel:** Die neun vorhandenen Ziele sind nach Hüttenbetrieb, Verwaltung/Bestand, Finanzen und Kommunikation gruppiert; die Navigation bricht responsiv um statt horizontal zu scrollen. Es wurde kein Dashboard erfunden.
- **Abrechnung und Berechtigungen:** Abrechnungs- und Buchungslogik, Admin-Authentifizierung, Rollenprüfungen, `configurePanels()`, Event-/Chat-Listener, Upload-/Storage-Flows und bestehende DOM-IDs wurden nicht geändert.

## Test- und Build-Baseline

Ausgeführt auf dem ursprünglichen Arbeitsstand vor diesem Redesign-Nachtrag auf `develop`:

| Prüfung | Ergebnis |
| --- | --- |
| `npm test` | Erfolgreich: 53 Tests bestanden, 0 fehlgeschlagen, 0 übersprungen (Node-Test-Runner, ca. 1,18 s). Dazu zählen Auth-/Router-/State-, Designpreset-, MFA-, Offline-, Avatar- und native Feature-Tests. |
| `npm run build` | Erfolgreich mit Vite 8.4.5; 85 Module transformiert. Vite meldet weiterhin `app`-Chunk 502,58 kB (gzip 140,84 kB), oberhalb des 500-kB-Warnwerts. |
| Browser-/Geräte-Smoke-Test | Nicht durchgeführt; für die Folgeschritte noch offen. |
| Worker-Tests / Android-Debug-Build | Nicht Teil dieser Baseline-Ausführung; nach UI-Änderungen entsprechend dem Projektplan prüfen, sofern betroffen. |

Die Test-/Build-Ergebnisse sind eine Ausgangsreferenz für die folgenden Redesign-Schritte und kein Nachweis, dass alle Login-, Admin-, Chat- oder Viewport-Flows manuell geprüft wurden.

## Verifikation dieser Umsetzung

| Prüfung | Ergebnis |
| --- | --- |
| `npm test` | Erfolgreich: 59 Tests bestanden, 0 fehlgeschlagen oder übersprungen; umfasst Navigation mit gleichzeitiger Platzierung, Overflow und Rollenfilter. |
| `npm --prefix image-worker test` | Erfolgreich: 113 Tests bestanden, 0 fehlgeschlagen oder übersprungen. |
| `npm run build` | Erfolgreich mit Vite 8.4.5; 86 Module transformiert. App-Chunk 512,76 kB (gzip 143,95 kB), weiterhin über dem 500-kB-Warnwert. |
| `npm run android:debug` | Erfolgreich: Vite-Build, Capacitor-Sync und Gradle `assembleDebug`. APK: `android/app/build/outputs/apk/debug/app-debug.apk`, Paket-ID `de.huette.dangstetten.portal.debug`. Debug-Google-Services wurden wie vorgesehen übersprungen; native Firebase-Funktionen brauchen eine Registrierung der Debug-Paket-ID. Gradle meldet zusätzlich veraltete Funktionen mit möglicher Inkompatibilität ab Gradle 10. |
| Manuelle Browser-/Viewport-Prüfung | Nicht durchgeführt. Darstellung, Screenreader-Ausgabe und horizontale Überläufe müssen noch auf realen Smartphone-, Tablet- und Desktop-Viewports visuell geprüft werden. |

## Folgeauftrag: bestätigte UX-Befunde

Codebasierte Nachprüfung vom 22.12.2026. Umsetzungsstatus bezieht sich auf den aktuellen Arbeitsstand; ein manueller Browser-/Gerätetest wurde weiterhin nicht durchgeführt.

| Befund | Codegrundlage und Auswirkung | Umsetzung / Status |
| --- | --- | --- |
| Seitenmenü wird von der unteren Leiste überlagert | `#app-menu` hatte `z-index: 1200`; die mobile `#bottom-nav` lag bei `z-index: 1250` und reichte bis zum unteren Fensterrand. | Behoben: Menü/Scrim liegen über der Leiste; das Menü scrollt mit Safe-Area-Padding. Manuelle Touch-/Viewport-Prüfung bleibt offen. |
| Navigation lässt sich nicht vollständig abwählen oder sortieren | `handleNavigationPlacementChange()` erzwang mindestens eine Platzierung; es gab keine Reorder-Steuerung. | Behoben: versionierte, voneinander unabhängige Auswahlen, bewusst leere Werte, Reihenfolgensteuerung und Overflow-Status; bei abgewählten Einstellungen erscheint ein Wiederherstellungszugang. Legacy-Defaults bleiben erhalten. |
| Designauswahl lag außerhalb der Einstellungen | `#design-select` und `#theme-toggle-btn` befanden sich zuvor im Seitenmenü. | Behoben: Design- und Hell/Dunkel-Steuerung stehen unter Darstellung; die bestehende Speicherung im Nutzerprofil bzw. `localStorage` bleibt unverändert. |
| Admin unterstützte Zusatzdesign-Presets nicht vollständig | `admin.js` setzte nur `data-design` für die 29 Basisnamen; Zusatzpaletten und Layoutvariablen fehlten. | Behoben: App und Admin verwenden dieselbe Liste und denselben Resolver für 29 Basis- plus 200 Zusatzdesigns. Automatisierte Tests prüfen Palette und Layout; visuelle Gegenprüfung ist offen. |
| Kalender-/Chat-Ergänzungen | Kalender ohne aktuellen Monats-Sprung/Today-Markierung; Fest-Countdown und Chat-Nachrichtendatum fehlten. | Behoben: „Heute“-Sprung, `aria-current="date"`-Markierung, Timer nur für angekündigte und eingeladene Hüttenfeste sowie Datum/Uhrzeit für Chatnachrichten und Umfragen. Vier gezielte Resolver-/Formatierungstests bestehen. |
| Weitere gemeldete Darstellungsdetails | Datei-Auswahlfelder, Einstellungs-Zurückpfeile und Tabwechsel wurden als konkrete visuelle Fehler gemeldet. | Codekorrekturen umgesetzt: Theme-Tokens für Datei-Buttons, zentrierte SVG-Pfeile und Reduced-Motion-fähige Tab-Einblendung. Geräte-/Theme-Sichtprüfung bleibt offen. |