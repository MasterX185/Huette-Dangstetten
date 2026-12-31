const DESIGN_FAMILIES = [
    {
        id: 'fjord', category: 'Fjord & Eis', hueStart: 188, hueStep: 2.5, saturation: 51,
        names: ['Gletschersee', 'Firnblau', 'Eisblume', 'Polarnacht', 'Schneefall', 'Bergnebel', 'Nordlicht', 'Frostkristall', 'Eisvogel', 'Wintersonne']
    },
    {
        id: 'cosmos', category: 'Sternenstaub', hueStart: 216, hueStep: 2.5, saturation: 60,
        names: ['Mondschein', 'Kometenschweif', 'Nebelstern', 'Orion', 'Dämmerung', 'Kosmos', 'Sternenkarte', 'Galaxie', 'Mitternachtsblau', 'Morgenplanet']
    },
    {
        id: 'blossom', category: 'Blütenatelier', hueStart: 296, hueStep: 2.5, saturation: 57,
        names: ['Kirschblüte', 'Mohnseide', 'Pfingstrose', 'Dahlienabend', 'Rosenquarz', 'Fliedertraum', 'Magnolie', 'Hibiskus', 'Veilchenregen', 'Kamelienrot']
    },
    {
        id: 'gemstone', category: 'Edelsteingrotte', hueStart: 0, hueStep: 2.5, saturation: 62,
        names: ['Rubinlicht', 'Granat', 'Karneol', 'Feueropal', 'Kupferader', 'Zinnober', 'Rostgold', 'Sonnenstein', 'Topasglut', 'Bernsteinmine']
    },
    {
        id: 'lagoon', category: 'Lagunen & Küsten', hueStart: 154, hueStep: 2.5, saturation: 52,
        names: ['Smaragdlagune', 'Korallenbucht', 'Seeglas', 'Salzluft', 'Tiefwasser', 'Brandung', 'Kieselstrand', 'Seegras', 'Hafenlicht', 'Muschelschimmer']
    },
    {
        id: 'sunshine', category: 'Sonnenwerkstatt', hueStart: 28, hueStep: 2.5, saturation: 68,
        names: ['Safranlicht', 'Orangenblüte', 'Marmeladengold', 'Mangozauber', 'Papayasonne', 'Feuerwerk', 'Aprikosentraum', 'Marillenzeit', 'Honigglas', 'Sommersprosse']
    },
    {
        id: 'forest', category: 'Waldgeheimnis', hueStart: 88, hueStep: 2.5, saturation: 48,
        names: ['Moosmantel', 'Farnlicht', 'Waldbeere', 'Kiefernharz', 'Eichengrün', 'Wildkräuter', 'Birkenschatten', 'Tannennacht', 'Wiesenpfad', 'Kräutergarten']
    },
    {
        id: 'earth', category: 'Wurzel & Moos', hueStart: 56, hueStep: 2.5, saturation: 45,
        names: ['Olivenhain', 'Salbeiblatt', 'Lindenblüte', 'Heublume', 'Wacholder', 'Moosstein', 'Herbstlaub', 'Lehmgrün', 'Wiesenhonig', 'Goldenes Moos']
    },
    {
        id: 'neon', category: 'Neonfestival', hueStart: 260, hueStep: 2.5, saturation: 78,
        names: ['Laserlavendel', 'Plasmablau', 'Synthwave', 'Nachtclub', 'Violetter Blitz', 'Pixelpuls', 'Neonorchidee', 'Stromschlag', 'Ultraviolett', 'Arcadeglow']
    },
    {
        id: 'candy', category: 'Zuckerwatte', hueStart: 326, hueStep: 2.5, saturation: 47,
        names: ['Himbeersorbet', 'Limonenbonbon', 'Zuckerwatte', 'Marshmallow', 'Erdbeermilch', 'Kirschlolli', 'Puderzucker', 'Brausepulver', 'Bonbonpapier', 'Vanillekipferl']
    }
];

const LAYOUT_DESIGN_FAMILIES = [
    {
        id: 'atlas', category: 'Atlas & Kartografie', hueStart: 202, hueStep: 2.5, saturation: 57,
        names: ['Küstenatlas', 'Höhenlinien', 'Kompassrose', 'Passstraße', 'Wanderkarte', 'Basaltpfad', 'Gipfelroute', 'Wegweiser', 'Sternenkompass', 'Landkartenblau']
    },
    {
        id: 'editorial', category: 'Papier & Druck', hueStart: 18, hueStep: 2.5, saturation: 48,
        names: ['Kupferdruck', 'Leinenpapier', 'Buchdruck', 'Magazinlicht', 'Sepiafilm', 'Tintenfass', 'Briefmarke', 'Notizrand', 'Druckerschwärze', 'Goldschnitt']
    },
    {
        id: 'orchard', category: 'Obstgarten', hueStart: 92, hueStep: 2.5, saturation: 55,
        names: ['Apfelhain', 'Birnenblüte', 'Kirschkern', 'Quittenzweig', 'Pflaumenmus', 'Holunderbeere', 'Traubenlaub', 'Mirabellengold', 'Mostkeller', 'Birkenapfel']
    },
    {
        id: 'mineral', category: 'Mineralien & Gestein', hueStart: 272, hueStep: 2.5, saturation: 54,
        names: ['Amethystkluft', 'Labradorit', 'Fluoritband', 'Achatmuster', 'Mondstein', 'Lapislazuli', 'Jaspisglanz', 'Obsidianrand', 'Quarzader', 'Malachitkern']
    },
    {
        id: 'seaside', category: 'Hafen & Meer', hueStart: 178, hueStep: 2.5, saturation: 58,
        names: ['Leuchtturmhafen', 'Segeltuch', 'Gezeitenbuch', 'Ankerplatz', 'Perlmuschel', 'Küstenwind', 'Treibholz', 'Morgenfähre', 'Tiefseeperle', 'Strandglas']
    },
    {
        id: 'ceramic', category: 'Keramik & Glasur', hueStart: 346, hueStep: 2.5, saturation: 51,
        names: ['Tonwerkstatt', 'Emailleblau', 'Porzellanrose', 'Glasurbrand', 'Steinzeug', 'Kobaltpinsel', 'Keramikofen', 'Töpfergold', 'Rakuabend', 'Mosaikglas']
    },
    {
        id: 'meadow', category: 'Wiesen & Wildblumen', hueStart: 70, hueStep: 2.5, saturation: 52,
        names: ['Kornblumenfeld', 'Margeritenweg', 'Kleezeichen', 'Mohnwiese', 'Wiesensalbei', 'Löwenzahnuhr', 'Gänseblümchen', 'Kornähre', 'Heckenrose', 'Sommerwiese']
    },
    {
        id: 'nocturne', category: 'Nachtatelier', hueStart: 238, hueStep: 2.5, saturation: 64,
        names: ['Samtmitternacht', 'Mondarchiv', 'Nachtzug', 'Blaue Stunde', 'Sternenfenster', 'Dunkelkammer', 'Tintenmond', 'Spätlicht', 'Polarhimmel', 'Nachtbibliothek']
    },
    {
        id: 'citrus', category: 'Zitrus & Gewürze', hueStart: 38, hueStep: 2.5, saturation: 72,
        names: ['Bergamotte', 'Zitronenblatt', 'Kardamomkapsel', 'Limettenschale', 'Mandarinenhain', 'Safranfaden', 'Yuzuschale', 'Ingwerwurzel', 'Zimtstern', 'Grapefruitlicht']
    },
    {
        id: 'festival', category: 'Fest & Konfetti', hueStart: 312, hueStep: 2.5, saturation: 67,
        names: ['Konfettiregen', 'Lichtergirlande', 'Bühnenvorhang', 'Tanzparkett', 'Papierlaterne', 'Feierabendgold', 'Funkelband', 'Festzeltlicht', 'Lampionnacht', 'Feuerwerksfinale']
    }
];

const LAYOUT_FAMILIES = Object.freeze([
    'atlas', 'editorial', 'orchard', 'mineral', 'seaside',
    'ceramic', 'meadow', 'nocturne', 'citrus', 'festival'
]);

const LAYOUT_PROFILES = Object.freeze({
    atlas: Object.freeze({ contentWidth: '1120px', pageGutter: '24px', sectionGap: '20px', cardPadding: '20px', cardRadius: '12px', gridMinWidth: '250px', headerHeight: '68px' }),
    editorial: Object.freeze({ contentWidth: '980px', pageGutter: '30px', sectionGap: '26px', cardPadding: '24px', cardRadius: '4px', gridMinWidth: '270px', headerHeight: '64px' }),
    orchard: Object.freeze({ contentWidth: '1140px', pageGutter: '24px', sectionGap: '22px', cardPadding: '20px', cardRadius: '14px', gridMinWidth: '240px', headerHeight: '68px' }),
    mineral: Object.freeze({ contentWidth: '1040px', pageGutter: '20px', sectionGap: '18px', cardPadding: '18px', cardRadius: '6px', gridMinWidth: '230px', headerHeight: '64px' }),
    seaside: Object.freeze({ contentWidth: '1160px', pageGutter: '28px', sectionGap: '24px', cardPadding: '22px', cardRadius: '16px', gridMinWidth: '260px', headerHeight: '72px' }),
    ceramic: Object.freeze({ contentWidth: '1080px', pageGutter: '24px', sectionGap: '20px', cardPadding: '20px', cardRadius: '8px', gridMinWidth: '240px', headerHeight: '68px' }),
    meadow: Object.freeze({ contentWidth: '1080px', pageGutter: '24px', sectionGap: '22px', cardPadding: '20px', cardRadius: '12px', gridMinWidth: '240px', headerHeight: '68px' }),
    nocturne: Object.freeze({ contentWidth: '1040px', pageGutter: '22px', sectionGap: '18px', cardPadding: '18px', cardRadius: '8px', gridMinWidth: '230px', headerHeight: '64px' }),
    citrus: Object.freeze({ contentWidth: '1120px', pageGutter: '24px', sectionGap: '20px', cardPadding: '20px', cardRadius: '10px', gridMinWidth: '250px', headerHeight: '68px' }),
    festival: Object.freeze({ contentWidth: '1080px', pageGutter: '24px', sectionGap: '22px', cardPadding: '20px', cardRadius: '12px', gridMinWidth: '240px', headerHeight: '68px' })
});

const SHAPES = [
    { small: '4px', medium: '8px', large: '12px', shadow: 0.035 },
    { small: '2px', medium: '5px', large: '8px', shadow: 0.02 },
    { small: '6px', medium: '12px', large: '18px', shadow: 0.045 },
    { small: '4px', medium: '10px', large: '14px', shadow: 0.03 },
    { small: '8px', medium: '16px', large: '22px', shadow: 0.04 }
];

const COLOR_STYLES = [
    { secondaryOffset: 28, accentOffset: 154, backgroundOffset: 0, surfaceLightness: 100, containerLightness: 95, containerHighLightness: 91 },
    { secondaryOffset: 36, accentOffset: 176, backgroundOffset: 8, surfaceLightness: 99, containerLightness: 94, containerHighLightness: 90 },
    { secondaryOffset: 22, accentOffset: 332, backgroundOffset: 350, surfaceLightness: 100, containerLightness: 95, containerHighLightness: 91 },
    { secondaryOffset: 42, accentOffset: 148, backgroundOffset: 12, surfaceLightness: 98, containerLightness: 93, containerHighLightness: 89 },
    { secondaryOffset: 18, accentOffset: 190, backgroundOffset: 20, surfaceLightness: 99, containerLightness: 96, containerHighLightness: 92 }
];

const COLOR_DESIGNS = DESIGN_FAMILIES.flatMap((family, familyIndex) =>
    family.names.map((name, index) => {
        const designIndex = familyIndex * family.names.length + index;
        return Object.freeze({
            id: `${family.id}-${String(index + 1).padStart(2, '0')}`,
            name,
            category: family.category,
            hue: Number((family.hueStart + index * family.hueStep).toFixed(3)),
            saturation: family.saturation,
            shape: (designIndex * 3 + familyIndex) % SHAPES.length,
            colorStyle: designIndex % COLOR_STYLES.length
        });
    })
);

export const EXTRA_LAYOUT_DESIGNS = Object.freeze(LAYOUT_DESIGN_FAMILIES.flatMap((family, familyIndex) =>
    family.names.map((name, index) => {
        const layoutIndex = familyIndex * family.names.length + index;
        const designIndex = COLOR_DESIGNS.length + layoutIndex;
        const layoutFamily = LAYOUT_FAMILIES[familyIndex];
        const layout = Object.freeze({
            id: `layout-${String(layoutIndex + 1).padStart(3, '0')}`,
            family: layoutFamily,
            ...LAYOUT_PROFILES[layoutFamily],
            cardBorderWidth: '1px',
        });
        return Object.freeze({
            id: `${family.id}-${String(index + 1).padStart(2, '0')}`,
            name,
            category: family.category,
            hue: Number((family.hueStart + index * family.hueStep).toFixed(3)),
            saturation: family.saturation,
            shape: (designIndex * 3 + familyIndex) % SHAPES.length,
            colorStyle: designIndex % COLOR_STYLES.length,
            layout
        });
    })
));

export const EXTRA_DESIGNS = Object.freeze([...COLOR_DESIGNS, ...EXTRA_LAYOUT_DESIGNS]);

export const CURATED_EXTRA_DESIGN_IDS = Object.freeze([
    'fjord-01', 'cosmos-01', 'blossom-05', 'blossom-06', 'gemstone-10',
    'lagoon-01', 'sunshine-01', 'forest-02', 'earth-02', 'candy-01',
    'atlas-01', 'editorial-02', 'orchard-01', 'mineral-02', 'seaside-01',
    'ceramic-02', 'meadow-01', 'nocturne-02', 'citrus-01', 'festival-02'
]);

export const CURATED_EXTRA_DESIGNS = Object.freeze(CURATED_EXTRA_DESIGN_IDS
    .map(id => EXTRA_DESIGNS.find(design => design.id === id))
    .filter(Boolean));

export function getCuratedDesignCategory(design, designs = CURATED_EXTRA_DESIGNS) {
    const categoryCount = designs.filter(candidate =>
        candidate.category === design.category && Boolean(candidate.layout) === Boolean(design.layout)
    ).length;
    if (categoryCount > 1) return design.category;
    return design.layout ? 'Weitere Layouts' : 'Weitere Farbwelten';
}

export const EXTRA_DESIGN_VARIABLES = Object.freeze([
    '--primary', '--primary-dark', '--primary-light', '--on-primary', '--secondary', '--accent',
    '--background', '--surface', '--surface-container', '--surface-container-high', '--text',
    '--text-muted', '--border', '--border-strong', '--danger', '--success', '--radius-sm',
    '--radius-md', '--radius-lg', '--shadow', '--focus-ring', '--layout-content-width',
    '--layout-page-gutter', '--layout-section-gap', '--layout-card-padding', '--layout-card-radius',
    '--layout-card-border-width', '--layout-grid-min-width', '--layout-header-height'
]);

function hsl(hue, saturation, lightness) {
    return `hsl(${Math.round(hue)} ${saturation}% ${lightness}%)`;
}

export function getDesignPalette(designId, isDark = false) {
    const design = EXTRA_DESIGNS.find(preset => preset.id === designId);
    if (!design) return null;

    const hue = design.hue;
    const saturation = design.saturation;
    const colorStyle = COLOR_STYLES[design.colorStyle];
    const secondaryHue = (hue + colorStyle.secondaryOffset) % 360;
    const accentHue = (hue + colorStyle.accentOffset) % 360;
    const shape = SHAPES[design.shape];
    const layout = design.layout || {
        contentWidth: '1080px',
        pageGutter: '28px',
        sectionGap: '18px',
        cardPadding: '24px',
        cardRadius: shape.large,
        cardBorderWidth: '1px',
        gridMinWidth: '240px',
        headerHeight: '68px'
    };
    const layoutVariables = {
        '--layout-content-width': layout.contentWidth,
        '--layout-page-gutter': layout.pageGutter,
        '--layout-section-gap': layout.sectionGap,
        '--layout-card-padding': layout.cardPadding,
        '--layout-card-radius': layout.cardRadius,
        '--layout-card-border-width': layout.cardBorderWidth,
        '--layout-grid-min-width': layout.gridMinWidth,
        '--layout-header-height': layout.headerHeight
    };

    if (isDark) {
        const backgroundHue = (hue + colorStyle.backgroundOffset) % 360;
        return {
            '--primary': hsl(hue, saturation, 72),
            '--primary-dark': hsl(hue, saturation, 82),
            '--primary-light': hsl(hue, Math.round(saturation * 0.55), 24),
            '--on-primary': hsl(hue, 20, 14),
            '--secondary': hsl(secondaryHue, 32 + design.colorStyle * 3, 68 + design.colorStyle),
            '--accent': hsl(accentHue, 48 + design.colorStyle * 4, 66 + design.colorStyle),
            '--background': hsl(backgroundHue, 16 + design.colorStyle * 3, 8 + design.colorStyle * 2),
            '--surface': hsl(backgroundHue, 14 + design.colorStyle * 3, 13 + design.colorStyle * 2),
            '--surface-container': hsl(backgroundHue, 15 + design.colorStyle * 3, 16 + design.colorStyle * 2),
            '--surface-container-high': hsl(backgroundHue, 15 + design.colorStyle * 3, 20 + design.colorStyle * 2),
            '--text': hsl(hue, 12, 94),
            '--text-muted': hsl(backgroundHue, 10, 68 + design.colorStyle),
            '--border': hsl(backgroundHue, 14 + design.colorStyle * 3, 23 + design.colorStyle * 3),
            '--border-strong': hsl(backgroundHue, 14 + design.colorStyle * 3, 32 + design.colorStyle * 3),
            '--danger': 'hsl(0 74% 72%)',
            '--success': 'hsl(145 48% 68%)',
            '--radius-sm': shape.small,
            '--radius-md': shape.medium,
            '--radius-lg': shape.large,
            '--shadow': `0 6px 18px hsla(${Math.round(hue)}, 24%, 2%, ${shape.shadow + 0.035})`,
            '--focus-ring': `hsla(${Math.round(hue)}, ${saturation}%, 72%, 0.32)`,
            ...layoutVariables
        };
    }

    const backgroundHue = (hue + colorStyle.backgroundOffset) % 360;
    return {
        '--primary': hsl(hue, saturation, 31),
        '--primary-dark': hsl(hue, saturation, 24),
        '--primary-light': hsl(hue, Math.round(saturation * 0.65), 94),
        '--on-primary': '#ffffff',
        '--secondary': hsl(secondaryHue, 32 + design.colorStyle * 3, 38 + design.colorStyle * 2),
        '--accent': hsl(accentHue, 44 + design.colorStyle * 4, 34 + design.colorStyle * 3),
        '--background': hsl(backgroundHue, 18 + design.colorStyle * 4, 97 - design.colorStyle),
        '--surface': hsl(backgroundHue, 14 + design.colorStyle * 3, colorStyle.surfaceLightness),
        '--surface-container': hsl(backgroundHue, 17 + design.colorStyle * 4, colorStyle.containerLightness),
        '--surface-container-high': hsl(backgroundHue, 18 + design.colorStyle * 4, colorStyle.containerHighLightness),
        '--text': hsl(hue, 18, 14),
        '--text-muted': hsl(backgroundHue, 10, 37 + design.colorStyle * 2),
        '--border': hsl(backgroundHue, 14 + design.colorStyle * 4, 87 - design.colorStyle),
        '--border-strong': hsl(backgroundHue, 13 + design.colorStyle * 4, 76 - design.colorStyle),
        '--danger': 'hsl(0 62% 42%)',
        '--success': 'hsl(145 51% 32%)',
        '--radius-sm': shape.small,
        '--radius-md': shape.medium,
        '--radius-lg': shape.large,
        '--shadow': `0 8px 26px hsla(${Math.round(hue)}, 28%, 14%, ${shape.shadow})`,
        '--focus-ring': `hsla(${Math.round(hue)}, ${saturation}%, 38%, 0.24)`,
        ...layoutVariables
    };
}

export function getDesignLayout(designId) {
    return EXTRA_LAYOUT_DESIGNS.find(design => design.id === designId)?.layout || null;
}