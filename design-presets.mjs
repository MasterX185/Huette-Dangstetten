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

const SHAPES = [
    { small: '8px', medium: '16px', large: '24px', shadow: 0.1 },
    { small: '3px', medium: '8px', large: '12px', shadow: 0.07 },
    { small: '12px', medium: '22px', large: '30px', shadow: 0.13 },
    { small: '6px', medium: '12px', large: '18px', shadow: 0.08 },
    { small: '10px', medium: '20px', large: '28px', shadow: 0.12 }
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
        const layout = Object.freeze({
            id: `layout-${String(layoutIndex + 1).padStart(3, '0')}`,
            family: LAYOUT_FAMILIES[familyIndex],
            contentWidth: `${1020 + ((layoutIndex * 17) % 211)}px`,
            pageGutter: `${16 + ((layoutIndex * 7) % 9)}px`,
            sectionGap: `${16 + ((layoutIndex * 5) % 9)}px`,
            cardPadding: `${16 + ((layoutIndex * 3) % 9)}px`,
            cardRadius: SHAPES[(layoutIndex * 3 + familyIndex) % SHAPES.length].large,
            cardBorderWidth: '1px',
            gridMinWidth: `${220 + ((layoutIndex * 13) % 41)}px`,
            headerHeight: `${64 + ((layoutIndex * 11) % 13)}px`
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
            '--secondary': hsl(secondaryHue, 38 + design.colorStyle * 3, 70 + design.colorStyle),
            '--accent': hsl(accentHue, 60 + design.colorStyle * 5, 68 + design.colorStyle),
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
            '--shadow': `0 8px 26px hsla(${Math.round(hue)}, 28%, 2%, ${shape.shadow + 0.08})`,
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
        '--secondary': hsl(secondaryHue, 34 + design.colorStyle * 5, 38 + design.colorStyle * 3),
        '--accent': hsl(accentHue, 52 + design.colorStyle * 7, 34 + design.colorStyle * 4),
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