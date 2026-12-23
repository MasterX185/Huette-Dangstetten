export const BRAND_DESIGNS = Object.freeze([
    Object.freeze({
        id: 'cabin',
        name: 'Waldhütte',
        description: 'Die klare Hütten-Silhouette im klassischen Waldgrün.',
        src: 'favicon_io/huettenportal-mark.svg'
    }),
    Object.freeze({
        id: 'outline',
        name: 'Linienzeichnung',
        description: 'Feine Konturen mit warmem Papierhintergrund.',
        src: 'favicon_io/huettenportal-mark-outline.svg'
    }),
    Object.freeze({
        id: 'mountain',
        name: 'Bergblick',
        description: 'Hütte und Gipfel als markantes Bergmotiv.',
        src: 'favicon_io/huettenportal-mark-mountain.svg'
    }),
    Object.freeze({
        id: 'alpine',
        name: 'Alpenhütte',
        description: 'Eine kleine Hütte zwischen klaren Gipfeln.',
        src: 'favicon_io/huettenportal-mark-alpine.svg'
    }),
    Object.freeze({
        id: 'lantern',
        name: 'Hüttenlaterne',
        description: 'Warmes Laternenlicht vor der Hüttentür.',
        src: 'favicon_io/huettenportal-mark-lantern.svg'
    }),
    Object.freeze({
        id: 'pine',
        name: 'Tannenwald',
        description: 'Die Hütte, umrahmt von zwei Tannen.',
        src: 'favicon_io/huettenportal-mark-pine.svg'
    }),
    Object.freeze({
        id: 'sunrise',
        name: 'Morgenrot',
        description: 'Sonnenaufgang über dem Hüttenberg.',
        src: 'favicon_io/huettenportal-mark-sunrise.svg'
    }),
    Object.freeze({
        id: 'badge',
        name: 'Hüttenabzeichen',
        description: 'Ein rundes Abzeichen mit schlichtem Hüttenmotiv.',
        src: 'favicon_io/huettenportal-mark-badge.svg'
    }),
    Object.freeze({
        id: 'trail',
        name: 'Wanderpfad',
        description: 'Ein Weg führt hinauf zur Hütte.',
        src: 'favicon_io/huettenportal-mark-trail.svg'
    }),
    Object.freeze({
        id: 'campfire',
        name: 'Lagerfeuer',
        description: 'Hütte und Lagerfeuer für gesellige Abende.',
        src: 'favicon_io/huettenportal-mark-campfire.svg'
    }),
    Object.freeze({
        id: 'lake',
        name: 'Bergsee',
        description: 'Die Hütte spiegelt sich im ruhigen Bergsee.',
        src: 'favicon_io/huettenportal-mark-lake.svg'
    }),
    Object.freeze({
        id: 'starlight',
        name: 'Sternennacht',
        description: 'Eine stille Hüttennacht unter Mond und Sternen.',
        src: 'favicon_io/huettenportal-mark-starlight.svg'
    }),
    Object.freeze({
        id: 'wildflower',
        name: 'Wiesenblüte',
        description: 'Ein kleines Hüttenmotiv mit Wiesenblumen.',
        src: 'favicon_io/huettenportal-mark-wildflower.svg'
    }),
    Object.freeze({
        id: 'ridge',
        name: 'Gipfelgrat',
        description: 'Zwei klare Bergspitzen im Abendlicht.',
        src: 'favicon_io/huettenportal-mark-ridge.svg'
    }),
    Object.freeze({
        id: 'hearth',
        name: 'Feuerstelle',
        description: 'Eine ruhige Flamme als Zeichen für Hüttenwärme.',
        src: 'favicon_io/huettenportal-mark-hearth.svg'
    }),
    Object.freeze({
        id: 'compass',
        name: 'Kompass',
        description: 'Ein einfacher Kompass für den Weg zur Hütte.',
        src: 'favicon_io/huettenportal-mark-compass.svg'
    }),
    Object.freeze({
        id: 'fern',
        name: 'Farn',
        description: 'Ein einzelner Farnzweig in klaren Linien.',
        src: 'favicon_io/huettenportal-mark-fern.svg'
    }),
    Object.freeze({
        id: 'summit',
        name: 'Gipfelflagge',
        description: 'Eine kleine Flagge am Gipfel.',
        src: 'favicon_io/huettenportal-mark-summit.svg'
    }),
    Object.freeze({
        id: 'stream',
        name: 'Bachlauf',
        description: 'Zwei sanfte Wellen stehen für den Bergbach.',
        src: 'favicon_io/huettenportal-mark-stream.svg'
    }),
    Object.freeze({
        id: 'moon',
        name: 'Mondsichel',
        description: 'Eine schlichte Sichel über der stillen Hütte.',
        src: 'favicon_io/huettenportal-mark-moon.svg'
    }),
    Object.freeze({
        id: 'acorn',
        name: 'Eichel',
        description: 'Ein kleines Waldzeichen mit weichen Formen.',
        src: 'favicon_io/huettenportal-mark-acorn.svg'
    }),
    Object.freeze({
        id: 'waypoint',
        name: 'Wegpunkt',
        description: 'Ein klarer Kartenmarker für dein Ziel.',
        src: 'favicon_io/huettenportal-mark-waypoint.svg'
    }),
    Object.freeze({
        id: 'sprout',
        name: 'Keimling',
        description: 'Ein frischer Keimling als Zeichen für Natur.',
        src: 'favicon_io/huettenportal-mark-sprout.svg'
    })
]);

export const DEFAULT_BRAND_DESIGN = BRAND_DESIGNS[0].id;

export function normalizeBrandDesign(value) {
    return BRAND_DESIGNS.some(design => design.id === value) ? value : DEFAULT_BRAND_DESIGN;
}