const SUPPORT_DOCUMENTS = Object.freeze({
    help: {
        path: 'DOCUMENTATION/HELP.md',
        label: 'Benutzerhilfe'
    },
    readme: {
        path: 'README.md',
        label: 'Projekt-README'
    },
    wiki: {
        label: 'GitHub-Wiki',
        wiki: true
    }
});

const WIKI_PAGES = Object.freeze({
    Home: { label: 'Startseite', file: 'Home.md' },
    'Anmeldung-und-Sicherheit': { label: 'Anmeldung und Sicherheit', file: 'Anmeldung-und-Sicherheit.md' },
    'App-und-Mitglieder': { label: 'App und Mitglieder', file: 'App-und-Mitglieder.md' },
    'Kasse-Finanzen-und-Lager': { label: 'Kasse, Finanzen und Lager', file: 'Kasse-Finanzen-und-Lager.md' },
    'Getraenke-und-Auszeichnungen': { label: 'Getränke und Auszeichnungen', file: 'Getraenke-und-Auszeichnungen.md' },
    'Administration-und-Aufgaben': { label: 'Administration und Aufgaben', file: 'Administration-und-Aufgaben.md' },
    'Technik-Datenschutz-und-Support': { label: 'Technik, Datenschutz und Support', file: 'Technik-Datenschutz-und-Support.md' }
});

export function resolveHelpDocument(documentKey = 'help', wikiPage = 'Home') {
    const safeDocumentKey = Object.prototype.hasOwnProperty.call(SUPPORT_DOCUMENTS, documentKey)
        ? documentKey
        : 'help';
    const safeWikiPage = Object.prototype.hasOwnProperty.call(WIKI_PAGES, wikiPage) ? wikiPage : 'Home';
    const documentInfo = SUPPORT_DOCUMENTS[safeDocumentKey];
    const wikiPageInfo = WIKI_PAGES[safeWikiPage];
    const rawUrl = documentInfo.wiki
        ? `https://raw.githubusercontent.com/wiki/MasterX185/Huette-Dangstetten/${wikiPageInfo.file}`
        : `https://raw.githubusercontent.com/MasterX185/Huette-Dangstetten/main/${documentInfo.path}`;
    const githubUrl = documentInfo.wiki
        ? `https://github.com/MasterX185/Huette-Dangstetten/wiki/${safeWikiPage}`
        : `https://github.com/MasterX185/Huette-Dangstetten/blob/main/${documentInfo.path}`;

    return {
        documentKey: documentInfo.wiki ? 'wiki' : safeDocumentKey,
        wikiPage: safeWikiPage,
        documentLabel: documentInfo.wiki ? wikiPageInfo.label : documentInfo.label,
        rawUrl,
        githubUrl,
        fallbackUrl: documentInfo.wiki
            ? `https://raw.githubusercontent.com/MasterX185/Huette-Dangstetten/main/DOCUMENTATION/WIKI/${wikiPageInfo.file}`
            : null
    };
}

export async function fetchHelpDocument(documentKey = 'help', wikiPage = 'Home', { fetchImpl = fetch, signal } = {}) {
    const document = resolveHelpDocument(documentKey, wikiPage);
    let response = null;

    try {
        response = await fetchImpl(document.rawUrl, { signal });
    } catch (error) {
        if (!document.fallbackUrl || signal?.aborted) throw error;
    }

    if ((!response || !response.ok) && document.fallbackUrl) {
        response = await fetchImpl(document.fallbackUrl, { signal });
    }
    if (!response?.ok) throw new Error(`${document.documentLabel} konnte nicht geladen werden.`);

    return {
        ...document,
        markdownText: await response.text()
    };
}