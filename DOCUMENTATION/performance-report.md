<div align="center">
  <img src="../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Performance-Bericht HüttenPortal

**Stand:** 22.12.2026  
**Branch:** `develop`  
**Ergebnis:** Die gemessene initiale Übertragung sank lokal um 68,8 % am Desktop und 70,5 % mobil. Firebase-/Neon-, Worker- und Storage-Architektur sowie Berechtigungen wurden nicht geändert.

## Messbedingungen und Vergleich

Lokale Vite-Production-Preview, Headless Chromium 156.0.8078.159, kalter HTTP-Cache, keine Anmeldung, keine Chat-/Galerie-/Admin-Listener und keine Nutzerinteraktion. Desktop: 1280×900, CPU 1×; Mobil: 390×844, DPR 3, CPU 4×, 150 ms RTT, 1,6 Mbit/s Download, 0,75 Mbit/s Upload. Je ein Lauf vor und nach den Änderungen; keine Lighthouse-Erhebung.

| Profil | Gesamttransfer vorher → nachher | JavaScript vorher → nachher | CSS vorher → nachher | FCP/LCP vorher → nachher | CLS vorher → nachher |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop | 891.939 → 278.633 B (-68,8 %) | 620.751 → 196.669 B (-68,3 %) | 46.175 → 37.618 B (-18,5 %) | 236 → 788 ms | 0,0427 → 0,0000 |
| Mobil | 891.939 → 262.927 B (-70,5 %) | 620.751 → 196.669 B (-68,3 %) | 46.175 → 37.618 B (-18,5 %) | 1.044 → 952 ms | 0,0000 → 0,0000 |

Die FCP/LCP-Einzelwerte schwanken und verbesserten sich nicht in jedem Profil; sie werden daher nicht als verlässlicher Zeitgewinn dargestellt. Die Nachherwerte liegen unter den Projektzielen FCP 1,8 s/LCP 2,5 s. INP war ohne Interaktion nicht messbar.

## Bundle und konkrete Änderungen

- App-Chunk: 512.795 B roh / 143.184 B Gzip → 310.295 B roh / 84.411 B Gzip (-39,5 % roh, -41,1 % Gzip); der Vite-Warnhinweis über 500 kB ist entfallen.
- Leaflet und Flatpickr mit Styles/Locale sind nun separate, beim Öffnen des Admin-Eventeditors dynamisch geladene Module. Die initiale Login-Seite fordert ihre Chunks nicht an; rollenabhängige Admin-Prüfungen bleiben unverändert.
- Das zuvor global geladene reCAPTCHA-Script (`recaptcha__en.js`, 367.858 B gemessener Transfer) wird erst bei Registrierung bzw. öffentlicher Eventanfrage einmalig geladen. Token-Verifikation im Worker blieb unverändert.
- `registration-voucher.jpeg` (224.713 B) wird erst beim Öffnen seines Dialogs geladen.
- Navigation speichert Kapazität, Reihenfolge und unabhängige Platzierungen; ein Ziel darf explizit in beiden Flächen ausgeblendet sein. Versionsmarkierte Präferenzen erhalten absichtlich leere Werte, ältere Profile bekommen Legacy-Defaults. Ein Wiederherstellungszugang verhindert, dass Nutzer sich aus den Einstellungen aussperren.
- Die App und Admin-Oberfläche verwenden denselben Design-Resolver für alle 29 Basis- und 200 Zusatzdesigns samt Layout-/Palette-Variablen. Keine Designnamen oder Themes entfernt.
- Zusätzlich: Reduced-Motion-fähige Tabübergänge, themengerechte Dateiauswahl, zentrierte Einstellungs-Zurückpfeile, Kalender-Heute-Sprung/Tagesmarkierung, eingeladener Hüttenfest-Countdown und Datumsstempel für Chatnachrichten/Umfragen.
- Kein Firebase-/Neon-Query-/Cache-, Datenmodell-, Worker-API-, Storage- oder Sicherheitsregelumbau. Für diese Bereiche lagen keine Produktionsmetriken vor.

## Geänderte und neu erstellte Dateien

- Geändert: `index.html`, `app.js`, `admin.js`, `style.css`, `src/core/navigation-preferences.js`, `test/navigation-preferences.test.mjs`, `DOCUMENTATION/ux-audit.md`.
- Neu: `src/core/design-system.js`, `src/core/festival-countdown.js`, `src/core/recaptcha-loader.js`.
- Neu: `test/design-system.test.mjs`, `test/festival-countdown.test.mjs`, `test/recaptcha-loader.test.mjs`.
- Neu: `DOCUMENTATION/performance-audit.md`, `DOCUMENTATION/performance-report.md`.
- Aktualisiert: `.junie/plans/huettenportal-ux-redesign.md` um die Folgeanforderungen und Status der Arbeitsschritte.

## Verifikation

- `npm test`: 70/70 bestanden.
- `npm --prefix image-worker test`: 113/113 bestanden; enthaltene Kalender-403-/Berechtigungs-/Ungültigzeit-Logs waren erwartete Negativfälle.
- `npm run build`: erfolgreich, 89 Module transformiert; keine 500-kB-Chunkwarnung.
- `npm run android:debug`: erfolgreich; APK `android/app/build/outputs/apk/debug/app-debug.apk`, Paket-ID `de.huette.dangstetten.portal.debug`.
- `apkanalyzer manifest application-id`: `de.huette.dangstetten.portal.debug`.
- `git diff --check`: sauber; `index.html`: 453 IDs, keine Duplikate.
- Der damalige Bericht prüfte 229 auswählbare Designs; die aktuelle Mitglieder-Auswahl umfasst 38 kuratierte Designs. Preset- und Resolvertests prüfen jetzt die aktuelle Auswahl.

## Offene Punkte und Risiken

- Kein angemeldeter Browser-/Android-Smoke-Test für CAPTCHA-Registrierung, Admin-Karte/Datumsauswahl, Echtzeit-Chat, Kalender und responsive Ansichten; die UI-/Flowkorrekturen sind automatisiert bzw. codebasiert geprüft, nicht auf realen Geräten visuell abgenommen.
- Kein Lighthouse-Score, kein INP, keine realen Produktions-CDN-/Cache-Header und kein Zugriff auf Firebase Usage, Neon `pg_stat_statements` oder Cloudflare Analytics. Die Transferwerte sind einzelne lokale Laborläufe.
- Blog-Listener ohne Limit, Media-Link-Signing, Galerie-Originalgrößen und Produktions-Worker-/Datenbanklast bleiben Beobachtungspunkte; Änderungen wurden mangels Volumenmessung und wegen Realtime-/Download-Risiken bewusst zurückgestellt.
- `app.js` bleibt ein großer gemeinsamer Funktionsgraph; die meisten `src/tabs/`-Einträge splitten Fachlogik weiterhin nicht. Help-Dokumente und Support-Tickets liegen inzwischen in separaten, lazy geladenen Modulen; Shell-Navigation und Kontextübergabe bleiben legacy-gebunden. Weitere Migrationen brauchen je Feature eine eigene, flowweise Regressionsteststrecke.
- Buildhinweise: Google Services wurden für das Debug-Paket wie konfiguriert übersprungen; native Firebase-Funktionen brauchen die Registrierung von `de.huette.dangstetten.portal.debug`. Gradle meldet außerdem künftig inkompatible veraltete APIs ab Gradle 10.

## Empfehlungen

- Einen angemeldeten Browser-/Android-Test mit repräsentativen Themes, Admin-/Nicht-Admin-Konten und schmalen Viewports durchführen.
- Nach Zugriff auf Produktionsdaten Blog-/Worker-Requestzahlen erfassen und erst dann Pagination, Polling oder Link-Signing ändern.
- Für den nächsten strukturellen Performance-Schritt die Fachlogik von `app.js` schrittweise in Services/Tabs migrieren und jede Verschiebung gegen Login/Logout, Auth-Recovery, Chat-Realtime und Inline-Handler absichern.