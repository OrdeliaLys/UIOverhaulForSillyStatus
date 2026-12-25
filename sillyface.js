// Silly's portrait: drawn in code (no image files), coloured by the accent,
// with a face for each mood. Every element is coloured through the classes in
// silly.css, so she follows the theme.

export const MOODS = ['idle', 'smug', 'happy', 'laugh', 'think', 'deadpan', 'shock', 'soft', 'wink', 'pout', 'flustered'];

const EYE = (cx) => `
    <ellipse class="sif-white" cx="${cx}" cy="112" rx="13.5" ry="16"/>
    <g class="sif-look">
        <ellipse class="sif-iris" cx="${cx}" cy="113" rx="10.5" ry="13.5"/>
        <ellipse class="sif-iris2" cx="${cx}" cy="118" rx="7.5" ry="7.5"/>
        <circle class="sif-ring" cx="${cx}" cy="113" r="6"/>
        <circle class="sif-pupil" cx="${cx}" cy="113" r="3"/>
        <ellipse class="sif-shine" cx="${cx + 4}" cy="105" rx="3.6" ry="4.6"/>
        <circle class="sif-shine" cx="${cx - 4.5}" cy="121" r="1.8"/>
    </g>`;
// upper lash with a flick on the outer side (side: -1 left eye, 1 right eye)
const LASH = (cx, side, y = 98) => `<path class="sif-lash" d="M${cx - side * 13} ${y + 7} Q${cx - side * 4} ${y - 4} ${cx + side * 12} ${y + 5} l${side * 6} ${-1} l${side * -3} 5"/>`;
const BROW = (d) => `<path class="sif-brow" d="${d}"/>`;

const L = 76;
const R = 124;

const EYES = {
    open: `<g class="sif-eyes">${EYE(L)}${EYE(R)}</g>${LASH(L, -1)}${LASH(R, 1)}`,
    // heavy lids: skin over the top of the eye, lash lower down
    half: `<g class="sif-eyes">${EYE(L)}${EYE(R)}</g>
        <path class="sif-skin" d="M58 92h36v16.500q-18 -3 -36 0z"/><path class="sif-skin" d="M106 92h36v16.500q-18 -3 -36 0z"/>
        <path class="sif-lash" d="M91 108.500 Q76 104.500 61 108 l-6 -1.500 l3.500 4.500"/>
        <path class="sif-lash" d="M109 108.500 Q124 104.500 139 108 l6 -1.500 l-3.500 4.500"/>`,
    closed: `<path class="sif-line" d="M62 116 Q76 102 90 116"/><path class="sif-line" d="M110 116 Q124 102 138 116"/>`,
    tight: `<path class="sif-line" d="M64 104 L87 113 L64 121"/><path class="sif-line" d="M136 104 L113 113 L136 121"/>`,
    // one eye open, one shut
    wink: `<g class="sif-eyes">${EYE(L)}</g>${LASH(L, -1)}<path class="sif-line" d="M110 111 Q124 121 138 110"/><path class="sif-line" d="M137 111 l6 3"/>`,
    // looking off to the side
    away: `<g class="sif-eyes sif-away">${EYE(L)}${EYE(R)}</g>${LASH(L, -1)}${LASH(R, 1)}`,
    // loading: she's looking something up
    load: `<g class="sif-load"><circle class="sif-white" cx="${L}" cy="112" r="14.500"/><circle class="sif-white" cx="${R}" cy="112" r="14.500"/>
        <circle class="sif-spin" cx="${L}" cy="112" r="8.500"/><circle class="sif-spin" cx="${R}" cy="112" r="8.500"/></g>${LASH(L, -1, 96)}${LASH(R, 1, 96)}`,
    wide: `<ellipse class="sif-white" cx="${L}" cy="111" rx="15" ry="18"/><ellipse class="sif-white" cx="${R}" cy="111" rx="15" ry="18"/>
        <circle class="sif-iris" cx="${L}" cy="111" r="6.500"/><circle class="sif-iris" cx="${R}" cy="111" r="6.500"/>
        <circle class="sif-shine" cx="${L + 2}" cy="108.500" r="2.200"/><circle class="sif-shine" cx="${R + 2}" cy="108.500" r="2.200"/>${LASH(L, -1, 93)}${LASH(R, 1, 93)}`,
};

const MOUTHS = {
    small: '<path class="sif-mouth" d="M93 141 Q100 146 107 141"/>',
    smirk: '<path class="sif-mouth" d="M90 142 Q102 147 113 136.500"/><path class="sif-mouth sif-thin" d="M112 134 l3.500 3"/>',
    grin: '<path class="sif-open" d="M87 137 Q100 141 113 137 Q111 152 100 152 Q89 152 87 137z"/><path class="sif-tooth" d="M89.500 138.400 Q100 141.500 110.500 138.400 l-0.600 3 Q100 144.500 90.200 141.400z"/><path class="sif-tooth" d="M106.500 141 l3 -0.900 l-1.200 5z"/>',
    flat: '<path class="sif-mouth" d="M92 143 H108"/>',
    oh: '<ellipse class="sif-open" cx="100" cy="145" rx="5" ry="6.500"/>',
    pout: '<path class="sif-mouth" d="M93 145 Q100 138.500 107 145"/><path class="sif-mouth sif-thin" d="M97 150.500 h6"/>',
    wobble: '<path class="sif-mouth" d="M91 143 q3 -3.500 6 0 t6 0 t6 0"/>',
};

const FACES = {
    idle: [EYES.open, MOUTHS.small, 'M63 88 Q75 81 88 86', 'M112 86 Q125 81 137 88'],
    smug: [EYES.half, MOUTHS.smirk, 'M63 91 Q75 88 88 92', 'M112 85 Q126 76 138 83'],
    happy: [EYES.open, MOUTHS.grin, 'M63 86 Q75 78 88 84', 'M112 84 Q125 78 137 86'],
    laugh: [EYES.closed, MOUTHS.grin, 'M63 89 Q75 82 88 88', 'M112 88 Q125 82 137 89'],
    think: [EYES.load, MOUTHS.flat, 'M63 87 Q75 80 88 86', 'M112 86 Q125 80 137 87'],
    deadpan: [EYES.half, MOUTHS.flat, 'M63 93 H88', 'M112 93 H137'],
    shock: [EYES.wide, MOUTHS.oh, 'M62 82 Q74 74 87 80', 'M113 80 Q126 74 138 82'],
    soft: [EYES.closed, MOUTHS.small, 'M64 87 Q76 83 88 90', 'M112 90 Q124 83 136 87'],
    wink: [EYES.wink, MOUTHS.grin, 'M63 85 Q75 76 88 83', 'M112 90 Q125 85 137 90'],
    pout: [EYES.away, MOUTHS.pout, 'M63 86 Q76 87 89 93', 'M111 93 Q124 87 137 86', 1],
    flustered: [EYES.away, MOUTHS.wobble, 'M64 88 Q75 80 87 80', 'M113 80 Q125 80 136 88', 2],
};

// close: just the head, for small round pictures
export function sillyFace(mood = 'idle', { close = false } = {}) {
    const m = MOODS.includes(mood) ? mood : 'idle';
    const [eyes, mouth, bl, br, hot = 0] = FACES[m];
    return `<svg class="sif sif-${m}" viewBox="${close ? '30 22 140 140' : '0 0 200 200'}" aria-hidden="true" focusable="false">
        <g class="sif-tails">
            <path class="sif-hair-d" d="M40 92 C12 92 4 124 10 152 C13 170 8 184 0 196 C22 196 38 184 40 160 C41 146 36 132 48 116z"/>
            <path class="sif-streak" d="M30 100 C16 112 16 136 20 154 C22 168 18 180 12 190"/>
        </g>
        <path class="sif-hair-d" d="M100 20 C58 20 38 52 40 96 C40 122 42 142 38 160 C48 162 54 158 58 153 C60 162 66 168 74 169 C78 166 80 162 82 157 H120 C121 164 125 170 134 171 C139 167 141 162 142 156 C148 164 158 168 170 165 C163 152 160 122 160 96 C162 52 142 20 100 20z"/>
        <g class="sif-body">
            <path class="sif-metal" d="M88 152 h24 v24 h-24z"/>
            <path class="sif-seam" d="M88 160 h24 M88 166 h24"/>
            <path class="sif-vest" d="M38 200 C40 184 58 177 80 173 L100 188 L120 173 C142 177 160 184 162 200z"/>
            <path class="sif-shirt" d="M84 171 L100 200 L116 171 L108 168 H92z"/>
            <path class="sif-collar" d="M83 169 L98 180 L88 188 L75 175z"/><path class="sif-collar" d="M117 169 L102 180 L112 188 L125 175z"/>
            <path class="sif-bow" d="M100 183 L84 175.500 Q82 183 84 191z M100 183 L116 175.500 Q118 183 116 191z"/><circle class="sif-knot" cx="100" cy="183" r="4"/>
        </g>
        <path class="sif-skin" d="M54 88 C54 58 146 58 146 88 C147 122 138 142 118 154 Q100 164 82 154 C62 142 53 122 54 88z"/>
        <path class="sif-shade" d="M54 88 C54 58 146 58 146 88 L145 96 Q100 74 55 96z"/>
        <path class="sif-seam" d="M71 131 L74 147 M129 131 L126 147"/>
        <rect class="sif-blush" x="59" y="129" width="4" height="7" rx="2"/><rect class="sif-blush" x="65.500" y="129" width="4" height="7" rx="2"/>
        <rect class="sif-blush" x="130.500" y="129" width="4" height="7" rx="2"/><rect class="sif-blush" x="137" y="129" width="4" height="7" rx="2"/>
        ${hot ? `<ellipse class="sif-hot" cx="70" cy="131" rx="${10 + hot * 2}" ry="${5 + hot * 1.5}"/><ellipse class="sif-hot" cx="130" cy="131" rx="${10 + hot * 2}" ry="${5 + hot * 1.5}"/>` : ''}
        ${eyes}
        ${mouth}
        <path class="sif-hair" d="M100 22 C60 20 40 50 43 92 C44 112 47 126 53 138 C54 122 53 110 57 99 C62 92 70 80 73 66 C76 78 74 86 71 94 C88 88 97 76 101 62 C104 76 114 86 131 92 C127 84 126 76 127 66 C131 80 138 92 143 99 C147 110 146 122 147 138 C153 126 156 112 157 92 C160 50 140 20 100 22z"/>
        <path class="sif-gloss" d="M60 56 Q70 40 88 36 M96 34.500 l6 -0.500"/>
        ${BROW(bl)}${BROW(br)}
        <g class="sif-hubs">
            <rect class="sif-fin" x="24" y="56" width="7" height="30" rx="3.500" transform="rotate(-14 27 71)"/>
            <rect class="sif-fin" x="169" y="56" width="7" height="30" rx="3.500" transform="rotate(14 173 71)"/>
            <circle class="sif-metal" cx="42" cy="98" r="16"/><circle class="sif-metal" cx="158" cy="98" r="16"/>
            <circle class="sif-hubring" cx="42" cy="98" r="9.500"/><circle class="sif-hubring" cx="158" cy="98" r="9.500"/>
            <circle class="sif-led" cx="42" cy="98" r="4"/><circle class="sif-led" cx="158" cy="98" r="4"/>
        </g>
        <g class="sif-antenna"><path class="sif-wire" d="M101 24 C99 12 108 6 117 9"/><circle class="sif-led sif-bulb" cx="120" cy="10" r="5.500"/></g>
        <g class="sif-mug" transform="rotate(16 132 48)">
            <path class="sif-handle" d="M141 45 h4 q4 0 4 4.500 t-4 4.500 h-4"/>
            <rect class="sif-beer" x="123" y="41" width="18" height="18" rx="3"/>
            <path class="sif-seam" d="M129 47 v8 M135 47 v8"/>
            <path class="sif-foam" d="M121 43 q-1 -6 5 -6 q2 -4 6 -2 q5 -3 7 2 q5 1 4 6 q-2 3 -5 1 q-2 4 -5 1 q-3 2 -5 0 q-5 1 -7 -2z"/>
        </g>
    </svg>`;
}
