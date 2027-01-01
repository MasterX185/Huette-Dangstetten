<div align="center">
  <img src="../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Performance-Audit HüttenPortal

**Stand:** 22.12.2026  
**Branch:** `develop`  
**Umfang:** `src/main.js`, `src/core/`, `app.js`, `admin.js`, `neon-firestore.mjs`, `private-images.js`, Cloudflare Image Worker, Vite-Ausgabe und Hosting-Konfiguration.  
**Methode:** statische Codeprüfung, Größenmessung der vorhandenen `dist/assets`-Dateien, lokale Headless-Chromium-Messung der Produktionsausgabe über `vite preview`. Kein angemeldeter Nutzer, keine produktiven Firebase-/Neon-Abfragen und kein Lighthouse-Lauf.

## Zusammenfassung

Die drei größten belegbaren Startlasten waren ein explizit im HTML-Head geladenes reCAPTCHA-Script, der große App-Chunk und das Gutscheinbild in einem geschlossenen Dialog. Runtime- und Bundle-Baselines sind dokumentiert; die produktiven Hosting-CDN-, Auth- und Datenabrufpfade sind nicht messbar.

Es gibt keinen durch Messdaten belegten Datenbank- oder Worker-Ausfall und keine Grundlage für eine Datenbank-/Storage-Migration. Vorhandene Galerie-/Chat-Paginierung, Bild-Lazy-Loading, Offline-Cache und Worker-Cache-Header sollen erhalten bleiben.

## Baseline und Bedingungen

### Browsermessung

- Browser: Chromium 156.0.8078.159, Headless; Produktionserzeugnis über den lokalen Vite-Preview-Server auf `127.0.0.1:4173`.
- Cache: Chromium-HTTP-Cache deaktiviert; keine Anmeldung, keine Chat-/Admin-/Galerie-Datenlistener und keine Interaktion. Daher ist INP nicht messbar.
- Desktop: 1280×900, CPU-Drosselung 1×, keine künstliche Netzwerklatenz.
- Mobil: 390×844, DPR 3, CPU-Drosselung 4×, 150 ms RTT, 1,6 Mbit/s Download und 0,75 Mbit/s Upload.
- FCP/LCP wurden mit `PerformanceObserver` erfasst; Transferwerte stammen aus `PerformanceResourceTiming`. Ein Lauf je Profil, lokale Preview-Bedingungen, keine Lighthouse-Scores.

| Profil | FCP | LCP | CLS | INP | Transfer gesamt | JavaScript-Transfer | CSS-Transfer | Aufgabe |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | --- |
| Desktop 1280×900 | 236 ms | 236 ms | 0,0427 | Nicht messbar (keine Interaktion) | 891.939 B | 620.751 B | 46.175 B | Lokale Login-/Startansicht |
| Mobil 390×844, 4× CPU, 150 ms / 1,6 Mbit/s | 1.044 ms | 1.044 ms | 0,0000 | Nicht messbar (keine Interaktion) | 891.939 B | 620.751 B | 46.175 B | Lokale Login-/Startansicht |

Die gemessenen lokalen FCP-/LCP-Werte liegen unter den Projektzielen von 1,8 s bzw. 2,5 s. Das belegt nur den aktuellen Preview-Lauf; tatsächliche Produktionslatenz, langsame Mobilgeräte, angemeldete Ansichten, INP und reale Nutzerverteilungen bleiben offen.

### Bundle- und Quelldateigrößen

Gzip-Werte wurden lokal aus den gebauten Dateien mit Node `gzipSync` ermittelt; Byte-Angaben sind nicht aus Vite-Warnungen gerundet.

| Datei/Asset | Rohgröße | Gzip | Beobachtung |
| --- | ---: | ---: | --- |
| `app.js` Quelle (Baseline) | 550.526 B | — | 11.671 Zeilen Fachlogik und UI-Verhalten im Stand vor den Folgeänderungen |
| Vite-App-Chunk `app-9lpA1BXm.js` | 512.795 B | 143.184 B | Über dem Vite-Warnwert 500 kB; Tab-Adapter enthalten nur ca. 146–284 B und splitten die Fachlogik nicht. |
| Vite-Firebase-Chunk `firebase-BOuFXwZj.js` | 314.540 B | 93.039 B | Für die initiale Auth-Wiederherstellung nötig; enthält zusätzlich statisch importierte Dienste/Module. |
| Vite-Admin-Chunk `admin-CymWaFQB.js` | 115.684 B | 29.812 B | Nur der separate Admin-Einstieg benötigt ihn. |
| Vite-Shared-CSS `firebase-B9iV8ydI.css` | 203.270 B | 36.777 B | Gemeinsame Stylesheet-Ausgabe; alle Designs bleiben enthalten. |
| Vite-App-CSS `app-XkiDJMNh.css` | 28.159 B | 8.798 B | Zusätzliches CSS der App-Abhängigkeiten. |
| `registration-voucher.jpeg` | 224.713 B | 224.444 B | JPEG lässt sich kaum mit Gzip verkleinern; wird von einem anfangs geschlossenen Dialog referenziert. |
| Externes `https://www.google.com/recaptcha/api.js` inkl. `recaptcha__en.js` | 367.858 B gemessener Transfer | — | Wurde vor der Änderung direkt im `index.html`-Head geladen, obwohl es nur bei Registrierung und öffentlichen Eventanfragen benötigt wird. |
| `profile-avatar-CRIgQOjh.js` | 29.431 B | 9.683 B | Separater Anteil, weitere Lade-/Nutzungsgrenze im Laufzeitprofil nicht untersucht. |

Die lokale Resource-Timing-Summe ist nicht mit der Summe unkomprimierter Dateigrößen gleichzusetzen; sie umfasst tatsächlich beobachtete Antworttransfers und kleine Zusatzressourcen. Der Admin-Chunk wird auf der Haupt-App-Seite nicht angefordert.

## Befunde und Prioritäten

| Priorität | Befund und technische Ursache | Auswirkung | Lösungsvorschlag / erwarteter Nutzen | Risiko / Messstatus |
| --- | --- | --- | --- | --- |
| **P1** | `src/main.js` lädt nach Auth-Wiederherstellung weiterhin `app.js`, auch wenn niemand angemeldet ist. `app.js` enthält weiterhin den Großteil der Tabs, Firebase Auth/Realtime/Messaging, Neon-Adapter, Presets und Avatar-Logik; die meisten `src/tabs/`-Module sind dünne Adapter. Help-Dokumente und Support-Tickets besitzen inzwischen eigene lazy Module, die Shell-Brücke bleibt aber in `app.js`. | Historische Baseline: App-Chunk 512.795 B roh und 620.751 B initiales JavaScript inklusive Auth-/Drittanbieterressourcen. Nach den gezielten Splits war der App-Chunk 310.295 B (84.411 B gzip); vor der aktuellen Help-Migration 338.304 B/92.584 B gzip und danach 336.066 B/91.962 B gzip. Das Help-Dokument-Modul ist separat 4.251 B/1.797 B gzip; eine lokale Browser-Transfermessung nach diesem Schritt liegt noch nicht vor. | Ein vollständiges Auth-/Tab-Code-Splitting bleibt als Folgearbeit; bevorzugt schrittweise Services und Tabs aus `app.js` lösen. Der aktuelle konkrete Chunkgewinn ist gemessen; kein weiteres großflächiges Refactoring ohne gezielte Regressionstests. | Höheres Refactoring-Risiko: Auth-Flows, Inline-Handler, Listener-Initialisierung und globale Funktionen können beim Verschieben brechen. |
| **P1** | Vor der Änderung setzte `index.html` das `src` von `registration-voucher.jpeg` in einem zunächst geschlossenen Dialog; das Bild beträgt 224.713 B. | Ein für die erste Ansicht nicht sichtbares Bild wurde beim Start geladen. | Umgesetzt: Bild-URL ist zunächst nur `data-src`; beim tatsächlichen Öffnen des Dialogs wird `src` gesetzt und dekodiert. Das Bild erscheint im Login-Requestset nicht mehr. | Beim ersten Öffnen kann der Download starten; wiederholtes Öffnen nutzt das normal gecachte Bild. Kein Storage-/URL-Vertrag geändert. |
| **P1** | `index.html` lud zuvor `https://www.google.com/recaptcha/api.js?render=…` für alle Besucher im Head. Im Baseline-Login-Lauf übertrug `recaptcha__en.js` 367.858 B, obwohl der Client es erst bei Registrierung und öffentlichen Eventanfragen braucht. | Unnötiger Drittanbietertransfer und zusätzliche externe Abhängigkeit vor Anmeldung; der Login benötigt keine CAPTCHA-Prüfung. | Umgesetzt: Script wird über `verifyRegistrationRecaptcha()` einmalig bei Bedarf geladen. In der Nachhermessung fehlen `api.js` und `recaptcha__en.js` im initialen Requestset; CAPTCHA-/Worker-Tokenprüfung bleibt für Registrierung/Anfrage erhalten. | Beim ersten Registrierungs-/Anfrageversuch entsteht eine zusätzliche Ladewartezeit. Loader-Tests prüfen Einmaligkeit, Fehler und Retry; kein realer Registrierungsvorgang im Browser ausgeführt. |
| **P2** | `app.js` importierte Leaflet samt CSS und Flatpickr samt Locale statisch; tatsächliche Initialisierung erfolgt im Admin-Einladungseditor. | Nicht-Admins und Nutzer außerhalb des Event-Editors luden Abhängigkeiten, die sie in dieser Sitzung nicht brauchen. | Umgesetzt: Bibliotheken und CSS werden erst beim Öffnen des Admin-Editors dynamisch geladen; Vite erzeugt getrennte Chunks (Leaflet: 148.287 B roh, Flatpickr-nahe JS-Ausgabe: 50.432 B roh), die nicht im initialen Requestset auftauchen. | Build und 70 Tests bestehen; tatsächlicher Karten-/Picker-Flow auf einem angemeldeten Admin wurde nicht manuell durchgespielt. |
| **P2** | `loadBlogs()` hängt einen dauerhaften Listener an `query(collection(db, "blogs"), orderBy(...))` ohne `limit`. Der Neon-Adapter pollt `onSnapshot` in `POLL_INTERVAL_MS = 5000` pro Abonnement; identische Abos werden dort nicht als ein gemeinsamer Poller ausgeführt. | Große Blogarchive können bei Initialabfrage und jedem Poll mehr Daten übertragen und JSON-Fingerprints/Render-Arbeit verursachen. Die tatsächliche Bloganzahl, Listenerzahl und Worker-Anfragefrequenz sind ohne angemeldete Produktionsmessung unbekannt. | Anfrage-/Dokumentzahlen zunächst in einer realen Testsession erfassen; anschließend ggf. neueste Beiträge begrenzen und ältere per Cursor laden, ohne die Vollständigkeit des Blogs zu verlieren. Doppelte Poller nur nach belegtem Auftreten zusammenfassen. | Änderungen an Live-Aktualisierung, Reihenfolge oder „alle Beiträge“-Zugriff können Inhalte verbergen oder veraltete Ansichten erzeugen. Keine aggressive Cache-/Listeneränderung ohne Realtime-Regressionstests. |
| **P2** | `initializePrivateImageLoader().observeNode()` ruft `loadMedia()` für jedes `[data-private-media-link]` direkt auf. Private Bilder nutzen hingegen `IntersectionObserver`; das Worker-Signing eines Link-Ziels wird aktuell beim Einfügen in den DOM gestartet, nicht erst bei sichtbarem/gewünschtem Download. | Galerie-/Chat-Listen mit vielen Dateien können unnötige `/media-url`-Worker-Aufrufe auslösen. Häufigkeit wurde im ausgeloggten Baseline-Lauf nicht gemessen. | Signierte Download-URLs erst viewportnah oder bei tatsächlicher Nutzeraktion anfordern; Requests zählen und Download mit einem Klick erhalten. Erwartung: weniger Worker-Aufrufe bei nicht geöffneten Listen. | Link muss mit einem Klick funktionieren, Token-/Kontextprüfung und Ablaufbehandlung erhalten bleiben; bestehende Worker-Tests/Download-Flows prüfen. |
| **P3** | `style.css` wird seitenübergreifend geladen und enthält 8.518 Zeilen/282.222 B Quelle; die Shared-CSS-Ausgabe ist 36.777 B Gzip. `vercel.json` definiert nur Build-/Outputpfad, `firebase.json` enthält nur RTDB-Regeln, keine projektspezifischen statischen Cache-Header. | Komprimierte Styles sind vorhanden, aber anwendungsbezogene CSS-Übertragung und reale CDN-Cache-Treffer sind nicht getrennt gemessen. | Keine ungenutzten Theme-Regeln pauschal entfernen. Produktions-Header/Cacheverhalten pro Hostingziel messen; nur wenn die reale Antwort es rechtfertigt, versionierte Assets langfristig und HTML kurzlebiger cachen. | Falsche Cache-Laufzeit kann Theme-/App-Updates verzögern. Vercel- und Worker-Standardverhalten kann von den geprüften Dateien abweichen; Live-Header fehlen. |

### Nachhermessung und umgesetzte Startoptimierungen

| Profil | Gesamttransfer vorher → nachher | JavaScript vorher → nachher | CSS vorher → nachher | FCP/LCP vorher → nachher |
| --- | ---: | ---: | ---: | ---: |
| Desktop 1280×900 | 891.939 → 278.633 B (-68,8 %) | 620.751 → 196.669 B (-68,3 %) | 46.175 → 37.618 B (-18,5 %) | 236 → 788 ms |
| Mobil 390×844, 4× CPU | 891.939 → 262.927 B (-70,5 %) | 620.751 → 196.669 B (-68,3 %) | 46.175 → 37.618 B (-18,5 %) | 1.044 → 952 ms |

- Je ein kalter lokaler Preview-Lauf pro Profil, Cache deaktiviert und gleiche nominelle CPU-/Netzwerkprofile wie bei der Baseline. Nachher wurden 9 Ressourcen am Desktop bzw. 8 mobil erfasst; `api.js`, `recaptcha__en.js`, `registration-voucher.jpeg`, Leaflet und Flatpickr fehlten im initialen Requestset.
- FCP/LCP sind in diesen einzelnen Läufen nicht konsistent verbessert (Desktop-Lauf langsamer, Mobil-Lauf 92 ms schneller); sie werden wegen Laufzeitstreuung nicht als garantierter Performancegewinn dargestellt. Beide Nachherwerte liegen unter den Zielwerten 1,8 s/2,5 s. INP bleibt mangels Interaktion ungemessen.
- App-Chunk: 512.795 → 310.295 B roh (-39,5 %), 143.184 → 84.411 B Gzip (-41,1 %); Vite-Warnung über 500 kB ist im Nachher-Build verschwunden. Leaflet (148.287 B) und Flatpickr-nahe JS-Ausgabe (50.432 B) bleiben als eigene Chunks verfügbar und werden erst im Admin-Eventeditor angefordert.
- Nachher `style.css`-Ausgabe: 206.480 B roh / 37.580 B Gzip (Baseline 203.270 B / 36.777 B); die geringe Zunahme stammt aus den ergänzten Navigations-/UX-Regeln, nicht aus einem Entfernen von Theme-Stilen.
- Das Gutscheinbild wird beim Anzeigen des Dialogs geladen; `verifyRegistrationRecaptcha()` lädt das vorhandene Script nur auf dem Registrierungs-/Anfragepfad. Die Tokenverifikation im Worker blieb unverändert. Loader- und UI-Resolver-Tests sowie `npm test` (70/70) und `npm run build` bestanden.

**P0:** Im Code-/Laufzeitaudit wurde kein belegter kritischer Performance-Ausfall gefunden. P0/P1-Einstufungen betreffen daher keine Datenverluste, sondern die Nutzerwirkung und den erreichbaren Start-Transfer.

## Bereits vorhandene Optimierungen und Schutzmaßnahmen

- Galerie lädt 30 aktuelle Datensätze und ältere Seiten über `startAfter()` nach; Chat-Historie lädt 50 Nachrichten pro älterer Seite.
- Private Bilder und Videoelemente verwenden `IntersectionObserver` mit 250-px-Vorlauf; Videos nutzen `preload="none"`. Objekt-URLs werden beim Entfernen von Bildern freigegeben.
- Image Worker setzt für private Medien/Bildantworten `Cache-Control: private, max-age=300`; personenbezogene Kalender- und sensible Verwaltungsantworten erhalten `no-store`.
- Der Neon-Adapter hat einen Offline-Read-Cache, Invalidierung und lokale Schreibereignisse. App-Bereiche wie Blog/Galerie verwenden zusätzlich Start-Flags; Admin-Abonnements werden über vorhandene Schlüssel begrenzt.
- Diese Schutzmechanismen werden nicht durch globale Cache-Lifetimes oder ein Entfernen von Echtzeitlistenern ersetzt. Auth, Berechtigungsprüfungen, Firebase-/Neon-Schema, Worker-API und Storage-Verträge bleiben außerhalb dieses Audits unverändert.
- Die Preset-Bibliothek wird nicht als Sammlung einzelner Netzwerkdateien geladen; sie nutzt vorhandene Presets und Theme-Variablen. Die Mitglieder-Auswahl wurde inzwischen auf 38 kuratierte Designs begrenzt; dieser Audit hat keine zusätzlichen Kosten durch das Aufteilen der weiterhin vorhandenen Presets belegt.

## Nicht verfügbare Messungen / Folgearbeit

### Ergebnis der Daten-, Bild-, Rendering- und Netzwerk-Nachprüfung

- Keine Datenbank-, Cache- oder Listeneränderung vorgenommen: Es fehlen produktive Query-/Listenerzähler und Blog-Dokumentzahlen; die bestehenden Live-Listener und Profil-/Admin-Rechte bleiben unangetastet.
- Private Bild-/Videoladevorgänge nutzen bereits viewportnahes Laden und `no-store` für sensible Antworten. Link-Signierung im Moment des DOM-Einfügens bleibt unverändert, weil Anfragevolumen nicht gemessen wurde und ein strikt klickbasiertes Signing den Download-Flow auf Mobilgeräten verschlechtern könnte.
- Der damalige Audit hat keine CSS-Bereinigung oder Theme-Teilung vorgenommen. Aktuell sind 38 Designs auswählbar; nicht angebotene Alt-Styles sind noch Teil der gemeinsamen CSS-Datei und können separat nach Größenmessung entfernt werden.
- Keine Bildkonvertierung oder Thumbnail-API eingeführt: Größen/Originalformate der tatsächlichen Galerie-Medien und eine mit vorhandenen Worker-Verträgen kompatible Thumbnail-Route wurden nicht gemessen.
- Lokale Startoptimierungen sind umgesetzt; für eingeloggte Sessions, Produktions-CDN, Chat-/Galerie-Netzverkehr, Worker und Neon sind reale Daten weiterhin erforderlich.

- Kein Zugriff auf produktive Firebase Usage, Neon `pg_stat_statements`/Neon-Inspektion, Cloudflare Analytics oder reale Geräte-/Nutzungsdaten; es werden daher keine Query-Zahlen, Kosten, DB-Latenzen oder API-Reduktionen behauptet.
- Keine Lighthouse-CLI installiert und kein Lighthouse-Score erhoben. Chromium-Labormessung ist ein einzelner lokaler Preview-Lauf ohne Anmeldung; INP ist nicht messbar, angemeldete Screens und Backend-Roundtrips fehlen.
- Kein Produktions-CDN-/Cache-Header- oder Network-Panel-Vergleich; keine repräsentative Bildersammlung auf Originalgrößen, Formaten oder Thumbnail-Endpunkten vermessen.
- Die Optimierung sollte mit dem versteckten Gutscheinbild und den Event-Editor-Imports beginnen, danach App-Start-Lazy-Loading und Blog-/Media-Requestvolumen kontrolliert behandeln. Nach jedem Schritt dieselben lokalen Chromium-Bedingungen und den Build wiederholen.