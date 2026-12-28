---
sessionId: session-261222-220048-4gm0
---

# Requirements

### Ziel
Das HüttenPortal wird in Informationshierarchie, Navigation und Bedienbarkeit schrittweise verbessert, ohne einen vollständigen Marken- oder Designwechsel. Alle Funktionen, Berechtigungen, Themes, individuellen Einstellungen und bestehenden Integrationen bleiben erhalten.

### Umfang
- Zuerst wird ein dokumentierter UX-Audit mit einer vollständigen Übersicht der App- und Admin-Bereiche, vorhandenen UI-Muster, Themes und priorisierten Verbesserungen erstellt.
- Navigation, Startseite, Events/Einladungen, Chat, Blog, Galerie, Mitglieder/Profile, Rangliste/Abrechnung/Gutscheine, Einstellungen und Admin-Panel werden in ihren jeweiligen Nutzungskontexten überarbeitet.
- Mobile, Tablet und Desktop erhalten passende Layouts; Tastaturbedienung, sichtbares Feedback, gut erkennbare Status und `prefers-reduced-motion` werden berücksichtigt.
- Bestehende Themes und persönliche Anpassungen bleiben verfügbar. Neue UI-Stile verwenden vorhandene Theme-Variablen statt fest codierter Farben.

### Navigation
- Die bestehende Auswahl an Navigationszielen bleibt erhalten und wird um einen Regler für die Anzahl direkt sichtbarer Ziele ergänzt.
- Nutzer können festlegen, welche Bereiche direkt in der unteren Leiste und welche in der Seitenleiste erscheinen; überzählige untere Ziele sind unter „Mehr“ erreichbar.
- Ein Navigationsziel darf unabhängig voneinander sowohl für die untere Leiste als auch für die Seitenleiste aktiviert sein; die beiden Platzierungen sind keine gegenseitig ausschließenden Kategorien.
- Nutzer können Ziele explizit aus beiden Flächen abwählen; deaktivierte Ziele bleiben im Profil gespeichert und können später wieder aktiviert werden.
- „Mehr“ erscheint nur, wenn ausgewählte Ziele die konfigurierte Leistenkapazität überschreiten. Reihenfolge der Leisten-Ziele ist nutzerspezifisch änderbar.
- Vorhandene gespeicherte Einstellungen werden ohne Zurücksetzen weiterverwendet; ältere Profile erhalten rückwärtskompatible Defaults und Admin-Ziele bleiben rollenabhängig.

### Erweiterter Informationsarchitektur-Auftrag
- Der bereits abgeschlossene Redesign-Stand wird anhand der erweiterten Nutzeranforderung erneut geprüft; bestehende Verbesserungen und DOM-/Datenverträge bleiben erhalten.
- Der Audit dokumentiert für jeden App- und Admin-Bereich die vorhandenen Funktionen, Sichtbarkeit/Platzierung und eine reduzierte Zielstruktur mit Kategorien und Unterbereichen.
- Umfangreiche Bereiche erhalten nur dort einheitliche Unterbereichsnavigation, wo sie zur Orientierung beiträgt; vorhandene Aktionen und Berechtigungen bleiben unverändert.

### Folgeauftrag: UX-Korrekturen und Performance
- Die Erscheinungsbild-/Darstellungseinstellungen umfassen auch die Seitenleisten-Präferenzen; ausgewählte Designs müssen in `index.html` und `admin.html` konsistent wirken, ohne Theme-Namen oder Nutzerwahlen zu ändern.
- Tabwechsel erhalten themefähige, reduzierte Übergänge; Upload-Dateiauswahl, Einstellungs-Zurückpfeile und Chat-Nachrichtendatum werden visuell bzw. inhaltlich korrigiert.
- Die Startseite zeigt bei angekündigtem, für den Nutzer relevantem Hüttenfest einen Countdown; der Kalender bietet „Zum heutigen Monat“ und hebt den aktuellen Tag hervor.
- Vor Performance-Änderungen werden Bundlegrößen und verfügbare lokale Messwerte dokumentiert. Das Audit benennt je Befund Ursache, Auswirkung, Priorität P0–P3, Vorschlag, erwarteten Nutzen und Risiko.
- Performance-Optimierungen erfolgen evidenzbasiert und inkrementell: zuerst die größten drei belegbaren Engpässe priorisieren, danach sinnvolle Start-/Bundle-, Daten-/Listener-, Bild-/Rendering-/CSS- und Netzwerkverbesserungen untersuchen. Keine Datenbankmigration und keine Änderung an Auth, Berechtigungen oder Storage-Verträgen.
- Der Abschlussbericht dokumentiert Änderungen, Vorher-/Nachher-Werte, Bundlegrößen, Tests, offene Grenzen und messbare Empfehlungen; nicht verfügbare Messmethoden werden ausdrücklich ausgewiesen.

### Abnahmekriterien
- Bestehende Funktionen, DOM-Verträge, Themes, Theme-Namen und benutzerspezifische Gestaltungen bleiben erhalten.
- Mobile Navigation bietet eine individuell einstellbare Kapazität, Reihenfolge, getrennte Platzierung und explizite Ausblendung, ohne gespeicherte Präferenzen beim Upgrade zu verlieren.
- Keine Admin- oder sonstigen Berechtigungsprüfungen werden abgeschwächt; keine Datenbankmigration oder Änderung an Firebase-, Neon-, Worker- oder Storage-Architektur erfolgt.
- Responsive Zustände, Reduced Motion, mehrere kontrastreiche und unterschiedliche Themes sowie die bestehenden Test- und Build-Prozesse werden geprüft.

# Technical Design

### Aktueller Aufbau
- `index.html` enthält die statischen App-Bereiche und ihre beständigen IDs, darunter `#app-menu`, `#bottom-nav`, `#tab-home-content`, `#tab-invite-content`, `#tab-chat-content` und `#tab-profile-content`. `app.js` bindet die Interaktionen und Datenlogik an diese Selektoren; die bestehenden dünnen `src/tabs/`-Adapter bleiben erhalten, aber die Tab-Markups werden nicht in JavaScript-Module verlagert.
- `style.css` ist das gemeinsame Stylesheet (rund 8.200 Zeilen) mit bestehenden Theme- und Responsive-Regeln. Das Layout verwendet unter anderem `--background`, `--surface`, `--surface-container`, `--text`, `--text-muted`, `--border`, `--primary`, `--on-primary`, `--radius-*` und `--shadow`.
- `app.js` kennt 29 benannte Basisdesigns sowie 200 zusätzliche, von `design-presets.mjs` gelieferte Designs. `applyTheme()` und `applyDesign()` setzen Theme, Palette und Layout; `test/design-presets.test.mjs` prüft die Zusatzdesigns und erzeugten Paletten.
- Die Navigation wird bereits nutzerspezifisch über `bottomNavigation` und `bottomNavigationItems` im Profil verwaltet. `applyBottomNavigationItems()` berücksichtigt Admin-Ziele und hält bisher nicht ausgewählte Bereiche im Seitenmenü.
- `admin.html` und `admin.js` bilden das separate Verwaltungsportal. `configurePanels()` und `isAdmin` steuern die Admin-Ansichten; diese Zugriffsgates bleiben neben allen bestehenden serverseitigen Prüfungen erhalten.

### Architekturentscheidungen
- **Bestehendes HTML/CSS ausbauen:** Semantische Markups und aktuelle Selektoren bleiben der UI-Vertrag; wiederverwendbare Komponenten werden als gemeinsame, themefähige CSS-Muster in `style.css` gepflegt. Das vermeidet Risiken einer DOM-/Handler-Migration.
- **Bestehende Logik weiterverwenden:** `app.js` und `admin.js` behalten Datenzugriffe, Echtzeitverhalten und Berechtigungsprüfungen. Es werden keine neuen UI-Frameworks, Datenbankmigrationen oder Backend-Architekturen eingeführt.
- **Navigationspräferenzen rückwärtskompatibel erweitern:** Die bisherigen `bottomNavigation`- und `bottomNavigationItems`-Werte bleiben gültig. Ergänzende Kapazitäts-, Reihenfolge- und Seitenleistenpräferenzen werden in denselben bestehenden Nutzerprofilen geführt; ältere Profile erhalten Defaults, neu gespeicherte leere Auswahlwerte bleiben dagegen absichtlich leer. Ein Überschuss an direkt ausgewählten Leisten-Zielen wird über „Mehr“ erreichbar.
- **Theme-Tokens als Vertrag:** Komponenten verwenden die vorhandenen Variablen und sinnvolle Fallbacks für optionale Layout-Tokens. `design-presets.mjs`, Designnamen und bestehende Palette-Berechnung werden nicht unnötig verändert.

### Interaktionsübersicht
```mermaid
graph LR
P[Profil-Einstellungen] --> N[Navigation in index.html]
A[app.js: Navigation und App-Handler] --> N
T[Theme-Tokens in style.css] --> U[App- und Admin-Oberflächen]
I[index.html: App-Bereiche] --> U
D[admin.html] --> U
J[admin.js: Rollen und Admin-Handler] --> D
``` 

### Betroffene Dateien
- `DOCUMENTATION/ux-audit.md`: Audit-Inventar, beobachtete UX-Probleme und priorisierte Umsetzung.
- `index.html`, `style.css`, `app.js`: App-Navigation, Home und tabbezogene Oberflächen im bestehenden DOM.
- `admin.html`, `admin.js`: separates Admin-Layout und Verwaltungsabläufe ohne Änderung der Berechtigungslogik.
- `test/`: gezielte Tests für Navigation, Theme-Kompatibilität und erhaltene Verhalten; bestehende Theme-Tests bleiben maßgeblich.

### Risiken und Gegenmaßnahmen
- Die lange `style.css` enthält mehrere Theme- und Responsive-Overrides. Änderungen werden an den bestehenden Variablen und Breakpoints ausgerichtet und nicht durch ungezielte globale Regeln überlagert.
- Personalisierte Navigation und ältere Profile können uneinheitliche gespeicherte Werte enthalten. Defaults und Normalisierung müssen alte Auswahl erhalten und explizit abgewählte Ziele respektieren.
- `app.js` enthält umfangreiche Funktionalität und der letzte Build meldete bereits einen App-Chunk über 500 kB. Keine großen UI-Abhängigkeiten oder performanzintensiven Animationen hinzufügen; Tab-Funktionen und Chat-Echtzeitlogik unverändert lassen.
- Ein visuelles Problem in einem einzelnen Theme darf nicht als neue Sonderregel für andere Themes behoben werden. Standard-, dunkle, kontrastreiche und Layout-Designs werden jeweils mitgeprüft.

### Ergänzende Umsetzungsschritte

### ✓ Step 8: Informationsarchitektur-Audit aktualisieren
Die vollständige App- und Admin-Struktur wird an der vertieften Anforderung gemessen und als umsetzbare Zielarchitektur dokumentiert.

- Alle vorhandenen App-Tabs, Unteransichten, Dialoge, Funktionen und Admin-Gruppen gegen den Code und den bestehenden UX-Audit abgleichen.
- Für jeden Bereich sichtbare Hauptinhalte, sekundäre/kontextuelle Aktionen und geplante Unterbereiche erfassen; keine vorhandene Funktion auslassen.
- Die Navigation als Gruppen und Ziele definieren und dokumentieren, welche Bereiche direkt, in „Mehr“ oder im Seitenmenü erreichbar sind.
- `DOCUMENTATION/ux-audit.md` um eine vollständige Ist-/Soll-Tabelle und nachvollziehbare Prioritäten ergänzen.

### ✓ Step 9: Gleichzeitige Navigation-Platzierung ermöglichen
Nutzer können ein Ziel unabhängig in der unteren Leiste und der Seitenleiste aktivieren.

- Auswahlfelder beider Navigationen unabhängig speichern und darstellen; doppelte Platzierung ist zulässig.
- Bestehende Profilwerte und Defaults weiterverwenden; eine explizit leere Auswahl darf nicht automatisch wieder aktiviert werden.
- Kapazitätsgrenze, Overflow-„Mehr“, Rollenfilter und aktive Markierung beibehalten.
- Tests für identische Ziele in beiden Navigationsflächen, deren unabhängiges Entfernen und Mehr-Overflow ergänzen.

### ✓ Step 10: Unterbereichsnavigation und mobile Informationshierarchie
Umfangreiche Bereiche erhalten eine konsistente und responsive Navigation für ihre Unterbereiche.

- Bestehende Einstellungen-Navigation als Referenz für Beschriftung, Gruppierung, aktive Auswahl, Suchbarkeit und mobile Anordnung auswerten.
- Ein themefähiges Muster für Unterbereichs-Navigation mit klarer Zurück-/Hauptbereichsorientierung umsetzen, ohne Seitenreload oder unnötige Verschachtelung.
- Vorhandene Tab-IDs, Handler und DOM-Verträge beim Verknüpfen der Gruppen erhalten.
- Die neue Navigation auf schmalen und breiten Viewports sowie mit Tastaturbedienung prüfen.

### ✓ Step 11: Startseite und Fachbereiche nach Zielarchitektur ordnen
Home und bestehende App-Bereiche zeigen priorisierte Inhalte, während seltene Aktionen in klar auffindbaren Unterbereichen bleiben.

- Startseite nach Begrüßung, Wichtigem, nächstem Event, Aktivität und wenigen Schnellzugriffen ordnen; bestehende Live-Daten und Status wiederverwenden.
- Chat, Events/Einladungen, Blog, Galerie, Mitglieder/Profile, Rangliste/Abrechnung/Gutscheine und übrige Bereiche gegen Step 8 prüfen und ihre Inhalte passend gruppieren.
- Nur tatsächlich vorhandene Fachbereiche und Funktionen gruppieren; keine Datenzugriffe, Buchungslogik, Realtime-Listener, Uploads oder Berechtigungen ändern.
- Jeden bearbeiteten Bereich mit vorhandenen Flows und leeren/geladenen Zuständen regressionsprüfen.

### ✓ Step 12: Hauptnavigation, Admin-Struktur und Abschlussvalidierung
App- und Admin-Navigation bilden die dokumentierten Gruppen verständlich ab und bleiben rollenabhängig geschützt.

- Bestehende Ziele im `#app-menu` nach der dokumentierten IA gruppieren; originale DOM-Knoten, Zielattribute, Auswahl und Rollenfilter erhalten und leere Gruppen verbergen.
- `admin.html` anhand der vorhandenen Panels sinnvoll gruppieren; keine künstlichen Kategorien und keine Änderungen an `configurePanels()` oder serverseitigen Gates.
- Gefährliche Aktionen, Tabellen, Status und Such-/Filterabläufe in Desktop- und Mobilansichten prüfen.
- `npm test`, `npm run build`, Worker-Tests und Android-Debug-Build gemäß Betroffenheit ausführen und Ergebnisse dokumentieren.
- Repräsentative Themes, Reduced Motion, Navigation-Overflow und responsive Zustände validieren; offene manuelle Browserprüfungen ausdrücklich notieren.

# Testing

### Validierung
- Während jeder Umsetzungsphase die zugehörigen bestehenden Flows sowie `npm test` prüfen; zum Abschluss `npm run build` ausführen.
- Theme-Prüfungen mit Basis- und Zusatzdesigns durchführen, darunter `forest`, `pixel`, `highcontrast`, dunkle Darstellung und ein Layout-Design. `test/design-presets.test.mjs` muss weiterhin alle 200 Zusatzdesigns abdecken.
- Navigation mit alten Profileinstellungen, neuen Kapazitätswerten, Reihenfolge, bewusst leerer Auswahl, „Mehr“-Overflow, unabhängiger Platzierung und Admin-/Nicht-Admin-Konten prüfen.
- Repräsentative Viewports von kleinem Smartphone bis Desktop auf abgeschnittene Inhalte, horizontalen Überlauf, Touch-Flächen und Dialoggrößen prüfen; Tastaturfokus und `prefers-reduced-motion` einbeziehen.
- Bestehende Authentifizierungs-, Chat-Echtzeit-, Event-, Blog-, Galerie-, Profil- und Admin-Flows auf Regressionen prüfen. Keine Admin-Funktion darf durch Styling oder neue Navigationsoptionen unberechtigt sichtbar oder ausführbar werden.
- `npm --prefix image-worker test` und `npm run android:debug` als Integrationsregressionen ausführen, sofern sie von den UI-Änderungen betroffen sind; keine Worker- oder Android-Architekturänderung ist vorgesehen.

# Delivery Steps

### ✓ Step 1: UX-Audit und priorisierte Bestandsaufnahme
Ein nachvollziehbarer Audit deckt die App- und Admin-Bereiche, UI-Muster, Themes und wichtigsten Reibungspunkte ab.

- `index.html`, `app.js`, `style.css`, `admin.html` und `admin.js` auf Screen-Flows, Interaktionsmuster, DOM-Abhängigkeiten und responsive Regeln erfassen.
- Bestehende Designnamen, CSS-Variablen, Theme-Umschaltung, individuelle Einstellungen sowie Nutzer- und Admin-Navigationsziele in den Audit aufnehmen.
- `DOCUMENTATION/ux-audit.md` mit Übersicht der Bereiche, gefundenen Inkonsistenzen, Risiken und einer priorisierten Verbesserungsliste erstellen.
- Ausgangszustand der bestehenden Tests und Build-Prüfungen festhalten, damit Regressionen während der Migration sichtbar werden.

### ✓ Step 2: Themefähige UI-Grundlagen vereinheitlichen
Gemeinsame Oberflächen erhalten ein ruhigeres, konsistentes Erscheinungsbild, das alle vorhandenen Designs weiter unterstützt.

- Gemeinsame Cards, Buttons, Formulare, Status-Badges, Dialoge, Empty States und Fokuszustände als CSS-Muster in `style.css` vereinheitlichen.
- Vorhandene Theme- und Layout-Variablen bevorzugen und nur bei Bedarf optionale Variablen mit sicheren Standard-Fallbacks ergänzen.
- Typografie, Abstände und Inhaltsbreiten über bestehende responsive Regeln konsistenter machen; keine unnötigen Inline-Farbwerte oder Theme-spezifischen Sonderregeln einführen.
- Dezente Zustandsübergänge und Hover-/Fokus-Feedback ergänzen und unter `prefers-reduced-motion` reduzieren; zentrale Komponenten gegen repräsentative helle, dunkle, kontrastreiche und Layout-Themes prüfen.

### ✓ Step 3: Personalisierte Hauptnavigation überarbeiten
Mobile Leiste und Seitenmenü lassen sich pro Nutzer platzieren und begrenzen, ohne Ziele oder gespeicherte Einstellungen zu verlieren.

- In `index.html` im Bereich `#settings-panel-display` den vorhandenen Navigationsschalter und die Zielauswahl um einen zugänglichen Kapazitätsregler und getrennte Leisten-/Seitenleisten-Zuordnungen ergänzen.
- In `app.js` die bisherige `applyNavigationMode()`, `applyBottomNavigationItems()` und Speicherlogik so erweitern, dass alte `bottomNavigation`-/`bottomNavigationItems`-Profile gültige Defaults behalten.
- Die Anzahl direkt sichtbarer Ziele begrenzen; bei ausgewählten Zielen über diesem Limit „Mehr“ anzeigen und die übrigen Ziele dort gruppiert anbieten.
- Seitenleisten-Ziele und Admin-Ziele entsprechend der bestehenden Rollenlogik anzeigen; individuelle Ausblendung verändert keine Rollenprüfung.
- Tests für alte und neue Einstellungen, Überlauf-/„Mehr“-Zustände, Speichern und Rollenfilter ergänzen; aktive Navigation und Tastaturbedienung prüfen.

### ✓ Step 4: Startseite als fokussierten Überblick gestalten
Die bestehende Startseite priorisiert persönliche und zeitkritische Informationen, ohne ein überladenes Dashboard aufzubauen.

- In `index.html` und den Home-Bereichen von `app.js` Begrüßung, wichtige Mitteilungen, nächste Termine, ungelesene Chatnachrichten und offene Einladungen in klarer Reihenfolge organisieren.
- Die vorhandenen Live-Übersichten und Badges, darunter `homeUnreadCounts`, `homePendingInvitations`, `homeUpcomingEvents` und `renderHomeOverview()`, weiterverwenden statt Daten doppelt zu laden.
- Lange Listen begrenzen und vorhandene Schnellzugriffe zu Events und Chat sichtbar halten; bestehende Event- und Raumaktionen unverändert ansprechen.
- Startseite bei schmalen und breiten Viewports sowie mit leeren, geladenen und fehlerhaften Datenzuständen prüfen.

### ✓ Step 5: Events, Einladungen und Chat optimieren
Termin- und Kommunikationsabläufe werden leichter erfassbar, während Kalender-, Einladungs- und Chat-Echtzeitfunktionen erhalten bleiben.

- `index.html` und `app.js` für Einladungsstatus, Eventkarten, Datum/Uhrzeit/Ort, Kalenderliste sowie Erstellen/Bearbeiten anhand der bestehenden DOM-Elemente überarbeiten.
- Im Chat Absender, Zeitstempel, ungelesene Nachrichten, Anhänge, Aktionen und Eingabebereich klarer strukturieren; `#chat-container`, `#chat-sidebar`, `#chat-main` und Echtzeitlistener erhalten.
- Kleine Displays, Chat-Raum-Auswahl, Formulare und Event-Dialoge responsiv ausrichten; Statusinformationen zusätzlich zu Farben lesbar machen.
- Einladungsantworten, Benachrichtigungs-Badges, Chat-Senden/Lesestatus und schnelle Wechsel zwischen Chat und Events regressionsprüfen.

### ✓ Step 6: Blog, Galerie und Mitgliederbereiche auffrischen
Redaktionelle Inhalte, Medien und Mitgliederinformationen folgen passenden, aber konsistenten Darstellungsregeln.

- Blogkarten und Artikelansicht sowie vorhandene Admin-Editor-, Markdown-, Upload- und Vorschaufunktionen in `index.html`, `app.js` und `style.css` ordnen.
- Fotoalbum-Grid, Medienvorschau, Informationen, Upload-Feedback und vorhandene Filter-/Sortierabläufe verbessern, ohne Medien- oder Storage-Verhalten zu ändern.
- Nutzerverzeichnis, Profile, Aktivitäts- und Auszeichnungsdarstellung lesbarer gestalten; bei Ranglisten, Getränken, Flatrates, Einzelkäufen und Gutscheinen Status nie ausschließlich über Farbe vermitteln.
- Inhalte mit langen Titeln, leeren Listen, Bildern/Dateien und schmalen Viewports testen; bestehende Such- und Interaktionsaktionen erhalten.

### ✓ Step 7: Einstellungen und Admin-Panel konsistent gestalten
Einstellungs- und Verwaltungsabläufe werden übersichtlicher, ohne Kontoschutz, Designauswahl oder Admin-Berechtigungen anzutasten.

- Einstellungsgruppen in `index.html` klar nach Darstellung, Profil, Konto/Sicherheit und Benachrichtigungen strukturieren; Theme-Auswahl, Profil-/Avatar-, Datenschutz- und Push-/E-Mail-Funktionen erhalten.
- `admin.html` und `admin.js` für Kasse, Produkte, Lager, Finanzübersicht, Aufgaben, Einkaufsliste, Newsletter und weitere Verwaltungsbereiche konsistenter gruppieren und Status/gefährliche Aktionen klar unterscheiden.
- Bestehende Admin-Prüfungen in `configurePanels()`, rollenabhängige Sichtbarkeit und serverseitige Regeln unverändert lassen; responsive Tabellen, Suchfelder und Dialoge berücksichtigen.
- Theme-, Einstellungs-, Finanz- und Berechtigungsflüsse in repräsentativen Viewports prüfen sowie Regressionstests und `npm test`, `npm run build` ausführen; Worker-Tests und Android-Debug-Build ergänzen, soweit betroffen.

### ✓ Step 13: Folgeauftrag auditieren und Performance-Baseline erfassen
Die neuen UX-Fehler und Performance-Engpässe werden anhand des aktuellen Codes und vorhandener Build-/Testdaten eingeordnet, bevor weitere Änderungen erfolgen.

- Bestehende Navigation, Profilpräferenzen, Admin-/App-Theme-Verknüpfung, Kalender, Chat, Upload-Dateifelder und Tabwechsel gegen die Meldungen abgleichen.
- Bundle-/Chunkgrößen, Vite-Konfiguration, Initial-Ladepfad, Daten-/Listener-Muster, Bilder, CSS und Worker-/Neon-Aufrufe gezielt untersuchen.
- `DOCUMENTATION/performance-audit.md` mit Ursachen, P0–P3, Vorschlägen, Nutzen und Risiken erstellen; verfügbare Ausgangswerte und nicht verfügbare Lighthouse/Web-Vitals-/Produktionswerte sauber unterscheiden.
- Die drei größten belegbaren Engpässe priorisieren; keine Messwerte oder Backend-Diagnosen ohne Zugriff/Beleg behaupten.

### ✓ Step 14: Navigation, Theme-Konsistenz und Darstellungsfehler korrigieren
Die Einstellungen bilden alle Navigationsplatzierungen ab; Nutzer können Ziele, Reihenfolge und Leistenkapazität vollständig kontrollieren.

- Seitenleisten-Steuerung in die Darstellungseinstellungen einordnen; Leisten- und Seitenleisten-Auswahl unabhängig halten, inklusive beidseitiger Ausblendung und persistierter Reihenfolge.
- „Mehr“ nur bei Overflow anzeigen; Rollenfilter, Legacy-Profilwerte, aktive Ziele und keine Admin-Gates verändern.
- Die Admin-Oberfläche mit denselben gespeicherten Design-/Theme-Einstellungen wie die Haupt-App darstellen, soweit bestehende Architektur dies zulässt.
- Tab-Übergänge Reduced-Motion-fähig machen, Upload-Dateiauswahl themefähig gestalten und Einstellungs-Zurückpfeile mittig ausrichten.
- Wenn Nutzer auch Einstellungen aus beiden Navigationsflächen abwählen, bleibt ein separater Zugang zur Wiederherstellung ihrer Platzierungen verfügbar.
- Gezielte Tests für Normalisierung, Reihenfolge, leere Platzierung, Overflow und Theme-Präferenz ergänzen.

### ✓ Step 15: Kalender-, Chat- und Fest-Countdown-Ergänzungen
Zeit- und Kommunikationsinformationen werden an den bestehenden Datenflüssen ergänzt, ohne Realtime- oder Kalenderverträge zu ändern.

- Kalender erhält einen Button zum aktuellen Monat und eine themefähige Hervorhebung des heutigen Datums.
- Chat-Nachrichten zeigen neben der Uhrzeit ein passendes Datum einschließlich Tageswechsel.
- Startseiten-Countdown erscheint nur für ein angekündigtes Hüttenfest, zu dem der Nutzer eingeladen ist; unbekannte oder unbestätigte Daten führen zu keinem irreführenden Timer.
- Bestehende Einladung, Event-, Chat-, Kalender- und Tastaturabläufe gezielt regressionsprüfen.

### ✓ Step 16: Belegte Start- und JavaScript-Engpässe optimieren
Nur anhand des Audits nachgewiesene Engpässe werden priorisiert verbessert.

- Größte drei Engpässe nach gemessener/struktureller Wirkung priorisieren; zunächst sinnvolle Dynamic Imports, unnötig initiale Module und nicht benötigte Imports prüfen.
- Bereits geladene Tabs ohne doppelte Requests/Listener weiterverwenden; Chat-Realtime und Admin-Lazy-Access nur mit Erhalt der Berechtigungen verändern.
- Bundlegrößen und Tests nach jeder substanziellen Änderung mit derselben Build-Konfiguration vergleichen.

### ✓ Step 17: Daten-, Bild-, Rendering-, CSS- und Netzwerkbefunde behandeln
Firebase/Neon/Worker-/Storage- und UI-Pfade werden nur angepasst, wenn im Audit konkrete unnötige Arbeit belegt ist.

- Cache-/Listener-Lifecycle, wiederholte Reads, Request-Größen, Bildgrößen/Lazy Loading und DOM-/Render-Arbeit untersuchen; Auth- und Echtzeitverhalten nicht aggressiv cachen.
- Nur sichere, rückwärtskompatible Änderungen umsetzen; keine Migration, Schema-, API-, Storage- oder Sicherheitsregeländerung.
- Backend-Metriken, Produktions-Netzwerk und Lighthouse nur bei tatsächlich verfügbaren Zugriffsmöglichkeiten erheben; sonst Limitationen dokumentieren.

### ✓ Step 18: Performance-Vergleich, Regressionstests und Abschlussbericht
Alle Änderungen werden erneut gemessen und die vollständige Restarbeit transparent zusammengefasst.

- `npm test`, `npm run build`, Worker-Tests und Android-Debug-Build nach Betroffenheit ausführen.
- Vorher-/Nachher-Bundlewerte, lokale Performance-Evidenz, Testergebnisse und nicht ausführbare Live-/Browsermessungen gegenüberstellen.
- `DOCUMENTATION/performance-report.md` mit Engpässen, Änderungen, Dateien, Messwerten, offenen Problemen und Folgeempfehlungen erstellen.
- UX- und Theme-Regressionen, Navigation-Overflow, Reduced Motion, Kalender/Chat/Fest-Countdown sowie vorhandene Admin-Berechtigungen abschließend prüfen.