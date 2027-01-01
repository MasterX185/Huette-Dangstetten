<div align="center">
  <img src="../../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Administration und Aufgaben

## Einladungen erstellen

1. Öffne **Einladungen** und wähle **Neue Einladung erstellen**.
2. Wähle einzelne Mitglieder oder **Alle auswählen**.
3. Trage Datum und Uhrzeit, Betreff und Nachricht ein. Eine passende Vorlage kann geladen werden.
4. Setze einen Standort auf der Karte oder wähle einen gespeicherten Ort.
5. Sende die Einladung und prüfe die Rückmeldungen im Portal.

Ein Hüttenfest ist die Grundlage für Kassenbuchungen, Statistiken und Fest-Auszeichnungen. Lege daher für jedes Fest eine passende Einladung an.

## Allgemeine Kalendertermine

Allgemeine Termine sind von Einladungen getrennt: Sie haben keine Empfängerrückmeldung (RSVP). Öffne auf der Mitglieder-Startseite **Kalender & Termine** und wähle **Termin erstellen**. Gib Titel und Datum ein, ergänze bei Bedarf Uhrzeit und Details und lege die Sichtbarkeit fest:

- **Alle Mitglieder:** Der Termin ist im Portal für alle sichtbar und wird zusätzlich mit dem gemeinsamen Google Kalender synchronisiert.
- **Nur ausgewählte Personen:** Wähle mindestens ein Mitglied aus. Der Termin ist nur für diese Mitglieder und Admins im Portal sowie in deren persönlichen Kalender-Abos sichtbar; er wird nicht in den gemeinsamen Google Kalender übertragen.

Die jeweilige Zielgruppe erhält einen Benachrichtigungsauftrag. E-Mail und Push hängen von den persönlichen Einstellungen ab; reguläre E-Mails setzen zusätzlich den globalen E-Mail-Schalter voraus. Eine fehlgeschlagene Google-Synchronisierung oder Benachrichtigung löscht den Portaltermin nicht; beachte die Statusmeldung nach dem Speichern.

## Event-Anfragen

Gäste können ohne Portal-Konto eine Event-Anfrage stellen. Admins öffnen **Event-Anfragen**, prüfen Details, ändern den Status und schreiben direkt im Nachrichtenverlauf mit der anfragenden Person. Anfrage-Schlüssel sind Zugangsdaten: Bitte nicht öffentlich teilen.

## Aufgaben verwalten

Admins erstellen Aufgaben, weisen sie mehreren Mitgliedern zu und pflegen Fristen. Mitglieder sehen Aufgaben, die ihnen zugewiesen sind, und können sie als erledigt markieren. Neue Zuweisungen lösen Mitteilungen entsprechend der persönlichen Benachrichtigungseinstellungen aus.

## Nutzer und Gruppen

Unter **Einstellungen** → **Admin-Verwaltung** können Admins Rollen und Gruppen/Tags verwalten. Gruppen steuern den Zugriff auf passende Gruppen-Chats. Vergib Admin-Rollen nur an Personen, die Verwaltungszugriff tatsächlich benötigen.

## Benachrichtigungs- und Mail-Einstellungen

Der globale E-Mail-Schalter pausiert reguläre E-Mail-Aufträge. In-App- und Push-Mitteilungen bleiben davon unabhängig. Technische Ausnahmen werden über die dafür vorgesehenen Cloudflare- und GitHub-Secrets verwaltet; Adressen oder Zugangsdaten gehören nicht in öffentliche Dateien.

## Newsletter versenden

Der Admin-Tab **Newsletter** dient für Nachrichten unabhängig von Blogbeiträgen. Wähle Empfänger aus der Liste oder nutze **Alle auswählen**. Angeboten werden nur Mitglieder, die den Newsletter freiwillig abonniert, E-Mail-Mitteilungen aktiviert und eine formal gültige E-Mail-Adresse hinterlegt haben. Der Worker prüft die Einstellungen vor dem Auftrag erneut; gleiche E-Mail-Adressen werden nicht mehrfach angeschrieben. Betreff und Nachricht dürfen bis zu 120 beziehungsweise 4.500 Zeichen umfassen; im Nachrichtentext ist Markdown möglich.

Nach der Versandbestätigung wird der Auftrag im privaten E-Mail-Repository gespeichert und von GitHub Actions verarbeitet. Der globale E-Mail-Schalter muss eingeschaltet sein. Eine Erfolgsmeldung bedeutet, dass der Auftrag übergeben wurde, nicht zwingend, dass er im Posteingang angekommen ist. Das E-Mail-Repository enthält Empfängerangaben und muss privat bleiben.

## Auszeichnungen betreuen

Prüfe vor dem Aktivieren einer Auszeichnung, ob Zielmenge und Buchungsarten verständlich sind. Für Teilnahmeziele gilt die im Portal gespeicherte vergangene RSVP-Zusage als Grundlage, nicht eine unabhängige Anwesenheitsprüfung. Prüfe bei Gutschein-Belohnungen die ausgewählte alkoholfreie Getränkesorte.

## Beenden eines Hüttenfests

Beim Beenden werden weitere Kassenbuchungen gesperrt. Das Portal kann Abschlussberichte an Mitglieder mit Zusage versenden. Nicht versendete Berichte lassen sich erneut prüfen; bereits erfolgreiche Empfänger werden nicht erneut benachrichtigt.
