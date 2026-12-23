import { renderAchievementArtPaths } from './image-worker/src/achievement-art.js';

const LEGACY_COLORS = Object.freeze({
    skinTone: Object.freeze({ fair: '#f5d6bd', warm: '#e2b392', olive: '#bf8967', deep: '#8a5a43', dark: '#59382f' }),
    hairColor: Object.freeze({ black: '#29242a', brown: '#59392e', blonde: '#d9ad47', auburn: '#a94e37', silver: '#aeb8c6' }),
    eyebrowColor: Object.freeze({ brown: '#40291f' }),
    eyeColor: Object.freeze({ brown: '#30282a' }),
    facialHairColor: Object.freeze({ brown: '#40291f' }),
    outfitColor: Object.freeze({ forest: '#28745f', blue: '#3979b9', red: '#c85858', purple: '#8559a8', yellow: '#d99b36' }),
    accessoryColor: Object.freeze({ gold: '#e3b744' }),
    backgroundColor: Object.freeze({ sky: '#8ed3ec', pink: '#f2b5c8', mint: '#a8d7bd', sunset: '#ffb366', lavender: '#c8b7ed' }),
    noseColor: Object.freeze({ natural: '#a56d56' }),
    mouthColor: Object.freeze({ rose: '#9b4e50' })
});

const COLOR_FIELDS = Object.freeze(Object.keys(LEGACY_COLORS));
const REQUIRED_AVATAR_FIELDS = Object.freeze([
    'skinTone', 'hairColor', 'hairstyle', 'outfitColor', 'backgroundColor', 'accessory'
]);
const AVATAR_FIELDS = Object.freeze([
    ...REQUIRED_AVATAR_FIELDS, ...COLOR_FIELDS, 'eyeStyle', 'facialHair', 'clothingStyle', 'faceShape',
    'eyebrowStyle', 'noseStyle', 'mouthStyle', 'achievementPartId'
]);

function parseHexColor(color) {
    return [1, 3, 5].map(index => Number.parseInt(color.slice(index, index + 2), 16));
}

function toHexColor(red, green, blue) {
    return `#${[red, green, blue].map(channel => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
}

function createColorRamp(stops, count = 100) {
    return Object.freeze(Array.from({ length: count }, (_, index) => {
        const progress = index / (count - 1) * (stops.length - 1);
        const stopIndex = Math.min(Math.floor(progress), stops.length - 2);
        const fraction = progress - stopIndex;
        const start = parseHexColor(stops[stopIndex]);
        const end = parseHexColor(stops[stopIndex + 1]);
        return toHexColor(...start.map((channel, channelIndex) => channel + (end[channelIndex] - channel) * fraction));
    }));
}

function hueToHex(hue, saturation, lightness) {
    const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
    const segment = hue / 60;
    const secondary = chroma * (1 - Math.abs(segment % 2 - 1));
    const rgb = segment < 1 ? [chroma, secondary, 0]
        : segment < 2 ? [secondary, chroma, 0]
            : segment < 3 ? [0, chroma, secondary]
                : segment < 4 ? [0, secondary, chroma]
                    : segment < 5 ? [secondary, 0, chroma]
                        : [chroma, 0, secondary];
    const offset = lightness - chroma / 2;
    return toHexColor(...rgb.map(channel => (channel + offset) * 255));
}

function createHueRamp(saturation, lightness) {
    return Object.freeze(Array.from({ length: 100 }, (_, index) => hueToHex(index * 3.6, saturation, lightness)));
}

export const PROFILE_AVATAR_COLOR_SWATCHES = Object.freeze({
    skinTone: createColorRamp(['#f8e2d0', '#e3b18d', '#be805d', '#8a513b', '#55332d'])
        .map((value, index) => Object.freeze({ value, label: `Hautfarbe ${index + 1} von 100` })),
    hairColor: createColorRamp(['#211b20', '#493126', '#80543f', '#bd8054', '#e1c174', '#a7aeb7', '#b75078', '#6150a1'])
        .map((value, index) => Object.freeze({ value, label: `Haarfarbe ${index + 1} von 100` })),
    outfitColor: createHueRamp(0.7, 0.48)
        .map((value, index) => Object.freeze({ value, label: `Kleidungsfarbe ${index + 1} von 100` })),
    eyebrowColor: createColorRamp(['#211b20', '#493126', '#80543f', '#bd8054', '#a7aeb7', '#b75078', '#6150a1'])
        .map((value, index) => Object.freeze({ value, label: `Augenbrauenfarbe ${index + 1} von 100` })),
    eyeColor: createHueRamp(0.68, 0.38)
        .map((value, index) => Object.freeze({ value, label: `Augenfarbe ${index + 1} von 100` })),
    facialHairColor: createColorRamp(['#211b20', '#493126', '#80543f', '#bd8054', '#a7aeb7', '#b75078', '#6150a1'])
        .map((value, index) => Object.freeze({ value, label: `Bartfarbe ${index + 1} von 100` })),
    backgroundColor: createHueRamp(0.72, 0.82)
        .map((value, index) => Object.freeze({ value, label: `Hintergrundfarbe ${index + 1} von 100` })),
    accessoryColor: createHueRamp(0.78, 0.52)
        .map((value, index) => Object.freeze({ value, label: `Accessoirefarbe ${index + 1} von 100` })),
    noseColor: createColorRamp(['#f6cdb5', '#d9997b', '#a56d56', '#70433a', '#573238', '#b75078', '#6150a1'])
        .map((value, index) => Object.freeze({ value, label: `Nasenfarbe ${index + 1} von 100` })),
    mouthColor: createColorRamp(['#f09a91', '#d66c71', '#9b4e50', '#6f3644', '#42263d', '#b75078', '#6150a1'])
        .map((value, index) => Object.freeze({ value, label: `Mundfarbe ${index + 1} von 100` }))
});

export const PROFILE_AVATAR_SELECT_OPTIONS = Object.freeze({
    hairstyle: Object.freeze([
        ['short', 'Kurz'], ['long', 'Lang'], ['curly', 'Lockig'], ['bun', 'Dutt'], ['wavy', 'Wellig'],
        ['ponytail', 'Pferdeschwanz'], ['braids', 'Zöpfe'], ['mohawk', 'Irokese'], ['bob', 'Bob'],
        ['afro', 'Afro'], ['sidepart', 'Seitenscheitel'], ['buzzcut', 'Buzzcut'], ['spiky', 'Stachelig'],
        ['twin-buns', 'Doppeldutt'], ['undercut', 'Undercut'], ['locs', 'Dreadlocks'], ['fringe', 'Pony'],
        ['shoulder', 'Schulterlang'], ['pixie', 'Pixie'], ['braided-bun', 'Flecht-Dutt']
    ].map(([value, label]) => Object.freeze({ value, label }))),
    accessory: Object.freeze([
        ['none', 'Keines'], ['glasses', 'Brille'], ['round-glasses', 'Runde Brille'], ['sunglasses', 'Sonnenbrille'],
        ['cap', 'Kappe'], ['beanie', 'Mütze'], ['headphones', 'Kopfhörer'], ['flower', 'Blume'],
        ['earrings', 'Ohrringe'], ['scarf', 'Schal'], ['bowtie', 'Fliege'], ['bandana', 'Bandana'],
        ['crown', 'Krone'], ['headband', 'Stirnband'], ['monocle', 'Monokel'], ['mask', 'Mundschutz'],
        ['helmet', 'Wanderhelm'], ['leaf-crown', 'Blätterkranz'], ['bow', 'Schleife'], ['star-clip', 'Sternspange'],
        ['earmuffs', 'Ohrwärmer'], ['flower-crown', 'Blumenkranz'], ['necklace', 'Halskette'], ['piercing', 'Piercing'],
        ['badge', 'Abzeichen']
    ].map(([value, label]) => Object.freeze({ value, label }))),
    eyeStyle: Object.freeze([
        ['normal', 'Normal'], ['round', 'Groß'], ['happy', 'Lachend'], ['wink', 'Zwinkern'], ['sleepy', 'Müde'],
        ['sparkle', 'Funkelnd'], ['wide', 'Weit offen'], ['lashes', 'Wimpern'], ['closed', 'Geschlossen'], ['star', 'Sternaugen']
    ].map(([value, label]) => Object.freeze({ value, label }))),
    facialHair: Object.freeze([
        ['none', 'Keiner'], ['stubble', 'Stoppeln'], ['moustache', 'Schnurrbart'], ['beard', 'Vollbart'],
        ['goatee', 'Kinnbart'], ['handlebar', 'Kaiserschnurrbart'], ['chinstrap', 'Kinnriemen'],
        ['soulpatch', 'Soulpatch'], ['long-beard', 'Langer Bart']
    ].map(([value, label]) => Object.freeze({ value, label }))),
    clothingStyle: Object.freeze([
        ['shirt', 'T-Shirt'], ['hoodie', 'Hoodie'], ['jacket', 'Jacke'], ['sweater', 'Pullover'],
        ['overalls', 'Latzhose'], ['outdoor', 'Outdoor-Jacke'], ['uniform', 'Hemd'], ['tuxedo', 'Smoking'],
        ['dress', 'Kleid'], ['tanktop', 'Tanktop'], ['polo', 'Poloshirt'], ['raincoat', 'Regenjacke'],
        ['vest', 'Weste'], ['kimono', 'Kimono']
    ].map(([value, label]) => Object.freeze({ value, label }))),
    faceShape: Object.freeze([
        ['oval', 'Oval'], ['round', 'Rund'], ['square', 'Eckig'], ['heart', 'Herz'], ['long', 'Lang']
    ].map(([value, label]) => Object.freeze({ value, label }))),
    eyebrowStyle: Object.freeze([
        ['natural', 'Natürlich'], ['soft', 'Weich'], ['arched', 'Geschwungen'], ['bold', 'Kräftig'], ['thin', 'Schmal']
    ].map(([value, label]) => Object.freeze({ value, label }))),
    noseStyle: Object.freeze([
        ['soft', 'Klein'], ['button', 'Stupsnase'], ['long', 'Lang'], ['wide', 'Breit'], ['none', 'Keiner']
    ].map(([value, label]) => Object.freeze({ value, label }))),
    mouthStyle: Object.freeze([
        ['smile', 'Lächeln'], ['grin', 'Grinsen'], ['neutral', 'Neutral'], ['frown', 'Stirnrunzeln'],
        ['open', 'Offen'], ['laugh', 'Lachen'], ['pout', 'Schmollmund']
    ].map(([value, label]) => Object.freeze({ value, label })))
});

const AVATAR_OPTION_VALUES = Object.freeze(Object.fromEntries(
    Object.entries(PROFILE_AVATAR_SELECT_OPTIONS).map(([field, options]) => [field, new Set(options.map(option => option.value))])
));

export const DEFAULT_PROFILE_AVATAR = Object.freeze({
    skinTone: '#e2b392',
    hairColor: '#59392e',
    eyebrowColor: '#40291f',
    eyeColor: '#30282a',
    facialHairColor: '#40291f',
    hairstyle: 'short',
    outfitColor: '#28745f',
    accessoryColor: '#e3b744',
    backgroundColor: '#ffb366',
    noseColor: '#a56d56',
    mouthColor: '#9b4e50',
    accessory: 'none',
    eyeStyle: 'normal',
    facialHair: 'none',
    clothingStyle: 'shirt',
    faceShape: 'oval',
    eyebrowStyle: 'natural',
    noseStyle: 'soft',
    mouthStyle: 'smile',
    achievementPartId: ''
});

export function shouldSyncProfileAvatarControls(isDirty, currentProfileId, nextProfileId, editorConfig, lastSyncedConfig) {
    if (currentProfileId !== nextProfileId) return true;
    if (isDirty) return false;
    if (editorConfig && lastSyncedConfig) {
        const editorAvatar = normalizeProfileAvatarConfig(editorConfig);
        const lastSyncedAvatar = normalizeProfileAvatarConfig(lastSyncedConfig);
        if (!Object.keys(DEFAULT_PROFILE_AVATAR).every(field => editorAvatar[field] === lastSyncedAvatar[field])) return false;
    }
    return true;
}

function isValidColorValue(field, value) {
    return typeof value === 'string' && (Object.hasOwn(LEGACY_COLORS[field], value) || /^#[0-9a-f]{6}$/i.test(value));
}

export function isValidProfileAvatarConfig(config) {
    if (!config || typeof config !== 'object' || Array.isArray(config)) return false;
    const keys = Object.keys(config);
    if (keys.length < REQUIRED_AVATAR_FIELDS.length || keys.length > AVATAR_FIELDS.length ||
        REQUIRED_AVATAR_FIELDS.some(field => !Object.hasOwn(config, field)) ||
        keys.some(field => !AVATAR_FIELDS.includes(field))) return false;
    return keys.every(field => field === 'achievementPartId'
        ? config[field] === '' || (typeof config[field] === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(config[field]))
        : COLOR_FIELDS.includes(field)
            ? isValidColorValue(field, config[field])
            : AVATAR_OPTION_VALUES[field]?.has(config[field]));
}

export function normalizeProfileAvatarConfig(config) {
    if (!isValidProfileAvatarConfig(config)) return { ...DEFAULT_PROFILE_AVATAR };
    const avatar = { ...DEFAULT_PROFILE_AVATAR, ...config };
    COLOR_FIELDS.forEach(field => {
        if (Object.hasOwn(LEGACY_COLORS[field], avatar[field])) avatar[field] = LEGACY_COLORS[field][avatar[field]];
        else avatar[field] = avatar[field].toLowerCase();
    });
    return avatar;
}

function renderClothing(style, color) {
    const body = '<path d="M17 120c3-21 18-34 43-34s40 13 43 34"';
    const styles = {
        shirt: `${body} fill="${color}"/><path d="m50 87 10 9 10-9" fill="none" stroke="#ffffff" stroke-opacity=".7" stroke-width="2"/>`,
        hoodie: `${body} fill="${color}"/><path d="M44 91c3-7 9-10 16-10s13 3 16 10l-7 8-9-6-9 6z" fill="#ffffff" fill-opacity=".2"/><path d="M60 94v26" stroke="#ffffff" stroke-opacity=".6" stroke-width="2"/>`,
        jacket: `${body} fill="${color}"/><path d="m48 88 12 10 12-10-5 32H53z" fill="#ffffff" fill-opacity=".24"/><path d="M60 98v22" stroke="#ffffff" stroke-opacity=".8" stroke-width="2"/>`,
        sweater: `${body} fill="${color}"/><path d="M19 108h82m-80 6h78" stroke="#ffffff" stroke-opacity=".35" stroke-width="2"/>`,
        overalls: `${body} fill="${color}"/><path d="M42 91h36v29H42z" fill="#ffffff" fill-opacity=".3"/><path d="m47 87 4 15m22-15-4 15" stroke="#ffffff" stroke-width="4"/><circle cx="49" cy="102" r="1.5" fill="#ffffff"/><circle cx="71" cy="102" r="1.5" fill="#ffffff"/>`,
        outdoor: `${body} fill="${color}"/><path d="M48 87h24l-4 33H52z" fill="#ffffff" fill-opacity=".2"/><path d="M60 94v26m-3-16h6" stroke="#ffffff" stroke-width="2"/>`,
        uniform: `${body} fill="${color}"/><path d="m48 88 12 10 12-10-5 32H53z" fill="#ffffff" fill-opacity=".85"/><path d="m52 91 8 7 8-7" fill="none" stroke="${color}" stroke-width="2"/>`,
        tuxedo: `${body} fill="${color}"/><path d="m48 87 12 11 12-11-6 33H54z" fill="#ffffff"/><path d="m49 88 11 10-6 7zm22 0L60 98l6 7z" fill="#252332"/><circle cx="60" cy="108" r="1.5" fill="#d5b45c"/>`,
        dress: `${body} fill="${color}"/><path d="M48 88h24l12 32H36z" fill="${color}"/><path d="M48 88h24" stroke="#ffffff" stroke-opacity=".7" stroke-width="2"/>`,
        tanktop: `${body} fill="${color}"/><path d="M48 87h24l6 13-7 4-3-8H52l-3 8-7-4z" fill="#ffffff" fill-opacity=".3"/>`,
        polo: `${body} fill="${color}"/><path d="m51 87 9 10 9-10-4 12h-10z" fill="#ffffff"/><path d="M60 99v18" stroke="#ffffff" stroke-width="1.5"/>`,
        raincoat: `${body} fill="${color}"/><path d="M43 90h34l-7 30H50z" fill="#ffffff" fill-opacity=".17"/><path d="M60 91v29m-3-20h6" stroke="#ffffff" stroke-width="2"/><circle cx="56" cy="105" r="1" fill="#ffffff"/><circle cx="56" cy="112" r="1" fill="#ffffff"/>`,
        vest: `${body} fill="${color}"/><path d="m45 88 15 10-7 22H48l3-17-10 3zm30 0L60 98l7 22h5l-3-17 10 3z" fill="#ffffff" fill-opacity=".35"/>`,
        kimono: `${body} fill="${color}"/><path d="m44 87 16 11 16-11-8 33H52z" fill="#ffffff" fill-opacity=".2"/><path d="M51 88 69 117m-18-17h18" stroke="#ffffff" stroke-opacity=".75" stroke-width="2"/>`
    };
    return styles[style] || styles.shirt;
}

function renderHairBehind(style, color) {
    const styles = {
        long: `<path d="M31 49c-6 10-7 30 1 44l10-4V55zm58 0c6 10 7 30-1 44l-10-4V55z" fill="${color}"/>`,
        bun: `<circle cx="79" cy="30" r="11" fill="${color}"/>`,
        ponytail: `<path d="M82 34c16 4 16 23 8 33-5-9-8-17-16-21z" fill="${color}"/>`,
        'twin-buns': `<circle cx="42" cy="30" r="10" fill="${color}"/><circle cx="78" cy="30" r="10" fill="${color}"/>`,
        braids: `<path d="M34 49c-8 16-6 34 3 43l8-5-4-36zm52 0c8 16 6 34-3 43l-8-5 4-36z" fill="${color}"/><path d="m34 69 9 3m-8 8 9 3m43-14-9 3m8 8-9 3" stroke="#ffffff" stroke-opacity=".25" stroke-width="2"/>`,
        'braided-bun': `<path d="M34 49c-8 16-5 34 4 43l8-5-4-36zm52 0c8 16 5 34-4 43l-8-5 4-36z" fill="${color}"/><circle cx="60" cy="22" r="10" fill="${color}"/>`,
        locs: `<path d="M34 30h7v43h-7zm12-7h7v49h-7zm14-2h7v54h-7zm14 3h7v49h-7zm12 8h7v41h-7z" fill="${color}"/>`,
        shoulder: `<path d="M31 49c-6 13-5 34 2 47l10-3V53zm58 0c6 13 5 34-2 47l-10-3V53z" fill="${color}"/>`,
        long: `<path d="M31 49c-6 13-5 38 2 49l10-3V53zm58 0c6 13 5 38-2 49l-10-3V53z" fill="${color}"/>`,
        bob: `<path d="M32 47c-6 18-3 34 5 43l8-4V55zm56 0c6 18 3 34-5 43l-8-4V55z" fill="${color}"/>`
    };
    return styles[style] || '';
}

function renderHair(style, color) {
    const styles = {
        short: `<path d="M34 52c-3-19 7-31 26-31s30 12 26 31l-9-9c-9 5-23 5-34 0z" fill="${color}"/>`,
        long: `<path d="M33 50c-2-20 8-30 27-30s29 10 27 30l-11-8c-8 5-23 5-33 0z" fill="${color}"/>`,
        curly: `<circle cx="42" cy="38" r="12" fill="${color}"/><circle cx="53" cy="27" r="13" fill="${color}"/><circle cx="69" cy="27" r="13" fill="${color}"/><circle cx="80" cy="39" r="12" fill="${color}"/><path d="M34 49c2-13 12-17 26-14 12-3 23 3 26 14l-11-6c-9 5-22 5-33 0z" fill="${color}"/>`,
        bun: `<path d="M34 48c0-17 10-27 27-27s25 10 25 27l-10-7c-8 5-22 5-33 0z" fill="${color}"/>`,
        wavy: `<path d="M33 50c-3-20 9-31 27-31s30 11 27 31l-7-5c-4 5-7 9-12 4-5 5-10 5-14 0-5 5-10 2-14-3z" fill="${color}"/>`,
        ponytail: `<path d="M34 50c-2-19 9-30 27-30s28 11 26 30l-10-8c-8 5-24 5-34 0z" fill="${color}"/><circle cx="83" cy="39" r="5" fill="${color}"/>`,
        braids: `<path d="M34 49c1-19 10-29 26-29s26 10 26 29l-9-7c-10 5-23 5-34 0z" fill="${color}"/>`,
        mohawk: `<path d="M50 47c-2-16 1-28 10-31 9 3 12 15 10 31l-6-3h-8z" fill="${color}"/>`,
        bob: `<path d="M32 50c-2-20 9-31 28-31s30 11 28 31l-8-5c-4 7-1 17-4 22l-9-4-8-11-8 11-9 4c-3-5 0-15-4-22z" fill="${color}"/>`,
        afro: `<circle cx="42" cy="39" r="14" fill="${color}"/><circle cx="53" cy="28" r="15" fill="${color}"/><circle cx="68" cy="27" r="15" fill="${color}"/><circle cx="80" cy="39" r="14" fill="${color}"/><path d="M34 49c4-8 11-12 26-12s22 4 26 12l-11-6c-9 5-22 5-33 0z" fill="${color}"/>`,
        sidepart: `<path d="M33 51c-2-21 9-32 28-32s29 12 27 31l-10-8c-7 6-19 7-29 2l-8 8z" fill="${color}"/><path d="M48 23c6 8 8 15 7 22" fill="none" stroke="#ffffff" stroke-opacity=".25" stroke-width="2"/>`,
        buzzcut: `<path d="M34 49c-2-16 7-27 26-27s28 11 26 27c-11-8-40-8-52 0z" fill="${color}"/>`,
        spiky: `<path d="m34 49 2-17 9 11 3-20 11 17 8-19 8 21 9-14 3 21c-15-7-38-7-53 0z" fill="${color}"/>`,
        'twin-buns': `<path d="M34 49c-2-17 8-28 26-28s28 11 26 28l-9-7c-9 4-25 4-34 0z" fill="${color}"/><circle cx="42" cy="24" r="10" fill="${color}"/><circle cx="78" cy="24" r="10" fill="${color}"/>`,
        undercut: `<path d="M34 50c-3-19 8-30 26-30s29 11 26 30l-11-8c-9 5-23 5-33 0z" fill="${color}"/><path d="M33 51h11v9H34zm43 0h10v9H77z" fill="${color}"/>`,
        locs: `<path d="M34 48c0-18 10-28 26-28s26 10 26 28l-8-4v24h-6V45h-5v29h-6V43h-5v31h-6V45h-5v23h-6V44z" fill="${color}"/>`,
        fringe: `<path d="M34 51c-3-20 8-31 26-31s29 11 26 31l-9-8-3 14-8-10-7 10-8-10-8 10-3-15z" fill="${color}"/>`,
        shoulder: `<path d="M33 49c-3-20 9-30 27-30s30 10 27 30l-8-6v35l-7 11-2-43c-7 5-19 5-28 0v43l-7-11V43z" fill="${color}"/>`,
        pixie: `<path d="M34 51c-3-19 7-31 26-31s30 12 26 31l-11-8c-5 8-15 9-24 7l-9 9z" fill="${color}"/>`
    };
    return styles[style] || styles.short;
}

function renderFace(shape, color) {
    const shapes = {
        oval: `<ellipse cx="60" cy="55" rx="27" ry="34" fill="${color}"/>`,
        round: `<ellipse cx="60" cy="55" rx="31" ry="32" fill="${color}"/>`,
        square: `<path d="M33 46c0-18 10-27 27-27s27 9 27 27v18c0 16-11 25-27 25S33 80 33 64z" fill="${color}"/>`,
        heart: `<path d="M60 90C49 81 31 66 31 48c0-15 20-20 29-8 9-12 29-7 29 8 0 18-18 33-29 42z" fill="${color}"/>`,
        long: `<ellipse cx="60" cy="55" rx="24" ry="38" fill="${color}"/>`
    };
    return shapes[shape] || shapes.oval;
}

function renderEyebrows(style, color) {
    const styles = {
        natural: `<path d="M47 48c3-2 6-2 9 0m8 0c3-2 6-2 9 0" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round"/>`,
        soft: `<path d="M45 48c4-3 8-3 12 0m6 0c4-3 8-3 12 0" fill="none" stroke="${color}" stroke-opacity=".6" stroke-width="2" stroke-linecap="round"/>`,
        arched: `<path d="M45 49c4-6 8-6 12-1m6 1c4-5 8-5 12 1" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round"/>`,
        bold: `<path d="M44 48c4-5 9-5 14-1m4 1c5-4 10-4 14 1" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round"/>`,
        thin: `<path d="M46 48c3-1 7-1 10 0m8 0c3-1 7-1 10 0" fill="none" stroke="${color}" stroke-width="1.2" stroke-linecap="round"/>`
    };
    return styles[style] || styles.natural;
}

function renderEyes(style, color) {
    const eyes = {
        normal: `<ellipse cx="49" cy="56" rx="2.3" ry="3" fill="${color}"/><ellipse cx="71" cy="56" rx="2.3" ry="3" fill="${color}"/>`,
        round: `<ellipse cx="49" cy="56" rx="3.2" ry="4" fill="${color}"/><ellipse cx="71" cy="56" rx="3.2" ry="4" fill="${color}"/>`,
        happy: `<path d="M44 57c2-5 7-5 10 0m12 0c2-5 7-5 10 0" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round"/>`,
        wink: `<ellipse cx="49" cy="56" rx="2.3" ry="3" fill="${color}"/><path d="M66 57c3-4 6-4 10 0" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round"/>`,
        sleepy: `<path d="M44 56h10m12 0h10" stroke="${color}" stroke-width="2.8" stroke-linecap="round"/>`,
        sparkle: `<path d="m49 51 1.5 3.5L54 56l-3.5 1.5L49 61l-1.5-3.5L44 56l3.5-1.5zM71 51l1.5 3.5L76 56l-3.5 1.5L71 61l-1.5-3.5L66 56l3.5-1.5z" fill="${color}"/>`,
        wide: `<ellipse cx="49" cy="56" rx="3.3" ry="4.3" fill="${color}"/><ellipse cx="71" cy="56" rx="3.3" ry="4.3" fill="${color}"/>`,
        lashes: `<path d="M44 56c2-5 8-5 10 0m12 0c2-5 8-5 10 0m-21-3-2-3m8 3 2-3m7 3-2-3m8 3 2-3" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/><circle cx="49" cy="56" r="2" fill="${color}"/><circle cx="71" cy="56" r="2" fill="${color}"/>`,
        closed: `<path d="M44 56c3 4 7 4 10 0m12 0c3 4 7 4 10 0" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round"/>`,
        star: `<path d="m49 51 1.5 3.5L54 56l-3.5 1.5L49 61l-1.5-3.5L44 56l3.5-1.5zm22 0 1.5 3.5L76 56l-3.5 1.5L71 61l-1.5-3.5L66 56l3.5-1.5z" fill="${color}"/>`
    };
    return eyes[style] || eyes.normal;
}

function renderFacialHair(style, color) {
    const styles = {
        stubble: `<g fill="${color}" opacity=".45"><circle cx="45" cy="72" r="1"/><circle cx="51" cy="76" r="1"/><circle cx="57" cy="79" r="1"/><circle cx="64" cy="79" r="1"/><circle cx="70" cy="76" r="1"/><circle cx="76" cy="72" r="1"/></g>`,
        moustache: `<path d="M60 67c-4-5-10-5-14-1-3 3 1 8 6 7l8-3 8 3c5 1 9-4 6-7-4-4-10-4-14 1z" fill="${color}"/>`,
        beard: `<path d="M36 65c2 18 10 28 24 30 14-2 22-12 24-30l-8 6c-5 1-10-1-16-3-6 2-11 4-16 3z" fill="${color}"/>`,
        goatee: `<path d="M53 70c2 2 4 3 7 3s5-1 7-3l-2 13c-2 3-8 3-10 0z" fill="${color}"/>`,
        handlebar: `<path d="M60 67c-5-5-11-4-15-1-5 4-2 9 3 8l12-5 12 5c5 1 8-4 3-8-4-3-10-4-15 1z" fill="${color}"/><path d="M44 70c-4 1-5-3-2-5m34 5c4 1 5-3 2-5" fill="none" stroke="${color}" stroke-width="2"/>`,
        chinstrap: `<path d="M36 62c0 21 10 32 24 34 14-2 24-13 24-34l-5 4c0 16-8 23-19 25-11-2-19-9-19-25z" fill="${color}"/>`,
        soulpatch: `<ellipse cx="60" cy="75" rx="4" ry="6" fill="${color}"/>`,
        'long-beard': `<path d="M36 65c2 18 10 27 24 29 14-2 22-11 24-29l-8 6c-5 1-10-1-16-3-6 2-11 4-16 3z" fill="${color}"/><path d="m49 85 11 25 11-25" fill="${color}"/>`
    };
    return styles[style] || '';
}

function renderAccessory(style, color) {
    const accessories = {
        glasses: `<g fill="none" stroke="${color}" stroke-width="2.6"><rect x="37" y="49" width="19" height="13" rx="5"/><rect x="64" y="49" width="19" height="13" rx="5"/><path d="M56 54h8"/></g>`,
        'round-glasses': `<g fill="none" stroke="${color}" stroke-width="2.6"><circle cx="47" cy="56" r="8"/><circle cx="73" cy="56" r="8"/><path d="M55 54h10"/></g>`,
        sunglasses: `<g fill="${color}" fill-opacity=".88" stroke="${color}" stroke-width="2"><rect x="37" y="49" width="19" height="13" rx="5"/><rect x="64" y="49" width="19" height="13" rx="5"/><path d="M56 54h8"/></g>`,
        cap: `<path d="M34 40c7-13 17-19 28-19s21 6 27 19l-26 5z" fill="${color}"/><path d="M55 44c15-2 26 0 34 5-9 5-21 6-34 3z" fill="${color}"/>`,
        beanie: `<path d="M34 43c2-15 12-23 28-23s26 8 28 23z" fill="${color}"/><path d="M34 42h56v8H34z" fill="#ffffff" fill-opacity=".35"/><circle cx="62" cy="18" r="4" fill="${color}"/>`,
        headphones: `<path d="M35 55V48a25 25 0 0 1 50 0v7" fill="none" stroke="${color}" stroke-width="5"/><rect x="31" y="51" width="9" height="17" rx="4" fill="${color}"/><rect x="80" y="51" width="9" height="17" rx="4" fill="${color}"/>`,
        flower: `<g fill="${color}"><circle cx="38" cy="39" r="5"/><circle cx="33" cy="34" r="4"/><circle cx="43" cy="34" r="4"/><circle cx="33" cy="44" r="4"/><circle cx="43" cy="44" r="4"/><circle cx="38" cy="39" r="2" fill="#ffdf70"/></g>`,
        earrings: `<g fill="${color}" stroke="${color}" stroke-width="1"><circle cx="34" cy="67" r="3"/><circle cx="86" cy="67" r="3"/></g>`,
        scarf: `<path d="M46 78c8 5 20 5 28 0l7 10-10 6-3 15-12-2-9-19z" fill="${color}"/><path d="m61 93 9 3-4 20-10-3z" fill="${color}"/>`,
        bowtie: `<path d="m60 88-10-7v14l10-5 10 5V81z" fill="${color}"/><circle cx="60" cy="88" r="3" fill="#ffffff" fill-opacity=".65"/>`,
        bandana: `<path d="M34 42c8-12 18-18 28-18s20 6 28 18l-28 9z" fill="${color}"/><path d="m52 45 8 4 8-4" fill="none" stroke="#ffffff" stroke-opacity=".65" stroke-width="2"/>`,
        crown: `<path d="m36 40 4-16 12 11 8-17 8 17 12-11 4 16z" fill="${color}" stroke="${color}" stroke-width="2"/><path d="M39 41h42v5H39z" fill="${color}"/>`,
        headband: `<path d="M34 42c11-15 41-15 52 0" fill="none" stroke="${color}" stroke-width="5"/>`,
        monocle: `<g fill="none" stroke="${color}" stroke-width="2.5"><circle cx="49" cy="56" r="9"/><path d="M55 63l8 13"/></g>`,
        mask: `<path d="M39 62c13 7 29 7 42 0l-4 16c-10 8-24 8-34 0z" fill="${color}"/><path d="M39 65 34 62m47 3 5-3" stroke="${color}" stroke-width="2"/>`,
        helmet: `<path d="M33 43a27 27 0 0 1 54 0v5H33z" fill="${color}"/><path d="M60 20v24M36 38h48" stroke="#ffffff" stroke-opacity=".5" stroke-width="2"/>`,
        'leaf-crown': `<path d="M35 42c4-13 11-18 17-14l8 8 8-8c6-4 13 1 17 14" fill="none" stroke="${color}" stroke-width="4"/><path d="M39 37c-2-9 4-12 11-9m31 9c2-9-4-12-11-9" fill="${color}"/>`,
        bow: `<path d="m60 38-16-9 2 19 14-6 14 6 2-19z" fill="${color}"/><circle cx="60" cy="39" r="4" fill="${color}"/>`,
        'star-clip': `<path d="m42 30 3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1z" fill="${color}"/>`,
        earmuffs: `<path d="M35 53V47a25 25 0 0 1 50 0v6" fill="none" stroke="${color}" stroke-width="4"/><circle cx="36" cy="58" r="7" fill="${color}"/><circle cx="84" cy="58" r="7" fill="${color}"/>`,
        'flower-crown': `<g fill="${color}"><circle cx="40" cy="35" r="5"/><circle cx="53" cy="28" r="5"/><circle cx="67" cy="28" r="5"/><circle cx="80" cy="35" r="5"/><path d="M35 40q25 12 50 0" fill="none" stroke="${color}" stroke-width="3"/></g>`,
        necklace: `<path d="M43 83q17 19 34 0" fill="none" stroke="${color}" stroke-width="3"/><path d="m60 96 4 5-4 5-4-5z" fill="${color}"/>`,
        piercing: `<circle cx="85" cy="65" r="2.5" fill="${color}"/><circle cx="85" cy="71" r="2" fill="none" stroke="${color}" stroke-width="1.5"/>`,
        badge: `<path d="m60 88 8 4 8-4v15l-8-4-8 4z" fill="${color}"/><circle cx="68" cy="94" r="2" fill="#ffffff"/>`
    };
    return accessories[style] || '';
}

export function renderProfileAvatar(config, achievementPart = null) {
    const avatar = normalizeProfileAvatarConfig(config);
    const skin = avatar.skinTone;
    const hair = avatar.hairColor;
    const eyebrows = avatar.eyebrowColor;
    const eyes = avatar.eyeColor;
    const facialHair = avatar.facialHairColor;
    const outfit = avatar.outfitColor;
    const accessory = avatar.accessoryColor;
    const background = avatar.backgroundColor;
    const nose = avatar.noseColor;
    const mouth = avatar.mouthColor;
    const hairBehind = renderHairBehind(avatar.hairstyle, hair);
    const hairstyleMarkup = renderHair(avatar.hairstyle, hair);
    const clothingMarkup = renderClothing(avatar.clothingStyle, outfit);
    const facialHairMarkup = renderFacialHair(avatar.facialHair, facialHair);
    const accessoryMarkup = renderAccessory(avatar.accessory, accessory);
    const achievementPartMarkup = renderAchievementArtPaths(achievementPart);
    const noseMarkup = {
        soft: `<path d="M60 58l-2 8h4" fill="none" stroke="${nose}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
        button: `<path d="M57 64q3 3 6 0" fill="none" stroke="${nose}" stroke-width="2.2" stroke-linecap="round"/>`,
        long: `<path d="M60 55v11l-3 2h6" fill="none" stroke="${nose}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
        wide: `<path d="M60 58l-4 7q4 4 8 0z" fill="${nose}" fill-opacity=".7"/>`,
        none: ''
    }[avatar.noseStyle];
    const mouthMarkup = {
        smile: `<path d="M54 71c3 3 9 3 12 0" fill="none" stroke="${mouth}" stroke-width="2.2" stroke-linecap="round"/>`,
        grin: `<path d="M52 70q8 11 16 0z" fill="${mouth}"/><path d="M55 73h10" stroke="#ffffff" stroke-width="1.5"/>`,
        neutral: `<path d="M54 72h12" fill="none" stroke="${mouth}" stroke-width="2.2" stroke-linecap="round"/>`,
        frown: `<path d="M54 74c3-3 9-3 12 0" fill="none" stroke="${mouth}" stroke-width="2.2" stroke-linecap="round"/>`,
        open: `<ellipse cx="60" cy="73" rx="4" ry="5" fill="${mouth}"/>`,
        laugh: `<path d="M52 69q8 13 16 0l-2 7q-6 5-12 0z" fill="${mouth}"/><path d="M54 72h12" stroke="#ffffff" stroke-width="1.4"/>`,
        pout: `<path d="M55 72q5-4 10 0-5 5-10 0z" fill="${mouth}"/>`
    }[avatar.mouthStyle];

    return `<svg class="profile-avatar-art" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" role="img" aria-label="Personalisierter Avatar" focusable="false"><circle cx="60" cy="60" r="60" fill="${background}"/>${clothingMarkup}<path d="M50 76h20v19H50z" fill="${skin}"/>${hairBehind}<ellipse cx="34" cy="57" rx="6" ry="9" fill="${skin}"/><ellipse cx="86" cy="57" rx="6" ry="9" fill="${skin}"/>${renderFace(avatar.faceShape, skin)}${hairstyleMarkup}${renderEyebrows(avatar.eyebrowStyle, eyebrows)}${renderEyes(avatar.eyeStyle, eyes)}${noseMarkup}${facialHairMarkup}${mouthMarkup}${accessoryMarkup}${achievementPartMarkup}</svg>`;
}