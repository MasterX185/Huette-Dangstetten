# UX-Audit HüttenPortal

**Stand:** 22.12.2026  
**Branch:** `develop`  
**Methode:** Statische Bestandsaufnahme von `index.html`, `app.js`, `style.css`, `admin.html`, `admin.js`, `design-presets.mjs` und den vorhandenen Tests. Es wurde kein manueller Browser-/Viewport-Test durchgeführt; die Bewertung beschreibt daher implementierte Abläufe und codebasierte UX-Risiken, keine gemessenen Nutzertests.

## Ausgangslage und Architektur

- `index.html` bleibt der zentrale Einstieg und enthält zehn feste App-Ansichten: Startseite, Einladungen, Chat, Rangliste, Nutzer, Blog, Fotoalbum, Event-Anfragen, Einstellungen und Hilfe. Stabile Hooks wie `#app-menu`, `#bottom-nav`, `#tab-home-content`, `#tab-invite-content`, `#tab-chat-content`, `#chat-container`, `#chat-sidebar` und `#chat-main` werden von `app.js` verwendet und sind als DOM-Vertrag zu behandeln.
- Die vorherige SPA-Migrationsstufe ist im aktuellen Arbeitsstand vorhanden: `index.html` lädt `src/main.js`; dieses lädt die bestehende Fachlogik aus `app.js`. Die Einträge in `src/tabs/` delegieren noch an die bestehende Tab-Auswahl. Die Daten-, Echtzeit- und Interaktionslogik ist damit weiterhin überwiegend in `app.js` (11.334 Zeilen), statt bereits fachlich aus der Datei migriert zu sein.
- `style.css` (8.193 Zeilen) ist das gemeinsame Stylesheet für App und Admin-Oberflächen. Es enthält bestehende Theme-, Layout-, responsive und tabbezogene Regeln; Markup, Handler und CSS sind eng an vorhandene IDs, Klassen und `data-*`-Attribute gekoppelt.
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
| Einstellungen | Suchbare Bereiche für Profil, Darstellung, Benachrichtigungen, Konto & Sicherheit, App & Infos sowie Administration. Enthält Profilmedium/Avatar, Theme, Navigation, Push/E-Mail, MFA, Abmeldung und Admin-Werkzeuge. |
| Hilfe & Support | Hilfe-/Dokumentansicht mit geladenen Dokumentinhalten; separate Hilfemodal- und Einführungs-/Tour-Abläufe bleiben zusätzlich bestehen. |
| Übergreifende Dialoge | Anmeldung/Registrierung, MFA, Termin-/Kalenderformulare, Event-Anfrage, Chat-Umfragen/-Medien, Tour, Gutscheine und Statusmeldungen sind Teil derselben zentralen HTML-Seite. Änderungen müssen modale Tastaturbedienung und bestehende Handler beachten. |

## Navigation und Personalisierung

- Es existieren zwei Navigationsflächen: `#app-menu` als Seitenmenü und `#bottom-nav` als mobile Leiste. Beide verwenden für Tabwechsel gemeinsame `data-menu-tab`-Ziele; `app.js` aktualisiert die aktive Markierung, den Titel und die Browser-History.
- `BOTTOM_NAV_ITEMS` kennt zwölf Ziele (darunter `home`, `invite`, `chat`, `blog`, `gallery`, `leaderboard`, `members`, `profile`, `hut-tasks`, `event-requests`, `admin-panel` und `help`). Standardmäßig sind sieben Ziele in `bottomNavigationItems` gespeichert. `event-requests` und `admin-panel` sind als Admin-only gekennzeichnet; `hut-tasks` und Admin-Panel führen in `admin.html`, teils mit `view`-Parameter. Ein externer Landingpage-Link ist zusätzlich im Seitenmenü.
- Profilpräferenzen `bottomNavigation` und `bottomNavigationItems` steuern bereits Leistenmodus und Zielauswahl. Nicht ausgewählte Ziele bleiben bei aktiviertem Leistenmodus im Seitenmenü; die sichtbaren Leisten-Ziele können horizontal überlaufen und die Leiste unterstützt Pfeiltasten-Scrollen.
- Die jetzigen Einstellungen bieten nur einen Ein/Aus-Schalter und Checkboxen für Ziele. Es gibt weder einen Regler für die Anzahl direkter Leistenplätze noch getrennte, explizite Zuordnungen für untere Leiste und Seitenleiste oder eine „Mehr“-Gruppe. Das ist der prioritäre Navigationsmangel; bestehende Auswahl, Reihenfolge, alte Profile und Rollenfilter müssen bei der Erweiterung erhalten bleiben.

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

1. **P0 – Navigation personalisierbar und erreichbar machen:** Barrierearmen Kapazitätsregler ergänzen, direkte Leisten-Ziele und Seitenleisten-Ziele getrennt konfigurierbar machen und „Mehr“ nur bei echtem Overflow anzeigen. Legacy-Profilwerte, Admin-Ziele, Tastatur-/History-Verhalten und erreichbare Ziele absichern.
2. **P1 – Themefähige gemeinsame Grundlagen:** Bestehende Karten, Buttons, Formulare, Status, Empty States, Dialoge und Fokuszustände konsistent ausrichten, ohne für alle Screens denselben Kartenaufbau zu erzwingen. Tokens, kontrastreiche Designs, Layout-Presets und Reduced Motion als feste Prüffälle verwenden.
3. **P1 – Startseite fokussieren:** Vorhandene Live-Daten wiederverwenden, Ankündigung und zeitkritische Termine/Einladungen vor nachrangigen Übersichten priorisieren, Listen begrenzen und Lade-/Fehler-/Leerzustände klar halten. Kalenderaktionen und Badges nicht doppelt laden.
4. **P1 – Dichte Fachabläufe einzeln entlasten:** Einladungseditor und Chat auf kleinen Displays, Blog-Editor/Medienvorschau, Galerie-Upload, Ranglistenkennzahlen und Profile/Avatar jeweils anhand ihrer bestehenden Flows ordnen. IDs, Handler, Upload-/Storage-Verhalten, Realtime-Listener und Statusinformationen erhalten.
5. **P2 – Einstellungen und Admin-Informationen gliedern:** Bereits vorhandene Such-/Unterbereichsnavigation beibehalten, Beschreibungen/Feedback stärken und lange Administrations- bzw. Finanzansichten besser auf Suche, Status, Tabellenbreite und gefährliche Aktionen ausrichten, ohne Zugangsgates anzutasten.
6. **P2 – Responsive und barrierebezogene Prüfung:** Viewports und Theme-Kombinationen manuell ablaufen, Tastaturfokus/Dialogs, Touch-Bedienung, Reduced Motion, Statuskontrast und Textüberläufe dokumentieren; reine CSS-Anpassungen mit App- und Android-Build regressionsprüfen.

## Risiken und Leitplanken

- `index.html` ist umfangreich und enthält viele feste IDs sowie Inline-Stile; keine Tab-Markups oder Handler-Verträge ohne zwingenden Grund umstrukturieren.
- `app.js` enthält Navigation, Datenladen, Chat-Echtzeitlogik, Theme-/Profilpräferenzen und zahlreiche Funktionen. Die vorherige Modulstruktur delegiert derzeit noch an diesen Bestand; UX-Schritte sollen keine Doppelinitialisierung oder Backend-/Datenarchitekturänderung einführen.
- `style.css` ist lang und besitzt zahlreiche responsive sowie designbezogene Regeln. Änderungen gezielt an vorhandene Komponenten und Breakpoints anschließen, keine globalen Theme-Sonderfälle stapeln.
- Die Navigation speichert persönliche Präferenzen im bestehenden Profil; neue Kapazitäts-/Platzierungseinstellungen benötigen Defaults und Normalisierung, damit bestehende Profile nicht zurückgesetzt und alle erlaubten Ziele erreichbar bleiben.
- `configurePanels()` und weitere Admin-/Serverprüfungen bleiben unverändert. Keine Datenbankmigration und keine Änderung an Firebase-, Neon-, Worker-, Storage- oder Android-Architektur.

## Test- und Build-Baseline

Ausgeführt auf dem aktuellen Arbeitsstand auf `develop`:

| Prüfung | Ergebnis |
| --- | --- |
| `npm test` | Erfolgreich: 53 Tests bestanden, 0 fehlgeschlagen, 0 übersprungen (Node-Test-Runner, ca. 1,18 s). Dazu zählen Auth-/Router-/State-, Designpreset-, MFA-, Offline-, Avatar- und native Feature-Tests. |
| `npm run build` | Erfolgreich mit Vite 8.4.5; 85 Module transformiert. Vite meldet weiterhin `app`-Chunk 502,58 kB (gzip 140,84 kB), oberhalb des 500-kB-Warnwerts. |
| Browser-/Geräte-Smoke-Test | Nicht durchgeführt; für die Folgeschritte noch offen. |
| Worker-Tests / Android-Debug-Build | Nicht Teil dieser Baseline-Ausführung; nach UI-Änderungen entsprechend dem Projektplan prüfen, sofern betroffen. |

Die Test-/Build-Ergebnisse sind eine Ausgangsreferenz für die folgenden Redesign-Schritte und kein Nachweis, dass alle Login-, Admin-, Chat- oder Viewport-Flows manuell geprüft wurden.