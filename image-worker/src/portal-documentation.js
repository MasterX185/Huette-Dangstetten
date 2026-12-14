const PORTAL_DOCUMENTS = [
    {
        title: 'Benutzerhilfe – Start, Einstellungen und KI',
        source: 'DOCUMENTATION/HELP.md',
        keywords: ['startseite', 'design', 'dunkelmodus', 'kalender', 'abonnieren', 'einstellungen', 'ki', 'assistent', 'chat-kontext', 'hilfe'],
        text: 'Über Erscheinungsbild wählst du Design und hellen oder dunklen Modus. Die Startseite zeigt Nachrichten, Einladungen, Termine und Gutscheine. Der persönliche Kalender-Abo-Link darf nicht geteilt werden; ein neu erstellter Link widerruft den alten. Der KI-Assistent beantwortet Fragen zur App und kann freigegebene Einstellungen erst nach Bestätigung ändern. Chat-Kontext ist optional und standardmäßig deaktiviert; nur die letzten Textnachrichten des geöffneten Raums und zugängliche Einladungen werden nach Zustimmung einbezogen.'
    },
    {
        title: 'Benutzerhilfe – Einladungen und Rückmeldungen',
        source: 'DOCUMENTATION/HELP.md',
        keywords: ['einladung', 'termin', 'rsvp', 'zusagen', 'absagen', 'teilnehmer', 'maps'],
        text: 'Unter Einladungen erscheinen Termine, zu denen das Konto eingeladen wurde. Öffne eine Einladung für Details und Standort und antworte mit „Ich komme“ oder „Ich kann nicht“. Die Teilnehmerübersicht zeigt gespeicherte Zu- und Absagen. Admins können Einladungen und allgemeine Termine erstellen.'
    },
    {
        title: 'App und Mitglieder – Profile, Aktivität und Auszeichnungen',
        source: 'DOCUMENTATION/WIKI/App-und-Mitglieder.md',
        keywords: ['nutzer', 'mitglied', 'profil', 'statistik', 'rangliste', 'auszeichnung', 'fortschritt', 'aktivität', 'verlauf'],
        text: 'Die Rangliste bietet Kassenkennzahlen. Nutzerprofile zeigen Statistiken, Hüttenfest-Übersichten, Auszeichnungen und Fortschritt. Der Nutzerbereich enthält außerdem eine Aktivitätsübersicht auf Basis erfasster, nicht stornierter Buchungen und erhaltener Auszeichnungen. RSVP-Fortschritt anderer Mitglieder wird nicht offengelegt.'
    },
    {
        title: 'Getränke, Finanzen und Lager',
        source: 'DOCUMENTATION/WIKI/Kasse-Finanzen-und-Lager.md',
        keywords: ['kasse', 'getränk', 'ausgabe', 'flatrate', 'kosten', 'rabatt', 'lager', 'bestand', 'inventur', 'finanz'],
        text: 'Getränke und Flatrates werden für ein Hüttenfest und eine Person gebucht. Buchungen unterscheiden Einzelkauf, Flatrate und Geschenk; stornierte Einträge werden aus Summen und Ranglisten herausgerechnet. Statistiken beruhen auf erfassten Buchungen. Der Überschuss ist keine steuerliche Gewinnberechnung und umfasst nur Einnahmen nach Rabatten und bekannte Getränkekosten. Admins verwalten Produkte, Buchungen und Lagerbestände.'
    },
    {
        title: 'Blog, Chat und Fotoalbum',
        source: 'DOCUMENTATION/HELP.md',
        keywords: ['blog', 'kommentar', 'reaktion', 'neuigkeiten', 'chat', 'fotoalbum', 'datei'],
        text: 'Im Blog veröffentlicht das Hütten-Team Ankündigungen, Berichte und Neuigkeiten. Mitglieder können Beiträge mit Reaktionen versehen und kommentieren. Der Hauptchat ist für angemeldete Mitglieder verfügbar; Gruppenkanäle und Direktnachrichten haben eigene Zugriffsgrenzen. Im Fotoalbum können angemeldete Mitglieder Medien teilen.'
    },
    {
        title: 'Technik, Datenschutz und Support',
        source: 'DOCUMENTATION/WIKI/Technik-Datenschutz-und-Support.md',
        keywords: ['datenschutz', 'support', 'feedback', 'entwickler', 'email', 'kontakt', 'sicherheit'],
        text: 'Für Fragen und Support: huette-dangstetten@gmx.de. Der persönliche Kalenderfeed ist ein Geheimnis und kann durch Erstellen eines neuen Links widerrufen werden. Teile keine Passwörter, privaten Schlüssel oder Sicherheitscodes mit dem Support.'
    }
];

function normalizeText(value) {
    return String(value || '').toLocaleLowerCase('de')
        .replace(/ä/g, 'ae')
        .replace(/ö/g, 'oe')
        .replace(/ü/g, 'ue')
        .replace(/ß/g, 'ss');
}

export function searchPortalDocumentation(question) {
    const query = normalizeText(question);
    const ranked = PORTAL_DOCUMENTS.map((document, index) => {
        const score = document.keywords.reduce((total, keyword) =>
            total + (query.includes(normalizeText(keyword)) ? 1 : 0), 0);
        return { document, index, score };
    }).sort((first, second) => second.score - first.score || first.index - second.index);
    const selected = ranked.some(item => item.score > 0)
        ? ranked.filter(item => item.score > 0).slice(0, 3)
        : ranked.slice(0, 2);
    return selected.map(({ document }) => ({
        title: document.title,
        source: document.source,
        text: document.text
    }));
}