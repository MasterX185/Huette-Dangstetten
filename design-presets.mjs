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

const SHAPES = [
    { small: '8px', medium: '16px', large: '24px', shadow: 0.1 },
    { small: '3px', medium: '8px', large: '12px', shadow: 0.07 },
    { small: '12px', medium: '22px', large: '30px', shadow: 0.13 },
    { small: '6px', medium: '12px', large: '18px', shadow: 0.08 },
    { small: '10px', medium: '20px', large: '28px', shadow: 0.12 }
];

export const EXTRA_DESIGNS = Object.freeze(DESIGN_FAMILIES.flatMap((family, familyIndex) =>
    family.names.map((name, index) => Object.freeze({
        id: `${family.id}-${String(index + 1).padStart(2, '0')}`,
        name,
        category: family.category,
        hue: Number((family.hueStart + index * family.hueStep).toFixed(1)),
        saturation: family.saturation,
        shape: familyIndex % SHAPES.length
    }))
));

export const EXTRA_DESIGN_VARIABLES = Object.freeze([
    '--primary', '--primary-dark', '--primary-light', '--on-primary', '--secondary', '--accent',
    '--background', '--surface', '--surface-container', '--surface-container-high', '--text',
    '--text-muted', '--border', '--border-strong', '--danger', '--success', '--radius-sm',
    '--radius-md', '--radius-lg', '--shadow', '--focus-ring'
]);

function hsl(hue, saturation, lightness) {
    return `hsl(${Math.round(hue)} ${saturation}% ${lightness}%)`;
}

export function getDesignPalette(designId, isDark = false) {
    const design = EXTRA_DESIGNS.find(preset => preset.id === designId);
    if (!design) return null;

    const hue = design.hue;
    const saturation = design.saturation;
    const secondaryHue = (hue + 36) % 360;
    const accentHue = (hue + 158) % 360;
    const shape = SHAPES[design.shape];

    if (isDark) {
        return {
            '--primary': hsl(hue, saturation, 72),
            '--primary-dark': hsl(hue, saturation, 82),
            '--primary-light': hsl(hue, Math.round(saturation * 0.55), 24),
            '--on-primary': hsl(hue, 20, 14),
            '--secondary': hsl(secondaryHue, 40, 72),
            '--accent': hsl(accentHue, 66, 72),
            '--background': hsl(hue, 18, 10),
            '--surface': hsl(hue, 16, 15),
            '--surface-container': hsl(hue, 17, 18),
            '--surface-container-high': hsl(hue, 17, 22),
            '--text': hsl(hue, 12, 94),
            '--text-muted': hsl(hue, 10, 70),
            '--border': hsl(hue, 15, 26),
            '--border-strong': hsl(hue, 14, 35),
            '--danger': 'hsl(0 74% 72%)',
            '--success': 'hsl(145 48% 68%)',
            '--radius-sm': shape.small,
            '--radius-md': shape.medium,
            '--radius-lg': shape.large,
            '--shadow': `0 8px 26px hsla(${Math.round(hue)}, 28%, 2%, ${shape.shadow + 0.08})`,
            '--focus-ring': `hsla(${Math.round(hue)}, ${saturation}%, 72%, 0.32)`
        };
    }

    return {
        '--primary': hsl(hue, saturation, 31),
        '--primary-dark': hsl(hue, saturation, 24),
        '--primary-light': hsl(hue, Math.round(saturation * 0.65), 94),
        '--on-primary': '#ffffff',
        '--secondary': hsl(secondaryHue, 34, 41),
        '--accent': hsl(accentHue, 58, 39),
        '--background': hsl(hue, 23, 97),
        '--surface': hsl(hue, 16, 100),
        '--surface-container': hsl(hue, 22, 98),
        '--surface-container-high': hsl(hue, 22, 94),
        '--text': hsl(hue, 18, 14),
        '--text-muted': hsl(hue, 10, 40),
        '--border': hsl(hue, 16, 90),
        '--border-strong': hsl(hue, 14, 80),
        '--danger': 'hsl(0 62% 42%)',
        '--success': 'hsl(145 51% 32%)',
        '--radius-sm': shape.small,
        '--radius-md': shape.medium,
        '--radius-lg': shape.large,
        '--shadow': `0 8px 26px hsla(${Math.round(hue)}, 28%, 14%, ${shape.shadow})`,
        '--focus-ring': `hsla(${Math.round(hue)}, ${saturation}%, 38%, 0.24)`
    };
}