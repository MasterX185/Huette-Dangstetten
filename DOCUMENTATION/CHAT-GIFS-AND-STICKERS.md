<div align="center">
  <img src="../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# GIFs und Sticker im Chat

## Anbieter und Einrichtung

- Die Auswahl verwendet die offizielle GIPHY-API für GIFs und Sticker. Die Suche läuft über den authentifizierten Cloudflare Worker unter `/chat-gifs`; der API-Schlüssel bleibt als Worker-Secret serverseitig.
- Vor dem Deployment muss ein Betreiber einen GIPHY-API-Schlüssel anlegen und ihn mit `npx wrangler secret put GIPHY_API_KEY --config image-worker/wrangler.toml` setzen. Ohne dieses Secret liefert der Worker einen erklärenden Fehler statt einer leeren oder fingierten Trefferliste.
- Neue GIPHY-Schlüssel starten laut offizieller Dokumentation als Beta-Schlüssel mit maximal 100 API-Aufrufen pro Stunde. Der Worker begrenzt den gemeinsamen Schlüssel vorsorglich auf 80 Suchanfragen pro Stunde und zusätzlich auf 80 je angemeldetem Mitglied; wiederholte Suchanfragen werden pro Worker-Instanz fünf Minuten zwischengespeichert. Für Produktionsschlüssel nennt GIPHY eine Prüfung und mögliche Preisabsprache – dauerhafte Kostenfreiheit wird daher nicht zugesichert.
- API-Referenzen: [GIPHY Search](https://developers.giphy.com/docs/api/endpoint/search), [GIPHY API](https://developers.giphy.com/docs/api) und [API-Nutzungsbedingungen](https://developers.giphy.com/terms/).

## Speicherung, Datenschutz und Sicherheit

- GIFs und Sticker werden nicht von einem lokalen Gerät ausgewählt oder in den HüttenPortal-Medienbestand hochgeladen. Die Chatnachricht speichert die GIPHY-URL; die GIF-Datei bleibt bei GIPHY. Eine gelöschte Chatnachricht entfernt deshalb nicht die Originaldatei bei GIPHY.
- Nur angemeldete, für das Portal freigeschaltete Mitglieder dürfen suchen. Der Worker validiert Typ, Suchlänge, HTTPS-Medienhost, GIPHY-Analytics-Endpunkt und liefert nur jugendfreie (`rating=g`) Treffer.
- Suchbegriffe werden vom Worker an GIPHY übermittelt. Der Browser lädt gewählte Vorschauen und Chatmedien direkt von GIPHY; dabei kann GIPHY die IP-Adresse des Geräts erhalten. Die von GIPHY gelieferten Aufruf-, Klick- und Sende-Analytics werden nur an den offiziellen Analytics-Host gesendet und enthalten eine zufällige Sitzungskennung als `customer_id` (keine Portal-UID) sowie einen Zeitstempel.
- Der Chat zeigt die Kennzeichnung „Powered by GIPHY“. Vor produktivem Betrieb müssen Betreiber API-Zulassung, GIPHY-Nutzungsbedingungen, Datenschutzhinweise und die tatsächliche Provider-Konfiguration prüfen.

## Grenzen

- Wenn das Worker-Secret fehlt, die Beta-Quote aufgebraucht ist oder GIPHY nicht erreichbar ist, zeigt die Auswahl den Fehler beziehungsweise einen leeren Suchzustand; lokale GIF-Dateien sind kein Ersatzpfad.
- Sticker sind GIPHY-Sticker, keine lokalen Emoji-Kategorien. Normale Text-Emojis können weiterhin wie bisher in Nachrichten geschrieben werden.