<div align="center">
  <img src="../../favicon_io/huettenportal-splash-landscape.svg" alt="HüttenPortal Dangstetten – Dein Platz im Grünen" width="100%">
</div>

# Benachrichtigungen und Newsletter

Das Portal bietet In-App-, E-Mail- und Push-Mitteilungen. Die verfügbaren Kanäle und Kategorien hängen von deinem Konto, deinen Einstellungen und teilweise von den globalen Admin-Einstellungen ab.

## E-Mail- und In-App-Mitteilungen einstellen

Öffne **Einstellungen → E-Mail-Benachrichtigungen** und aktiviere die Kategorien, über die du informiert werden möchtest. Dazu gehören – soweit für dein Konto verfügbar – neue oder geänderte Einladungen, allgemeine Kalendertermine, Blogbeiträge, Chatnachrichten, Aufgaben, Abschlussstatistiken und Auszeichnungen. Die In-App-Anzeige ist davon getrennt und kann zusätzlich im Portal erscheinen.

Ein Admin kann den regulären E-Mail-Versand global pausieren. Währenddessen bleiben In-App- und Push-Mitteilungen davon unberührt. Für Newsletter muss der globale E-Mail-Versand eingeschaltet sein. Eine ausdrücklich konfigurierte Versand-Ausnahme kann für bestimmte Adressen gelten; Mitglieder können diese nicht selbst einstellen.

## Push-Mitteilungen aktivieren

1. Erlaube Benachrichtigungen für die Portal-Website in deinem Browser und Betriebssystem.
2. Aktiviere Push im Profil und wähle die gewünschten Kategorien.
3. Prüfe, dass der Browser Hintergrundbenachrichtigungen nicht blockiert.

Push hängt von Browser, Betriebssystem, Netzwerk und Geräteeinstellungen ab. Eine nicht angezeigte Push-Mitteilung bedeutet nicht zwingend, dass der Portal-Eintrag fehlt. Push wird nicht durch den globalen E-Mail-Schalter pausiert.

## Newsletter abonnieren oder abbestellen

Der Newsletter des Hütten-Teams ist ein **separates, freiwilliges Opt-in** und nicht dasselbe wie Blog-Mitteilungen:

Bei der erstmaligen Kontoanlage fragt ein Dialog, ob du den Newsletter abonnieren möchtest. Bei Zustimmung werden Newsletter und E-Mail-Benachrichtigungen aktiviert; mit **Nein danke** bleibt das Newsletter-Abonnement ausgeschaltet.

1. Öffne **Einstellungen → E-Mail-Benachrichtigungen**.
2. Aktiviere zuerst **E-Mail-Benachrichtigungen**.
3. Aktiviere danach **Newsletter des Hütten-Teams**.

Beide Einstellungen müssen eingeschaltet sein. Zum Abbestellen kannst du den Newsletter-Schalter wieder deaktivieren. Die Liste im Admin-Panel enthält nur Konten mit aktivem Opt-in, aktivierten E-Mail-Mitteilungen und einer formal gültigen E-Mail-Adresse. Eine globale Pause des regulären E-Mail-Versands verhindert den Newsletterversand.

## Newsletter für Admins versenden

Admins öffnen den Tab **Newsletter**, verfassen eine Nachricht und wählen Empfänger einzeln aus oder nutzen **Alle auswählen**. Der Betreff darf höchstens 120 Zeichen, der Nachrichtentext 4.500 Zeichen umfassen; im Nachrichtentext ist Markdown möglich.

Vor Annahme des Versandauftrags prüft der Worker Opt-in, E-Mail-Einstellung und Adresse erneut. Doppelte E-Mail-Adressen werden nicht mehrfach angeschrieben. Nach Bestätigung wird der Auftrag im privaten E-Mail-Repository gespeichert und von GitHub Actions verarbeitet. Das Repository muss privat bleiben, weil Aufträge Empfängeradressen enthalten.

Die Meldung **übergeben** bestätigt die Annahme des Auftrags, nicht die Zustellung im Posteingang. Prüfe bei fehlender E-Mail Spam-Ordner und Zustellprotokolle. Teile für die Fehlersuche nur eine bereinigte Fehlermeldung; keine Empfängerlisten, Tokens oder Zugangsdaten.

## Fehlerbehebung

### Ich erscheine nicht in der Newsletter-Empfängerliste

Prüfe, ob sowohl **E-Mail-Benachrichtigungen** als auch **Newsletter des Hütten-Teams** eingeschaltet sind und ob eine gültige E-Mail-Adresse im Konto hinterlegt ist. Der Admin muss außerdem den globalen E-Mail-Versand eingeschaltet haben.

### Ich erhalte keine Push-Mitteilung

Prüfe die Browserberechtigung, die Push-Einstellung im Profil und die Kategorie. Kontrolliere außerdem die Benachrichtigungseinstellungen des Betriebssystems und ob der Browser im Hintergrund arbeiten darf.

### Der Newsletter-Auftrag wurde übergeben, aber die E-Mail fehlt

„Übergeben“ bedeutet nicht, dass die E-Mail zugestellt wurde. Prüfe Spam-Ordner und Mailserver-Protokolle. Ein Admin kann die Versandkonfiguration des privaten E-Mail-Repositorys untersuchen; SMTP-Passwörter und GitHub-/Worker-Secrets dürfen nicht in Supportnachrichten kopiert werden.