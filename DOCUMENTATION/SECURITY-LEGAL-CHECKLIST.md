<div align="center">
  <img src="../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Sicherheits- und Datenschutz-Readiness (Deutschland)

Die Website stellt jetzt unter `impressum.html` und `datenschutz.html` öffentlich erreichbare **Arbeitsfassungen** bereit. Sie sind klar als unvollständig markiert und keine freigegebenen Rechtstexte; Betreiberidentität, ladungsfähige Anschrift, Verantwortlichkeit, tatsächliche Provider-Verträge/Speicherorte/Aufbewahrungsfristen und fachliche Prüfung fehlen weiterhin.

## Zweck und tatsächliche Privatheit

Das Portal ist nach Betreiberangabe für einen begrenzten, nicht-kommerziellen Freundes- und Mitgliederkreis bestimmt. Es soll weder eine öffentliche Plattform noch ein öffentliches Registrierungs- oder Geschäftsangebot werden. Diese Zweckbestimmung ist kein Sicherheitsnachweis und hebt Datenschutz- oder sonstige Pflichten nicht automatisch auf.

**Die private Mitgliedschaftsschranke ist lokal teilweise umgesetzt, aber noch nicht vollständig.** Die Anmeldeseite bietet jetzt die Erstellung eines Firebase-Auth-Kontos per E-Mail/Passwort; OAuth kann ebenfalls eine Identität erzeugen. Das Konto allein gewährt keinen Portalzugang: die E-Mail-Registrierung legt kein `users/{uid}`-Profil an und meldet die Sitzung nach dem Verifizierungsversuch ab. `image-worker/src/index.js` prüft authentifizierte Worker-Routen auf ein vorhandenes Profil mit Rolle `user`, `member` oder `admin`; nur Admins dürfen neue Basisprofile provisionieren. Authentifizierte RTDB-Zugriffe und ausdrücklich öffentliche Gastfunktionen sind gesonderte Ausnahmen, daher ist die gesamte Website noch nicht lückenlos auf freigeschaltete Mitglieder beschränkt. Email/Password muss außerdem in Firebase Authentication aktiviert sein.

Zusätzlich sind Event-Anfragen und der Zugriff auf deren Status/Nachrichten über einen geheimen Zugriffsschlüssel als gezielte, kontolose Gastfunktion in `index.html` und `image-worker/src/index.js` vorhanden. Dieser engere Gastpfad ist von einer Portalmitgliedschaft zu unterscheiden und muss vom Betreiber ausdrücklich als gewünschte Ausnahme bestätigt oder später entfernt werden. Signierte Medienlinks und Kalender-Feed-Tokens sind ebenfalls gesonderte Zugriffspfade; ihre Laufzeit, Weitergabe- und Widerrufsregeln sind separat zu prüfen.

Die Portalzulassung bleibt Admin-Freigabe vorhandener Portalprofile, kein Einladungscode und keine automatische Mitgliedschaft. Firebase-Konten dürfen sich per E-Mail/Passwort registrieren; sie müssen dem Admin ihre E-Mail-Adresse nennen, damit dieser den Auth-Eintrag findet und das Portalprofil vertrauenswürdig anlegt. Eine öffentliche Registrierung allein ist keine Zugriffskontrolle. Der Worker-Gate ist lokal getestet, aber erst nach geprüftem Deployment wirksam; RTDB-Regeln, kontolose Event-Anfragen und signierte Medien-/Kalenderlinks benötigen separate Freigabe und Ablauf-/Widerrufsprüfung.

## Ergebnis und Grenzen

**Keine rechtliche Freigabe und keine Produktionsfreigabe.** Diese technische Bestandsaufnahme ist keine Rechtsberatung. Eine rechtssichere Anbieterinformation und Datenschutzerklärung kann ohne Identität und Anschrift des verantwortlichen Betreibers, tatsächliche Hosting-/Vertragsdaten, Speicherfristen und freigegebene Rechtsgrundlagen nicht seriös erstellt werden. In `index.html` ist derzeit keine sichtbare Anbieterinformation/Impressums- oder Datenschutzerklärung verlinkt; die Pflicht und erforderliche Ausgestaltung müssen auch für den beabsichtigten privaten Betrieb vor Freigabe fachkundig geprüft werden.

## Umgesetzte technische Härtung

- `image-worker/src/index.js` akzeptiert Browser-Origin-Anfragen nur bei exakter Übereinstimmung mit `ALLOWED_ORIGIN`; `*`, beliebige `*.github.io`-Hosts, `Origin: null` und automatisch erlaubte private Netzwerke sind keine vertrauenswürdigen Origins mehr.
- CORS-Preflights sind auf `GET`, `POST`, `DELETE` und die expliziten Worker-Header begrenzt. Ablehnungen enthalten keinen `Access-Control-Allow-Origin`-Header. Der Worker setzt keine Cookie-Credentials voraus; Authentifizierung erfolgt mit Firebase-Bearer-Token.
- `image-worker/wrangler.toml` enthält keine Wildcard mehr. Für eine Produktionsumgebung sind die tatsächlichen Web-/Admin-Origin(s) explizit einzutragen; lokale Entwicklungs-Origins sollten in einer getrennten Entwicklungsumgebung bleiben.
- Die Root-Abhängigkeiten pinnen per npm-`overrides` `undici` auf `6.29.1` und `@grpc/grpc-js` auf `1.14.7`, um bekannte transitive Advisories zu vermeiden, ohne Firebase auf eine neue Major-Version zu zwingen. `npm audit --omit=dev` und `npm --prefix image-worker audit --omit=dev` meldeten nach der Änderung jeweils null bekannte Vulnerabilities.
- Admin-Medien-, Chat- und Inhaltsmeldungs-Endpunkte prüfen Firebase-Identität und Adminrolle serverseitig. Geprüfte Inhaltsmeldungen können nur durch Admins gelöscht werden; offene Meldungen werden abgewiesen, und ein Lösch-Audit bleibt erhalten. Das Löschen einer Meldung löscht nicht den gemeldeten Beitrag oder Chat.
- Authentifizierte Worker-Routen prüfen nun zusätzlich ein bestehendes Portalprofil `users/{uid}` mit Rolle `user`, `member` (Bestandsrolle) oder `admin`. Die Richtlinie gestattet die Anlage neuer Basisprofile nur Admins; E-Mail-Registrierung erstellt lediglich eine Firebase-Identität, kein Portalprofil. Ein nicht freigeschaltetes Konto wird bei einem regulären Login abgemeldet und sein app-eigener Offlinecache gelöscht. Diese Änderung ist nicht deployed; direkte Firebase-RTDB-Pfade und unauthentifizierte Event-Anfragen werden von diesem Worker-Gate nicht abgedeckt.
- Die Worker-Routen verwenden zentrale feste Zeitfenster mit persistenten Neon-Zählern (Migration `0013_worker_rate_limits.sql`). Authentifizierte Requests werden nach verifiziertem Firebase-UID, öffentliche Event-/reCAPTCHA-/Kalender-/signierte Medienpfade und fehlgeschlagene Bearer-Authentifizierungen nach Cloudflare-`CF-Connecting-IP` gezählt; `X-Forwarded-For` wird nicht vertraut. Bucket-Identitäten werden als HMAC-SHA-256 mit einem eigenen `RATE_LIMIT_HASH_SECRET` gespeichert, nicht als Klartext-UID/IP. Limits antworten mit `429`/`Retry-After`.
- Rate-Limit-Defaults liegen in `image-worker/src/rate-limiter.js` und sind je Kategorie über `RATE_LIMIT_*`-Worker-Variablen überschreibbar. `DATABASE_URL` und ein mindestens 32 Zeichen langer `RATE_LIMIT_HASH_SECRET` müssen als Worker-Secrets gesetzt werden; der Hash-Schlüssel darf nicht in `wrangler.toml`, Quelltext oder Logs gelangen. Bei fehlender Neon-Konfiguration, fehlendem Hash-Secret, fehlender Tabelle oder Zählerfehler schlägt die Anfragebegrenzung geschlossen mit `503` fehl. Die Bereinigung löscht pro bestehendem 15-Minuten-Cron höchstens 10.000 abgelaufene Zähler. Dadurch entsteht ein zusätzlicher Neon-Schreibzugriff pro erlaubter Worker-Anfrage; Latenz, Kosten und Kapazität sind live noch nicht gemessen.
- RTDB-Presence-Schreibrechte bleiben auf die eigene UID begrenzt; `lastChanged` muss zwischen `now - 120000` und `now` liegen. Der Client verwendet nun eine zufällige Connection-ID pro Realtime-Verbindung, erneuert sie bei Reconnects und meldet verweigerte Reads/Writes als nicht verfügbaren Status. Die aktualisierten Rules müssen weiterhin separat geprüft und bereitgestellt werden; globale Lesezugriffe bleiben ein offener Befund.
- Der im Projektverzeichnis vorhandene Firebase-Service-Account-Dateiname ist in `.gitignore` ausgeschlossen und nicht versioniert. Dateiinhalte oder Schlüssel nicht teilen; falls er jemals committet oder offengelegt wurde, muss der Schlüssel im Firebase-Projekt widerrufen/rotiert werden.

Die CORS-Regressionstests nutzen isolierte Requests und beweisen keine aktive Worker-Konfiguration. Der Worker wurde nicht deployed. Profil-Social-Links sind auf die eigene `users/{uid}.socialLinks`-Property begrenzt; Hüttensocials unter `appConfig/hutSocialLinks` können nur Admins schreiben. Der Worker validiert HTTPS, Plattformdomains, Länge und fehlende URL-Zugangsdaten; diese neue Policy ist lokal getestet, aber erst nach Worker-Rollout aktiv.

## Offene technische Sicherheitsbefunde

1. `database.rules.json` lässt jeden angemeldeten Firebase-Nutzer alle Einträge unter `/status` sowie `/typing/{roomId}` lesen. Das umgeht den Portal-Mitgliedschaftsgate für diese direkten RTDB-Daten und gibt Online-/Zuletzt-online- und Tippstatus außerhalb berechtigter Unterhaltungen preis. Der Chat liest absichtlich den gesamten `/status`-Baum; Raum-Mitgliedschaft ist in RTDB nicht als vertrauenswürdige ACL verfügbar. Vor einer Regelverschärfung müssen ein serverseitig kontrollierter Membership-Anspruch/-Spiegel und ein rolloutfähiger Provisionierungsweg implementiert werden; ansonsten würden legitime Bestandsmitglieder Presence verlieren.
2. Der Gastpfad für Event-Anfragen und Status/Nachrichten mit Zugriffsschlüssel ist weiterhin absichtlich kontolos und vom Worker-Mitgliedschaftsgate ausgenommen. Betreiber muss bestätigen, ob dieser öffentliche Ausnahmezugang zum privaten Portalzweck gehört; Schlüsselentropie, Gültigkeit, Widerruf, Aufbewahrung und Zugriffsaudit sind gesondert zu prüfen.
3. Signierte Medienvorschauen und Kalender-Feed-Tokens sind Bearer-Zugriffspfade: Wer einen gültigen Link/Token erhält, kann bis zu Ablauf oder Widerruf darauf zugreifen. Laufzeit, Leckpfade und Widerruf im tatsächlichen Worker/B2-Betrieb sind nicht live verifiziert.
4. Der persistente Rate-Limit-Code ist lokal mit isoliertem Zähler und SQL-Vertrags-/Concurrency-Tests abgedeckt, aber Migration `0013` wurde nicht auf Neon ausgeführt. Verteilungskonsistenz, zusätzliche Neon-Latenz, Kosten, Retry-Betrieb und Rate-Grenzen müssen auf einer isolierten Datenbank/Worker-Umgebung geprüft werden. Direkte Firebase-Authentication-Aufrufe unterliegen weiterhin Firebase-seitigen Quoten und werden nicht durch diesen Portal-Worker begrenzt.
5. Es wurde kein vollständiger Penetrationstest, Browser-XSS-Test, Firebase-Rules-Emulator oder Live-Cloud-Konfigurationstest ausgeführt. `firebase.json` konfiguriert keinen Emulator und die Projektabhängigkeiten enthalten kein `firebase-tools`/`@firebase/rules-unit-testing`; `npm audit` ist ein begrenzter Snapshot bekannter Advisories, keine vollständige Sicherheitsgarantie.
6. Die gemeinsame Wrangler-Konfiguration enthält noch explizite localhost-Origins für Entwicklung. Beim späteren Produktions-Rollout muss die Produktionskonfiguration ausschließlich kontrollierte Origins enthalten; kein Wildcard und keine beliebigen Preview-Origins. Admin-UI-Ausblendung ist niemals die Server-Sicherheitsgrenze.
7. `app.js` und `admin.js` enthalten weiterhin erhebliche Legacy-Fachlogik. Das ist ein Wartungs-/Fehlerflächenrisiko; die Architektur-Migration ist unvollständig.

## Vor Freigabe zu klärende deutsche Rechts-/Datenschutzpunkte

### Einordnung des privaten, nicht-kommerziellen Betriebs

- Die Zweckbestimmung ist ein geschlossener Freundes-/Mitgliederkreis ohne öffentliches Geschäfts- oder Registrierungsangebot. Das ist relevante Tatsachengrundlage, aber kein automatischer Rechtsausnahme- oder Sicherheitsnachweis.
- § 5 DDG knüpft seine allgemeinen Anbieterangaben an geschäftsmäßige, in der Regel gegen Entgelt angebotene digitale Dienste. Daraus folgt nicht pauschal, dass für jedes rein private Angebot ein Impressum zwingend ist, und ebenso wenig, dass es stets entbehrlich ist. Betreiber, tatsächlicher Angebotscharakter, Reichweite, Gegenleistungen und weitere einschlägige Informationspflichten müssen im konkreten Fall geprüft werden. Der frühere TMG-Begriff „Impressumspflicht“ wird hier nicht als pauschale Rechtsbehauptung verwendet.
- Die Haushaltsausnahme in Art. 2 Abs. 2 Buchst. c DSGVO betrifft eine natürliche Person bei einer ausschließlich persönlichen oder familiären Tätigkeit. Erwägungsgrund 18 nennt persönliche soziale Netzwerke/Onlineaktivitäten, erklärt aber auch, dass die DSGVO für Verantwortliche oder Auftragsverarbeiter gilt, die die Mittel zur Verarbeitung bereitstellen. Ob der tatsächliche Betreiber dieses gehosteten Mehrnutzer-Portals selbst noch ausschließlich persönlich/haushaltsbezogen handelt, kann nicht allein aus „Freundeskreis“ oder „nicht kommerziell“ abgeleitet werden. Provider können daneben eigenen Datenschutzpflichten unterliegen.
- Für die rechtliche Prüfung sind insbesondere tatsächlicher Betreiber (Privatperson, Verein oder andere Stelle), wer Zwecke/Mittel bestimmt, Einladungskreis, öffentliche Landingpage und das kontolose Event-Anfrageformular, Datenarten und tatsächliche Nutzung festzustellen. Keine kommerziellen Funktionen, öffentlichen Registrierung oder Zahlungen zu diesem Zweck ergänzen.

Amtliche Ausgangsquellen (Abruf/Prüfstand: 24.12.2026): [§ 5 DDG – Gesetze im Internet](https://www.gesetze-im-internet.de/ddg/__5.html), [DSGVO – EUR-Lex](https://eur-lex.europa.eu/eli/reg/2016/679/oj/deu), insbesondere Art. 2 Abs. 2 Buchst. c und Erwägungsgrund 18. Diese Verweise ersetzen keine Prüfung aktueller Rechtsprechung oder individuelle Rechtsberatung.

### Betreiber- und Pflichtinformationen

- Vollständiger Name bzw. Rechtsträger, ladungsfähige Anschrift, vertretungsberechtigte Person, Rechtsform/Vertretungsangaben soweit einschlägig, Kontakt und gegebenenfalls Register-/Umsatzsteuerangaben des Betreibers ermitteln.
- Anwendbarkeit von § 5 DDG und sonstigen Anbieter-/Informationspflichten für genau diesen privaten Betrieb durch Betreiber und fachkundige Beratung prüfen lassen; nicht aus dem kommerziellen oder nicht-kommerziellen Etikett allein entscheiden.
- Eine Datenschutzerklärung mit Verantwortlichem, Kontakt, Zwecken, Rechtsgrundlagen, Datenkategorien, Empfängern/Auftragsverarbeitern, Drittlandübermittlungen, Speicherfristen, Betroffenenrechten, Beschwerderecht und gegebenenfalls Datenschutzbeauftragtem bereitstellen.
- Eine dokumentierte Lösch- und Aufbewahrungsmatrix für Profile, Chats, Medien, Kassen-/Buchungsdaten, Chat-/Inhaltsmeldungen, Auditdaten, Offline-Caches und Backups festlegen. Das Recht auf Löschung ist gegen gesetzliche Aufbewahrungspflichten und legitime Prüf-/Sicherheitszwecke abzugrenzen.
- Im Code wurde kein allgemeiner nutzerinitiierter Datenexport-/Kontolöschungsworkflow gefunden. `app.js` enthält `window.deleteUserDoc`, das ein Admin-Profil-Dokument löscht; dies löscht nicht nachweislich Firebase Auth, Chat-/Kassenhistorie, Medien, Backups oder andere Daten und ist kein Betroffenenrechte-Workflow. Verantwortliche Stelle muss einen verifizierten Antragsweg mit Identitätsprüfung, System-/Provider-Suche, Aufbewahrungsausnahmen, Fristen, Audit und Rückmeldung festlegen; keine Zusage „vollständige Löschung“ aus dieser Admin-Funktion ableiten.

### Tatsächliche Datenverarbeitung und Verträge

Vor der Datenschutzerklärung müssen tatsächliche Region, Vertragsrolle, Unterauftragsverarbeiter, Auftragsverarbeitungsverträge und erforderliche Drittlandgarantien für folgende integrationsabhängige Systeme verifiziert werden:

- Firebase Authentication, Realtime Database und Cloud Messaging; Google OAuth sowie GitHub OAuth, falls aktiv.
- Cloudflare Worker und Logs; Neon PostgreSQL; Backblaze B2; statisches Hosting/CDN.
- Google reCAPTCHA, Gemini/KI-Assistent und Google Calendar, soweit genutzt.
- Privates E-Mail-Archiv `MasterX185/huette-dangstetten-email` und dessen GitHub Actions/SMTP-Zustellung.

Zusätzlich sind Datenminimierung, Zweckbindung, Supportzugriffe, Zugriff auf private Chatinhalte durch Admins bei Meldungen, Verarbeitung von Report-Snapshots, E-Mail-Präferenzen sowie konkrete Speicher- und Löschfristen zu dokumentieren. Eine KI-Kontextfreigabe im UI allein belegt weder die vollständige Rechtsgrundlage noch die Anbieter-/Aufbewahrungseinstellungen.

### Gerätezugriffe und Einwilligungen

- Inventarisieren, welche Einträge in `localStorage`, IndexedDB, Service-Worker-Cache, Firebase Auth Persistenz, Push-Token und Offline-Queues gesetzt werden; notwendige Funktionen von optionalen Tracking-/Analysezugriffen trennen.
- Prüfen, ob für tatsächlich aktivierte nicht notwendige Zugriffe auf Endgeräte eine Einwilligung nach TDDDG erforderlich ist. Keine Analytics-/Werbe-Cookies werden durch diese Dokumentation als vorhanden oder abwesend bestätigt.
- Push, reCAPTCHA und KI-Übermittlungen verständlich beschreiben und Einwilligungen/Opt-ins samt Widerruf, Umfang und technischem Verhalten verifizieren.

### Rechtliche Abschlussprüfung

Vor Freigabe sollten Betreiber und fachkundige Beratung mindestens DDG, DSGVO, BDSG und TDDDG anhand des konkreten Privatpersonen-/Vereins-/Betreiber-Modells und der tatsächlichen Verarbeitung prüfen. Die erforderlichen Betreiberangaben und Vertrags-/Providerdaten fehlen in diesem Repository-/Arbeitskontext; daher wurden keine erfundenen Rechtstexte, Adressen, Rechtsgrundlagen oder als freigegeben dargestellten Platzhalter in die Nutzeroberfläche eingebaut. Zu erstellen und nach Freigabe sichtbar bereitzustellen sind – soweit im konkreten Fall erforderlich – Anbieterinformationen/Impressum und Datenschutzhinweise; dieses Repository enthält derzeit nur interne Prüfpunkte, keine freigegebenen Rechtstexte.

## Medienverwaltung: Live-Fehlerdiagnose

Beim Öffnen der Medienverwaltung lädt die UI registrierte Datensätze und stößt zusätzlich eine begrenzte B2-Inventarseite an. Eine leere Liste kann nur durch den Live-Worker/Bucket geklärt werden:

- HTTP-Fehler beim `/admin/media`- oder `/admin/media/sync-b2`-Aufruf bedeuten Auth-, Worker-, DB-/Migration- oder Berechtigungsfehler; sie dürfen nicht als leerer Bucket interpretiert werden.
- Erfolgreicher Scan mit `scanned = 0` bedeutet, dass der konfigurierte Bucket keine Objekte zurückgegeben hat.
- `scanned > 0`, `discovered = 0` bedeutet, dass die Objektschlüssel nicht dem unterstützten Format entsprechen oder nicht zuordenbar sind.
- `discovered > 0`, `registered = 0` bedeutet, dass Objekte schon registriert waren oder vorhandene Pfad-/Registry-Konflikte vorliegen.
- Für nicht leere Inventare muss der Worker die korrekte B2-Bucket-Konfiguration sowie `ListBucket` und die nötigen Objekt-Lese-/Löschrechte des passenden Anwendungsschlüssels besitzen. Der Browser erhält keine B2-Zugangsdaten.

Im aktuellen Ausführungsumfeld sind `B2_*`- und `DATABASE_URL`-Variablen nicht gesetzt, Wrangler ist nicht installiert und es wurde kein Live-Bucket/Neon abgefragt. Live-B2-Inhalte, Migrationen und Produktionsberechtigungen bleiben daher **nicht verifiziert**.

## Freigabe-Gates

1. Admin-Provisionierung dokumentieren und praktisch testen, ohne Selbstregistrierung wieder zu aktivieren; dann Worker-Änderung und Benutzeroberfläche kontrolliert ausrollen.
2. Die Ausnahme für kontolose Event-Anfragen ausdrücklich bestätigen oder diesen Zugang separat beschränken.
3. Verantwortlichen, Betreiber-/Datenschutzangaben und anwendbare Informationspflichten anhand der tatsächlichen privaten Nutzung fachkundig klären; nur danach freigegebene Texte sichtbar in Web-/Admin-Oberflächen bereitstellen.
4. RTDB-Zugriffsmodell mit Chat-Mitgliedschaften prüfen, vertrauenswürdigen Membership-Anspruch/-Spiegel samt Provisionierung etablieren und Regeln in Emulator-Tests validieren; globale Presence-/Typing-Leserechte bleiben bis dahin offen.
5. CORS-Origin-Liste je Umgebung trennen; Produktionsliste enthält nur kontrollierte Origins.
6. Migrationen `0005` bis `0013` auf einer isolierten Neon-Branch in Reihenfolge testen; besonders atomare Rate-Limit-Upserts, Cleanup und gleichzeitige Requests prüfen; erst nach Freigabe produktiv anwenden.
7. Worker mit B2-/Neon-Konfiguration deployen und isolierte Testdatei-Uploads, signierte Vorschau, physische Löschung, Retry, Admin-/Nicht-Admin-Rechte, Inventarseiten und Rate-Limit-Verteilung nachweisen.
8. Authentifizierte Browser-/Android-Smoke-Tests sowie Abhängigkeits-, Rules-, CSP/XSS- und Sicherheitsreview ausführen; Ergebnisse und Versionen protokollieren.