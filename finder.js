// Find new cards: searches Chub for cards that match what you like, plus a
// few wildcards from outside your usual tags, and downloads the ones you pick
// through SillyTavern's own link import. Chub's tags come along, matched to
// the spelling of tags you already have.

import { cut, askRaw, stripThinking, BLUNT } from './ai.js';

const API = 'https://api.chub.ai/search';
const PER = 12;

// Broad Chub tags to pull wildcards from.
const WILD = ['Horror', 'Sci-Fi', 'Comedy', 'Monster Girl', 'Fantasy', 'Yandere', 'Adventure', 'Mystery', 'Romance', 'Villain',
    'Superhero', 'Cyberpunk', 'Western', 'Historical', 'Post-Apocalyptic', 'Demon', 'Vampire', 'Elf', 'Ghost', 'Knight', 'Pirate',
    'Witch', 'Robot', 'Tsundere', 'Kuudere', 'Dominant', 'Submissive', 'Slice of Life', 'Drama', 'Dark', 'Wholesome', 'Rivals',
    'Military', 'Royalty', 'Assistant', 'Game', 'Anime', 'Mafia', 'Office', 'School', 'Dragon', 'Angel', 'Alien', 'Android'];

// Chub tags that say nothing about the character.
const NOISE = /^(nsfw|sfw|nsfl|english|roleplay|rp|oc|original character|scenario|character|female|male|chub|ai|bot|card|tavern|sillytavern|cai|c\.ai)$/i;

const shuffle = (list) => {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
};

function plain(text, n) {
    return cut(String(text ?? '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[*_#>`~]/g, '')
        .replace(/\s+/g, ' ')
        .trim(), n);
}

// ---------- exclusions ----------

const DEFAULT_EXCLUDE = ['Raceplay'];
const squash = (t) => String(t ?? '').toLowerCase().replace(/[\s_\-]+/g, '');
const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A tag matches when it's the same word ignoring spaces and dashes; in the
// name, tagline and blurb it has to appear as a whole word (so "rape" doesn't
// catch "grape").
function blockedBy(node, terms) {
    const topics = (node.topics ?? []).map(squash);
    const text = `${node.name ?? ''} ${node.tagline ?? ''} ${plain(node.description, 3000)}`.toLowerCase();
    for (const term of terms) {
        const k = squash(term);
        if (!k) continue;
        if (topics.includes(k)) return term;
        // any spacing or dashes between the letters: raceplay, race play, race-play
        const loose = [...k].map(escRe).join('[\\s_\\-]?');
        if (new RegExp(`\\b${loose}\\b`, 'i').test(text)) return term;
    }
    return null;
}

// ---------- quality ----------
// A quick grade from what the search gives (size, blurb, tags, and how people
// use the card), and a rough "how AI-written does this read" score from the
// text. Opening a card fetches its full definition and checks the real text.

const SLOP = [
    /\btestament to\b/, /\btapestr(y|ies)\b/, /\bdelv(e|es|ing)\b/, /\bministrations\b/, /\bshivers? (down|up|ran|run)\b/, /\bbarely above a whisper\b/,
    /\bpalpable\b/, /\bunspoken\b/, /\bintricate(ly)?\b/, /\bcamaraderie\b/, /\bmischie(f|vous)/, /\ba mix(ture)? of\b/, /\bsends? shivers\b/,
    /\bnavigat(e|es|ing) the\b/, /\bfiercely (loyal|independent|protective)\b/, /\bheart of gold\b/, /\bhidden depths\b/, /\bunwavering\b/,
    /\bresilien(t|ce)\b/, /\ba hint of\b/, /\bvibrant\b/, /\bembark(s|ing)?\b/, /\brealm of\b/, /\bin a world where\b/, /\bonly time will tell\b/,
    /\bthe air (is|was) thick\b/, /\bsmirk(s|ed|ing)?\b/, /\bdespite (her|his|their) (tough|cold|stern|icy)\b/, /\bmultifaceted\b/,
    /\bnuanced?\b/, /\btestament\b/, /\bbeacon of\b/, /\bthe weight of\b/, /\bsomething (darker|more)\b/, /\ba dance of\b/, /\bdance between\b/,
    /\b(elara|lyra|seraphina|kael|aria|thorne|vex|zephyr|nyx)\b/, /\beyes (sparkl|gleam|glint)\w*\b/, /\bjust as\b.*\bso too\b/,
    /\bnot just\b.{1,40}\bbut\b/, /\bwhether it'?s\b/, /\bevery fiber of\b/, /\bbreath (she|he|they) didn'?t know\b/,
];

function aiScore(text) {
    const t = String(text ?? '').toLowerCase();
    const words = t.split(/\s+/).filter(Boolean).length;
    if (words < 60) return null;
    let hits = 0;
    for (const re of SLOP) hits += (t.match(new RegExp(re.source, 'g')) ?? []).length;
    const dashes = (t.match(/—/g) ?? []).length;
    const per1k = (hits * 1000) / words;
    const dashRate = (dashes * 100) / words;
    return Math.max(0, Math.min(100, Math.round(per1k * 9 + Math.max(0, dashRate - 0.4) * 22)));
}

const aiLabel = (n) => n === null || n === undefined ? '' : n < 25 ? 'Reads hand-written' : n < 55 ? 'Some AI phrasing' : 'Reads AI-written';
const num = (...xs) => {
    for (const x of xs) if (Number.isFinite(Number(x)) && x !== null && x !== '') return Number(x);
    return null;
};

function quickGrade(node) {
    let pts = 0;
    const notes = [];
    const tok = num(node.nTokens, node.n_tokens);
    if (tok !== null) {
        if (tok < 250) { pts -= 2; notes.push(['bad', `Very short (${tok} tokens)`]); }
        else if (tok < 600) notes.push(['meh', `Short (${tok} tokens)`]);
        else if (tok <= 3500) { pts += 2; notes.push(['good', `Solid size (${tok} tokens)`]); }
        else if (tok <= 6000) { pts += 1; notes.push(['meh', `Long (${tok} tokens)`]); }
        else { pts -= 1; notes.push(['bad', `Bloated (${tok} tokens)`]); }
    }
    if (String(node.tagline ?? '').trim().length > 20) pts += 1;
    else { pts -= 1; notes.push(['bad', 'No real tagline']); }
    if (plain(node.description, 2000).length > 150) pts += 1;
    if ((node.topics ?? []).filter(t => !NOISE.test(t)).length >= 3) pts += 1;
    const chats = num(node.nChats, node.n_chats, node.chats);
    const msgs = num(node.nMessages, node.n_messages, node.messages);
    const stars = num(node.starCount, node.n_favorites, node.favorites);
    if (chats !== null && msgs !== null && chats >= 20) {
        const depth = msgs / chats;
        if (depth >= 30) { pts += 2; notes.push(['good', `People stick with it (~${Math.round(depth)} messages a chat)`]); }
        else if (depth >= 12) { pts += 1; notes.push(['good', `Decent chats (~${Math.round(depth)} messages each)`]); }
        else if (depth < 5) { pts -= 1; notes.push(['bad', `People drop it fast (~${Math.round(depth)} messages a chat)`]); }
    }
    if (stars !== null && stars >= 300) { pts += 1; notes.push(['good', `${stars.toLocaleString()} favourites`]); }
    const rating = num(node.rating);
    const ratings = num(node.ratingCount, node.n_ratings);
    if (rating !== null && ratings !== null && ratings >= 5) {
        if (rating >= 4.3) { pts += 1; notes.push(['good', `Rated ${rating.toFixed(1)}`]); }
        else if (rating < 3) { pts -= 1; notes.push(['bad', `Rated ${rating.toFixed(1)}`]); }
    }
    const grade = pts >= 6 ? 'A' : pts >= 4 ? 'B' : pts >= 2 ? 'C' : 'D';
    const ai = aiScore(`${node.tagline ?? ''} ${plain(node.description, 4000)}`);
    return { grade, notes, ai };
}

// The full definition, once a card is opened.
function deepGrade(node, def) {
    const desc = String(def.personality ?? '');
    const first = String(def.first_message ?? '');
    const all = [desc, def.scenario, first, def.example_dialogs, def.tavern_personality].map(x => String(x ?? '')).join('\n');
    const tok = Math.round(all.length / 4);
    const notes = [];
    let pts = 0;
    if (tok < 300) { pts -= 2; notes.push(['bad', `Thin definition (~${tok} tokens)`]); }
    else if (tok <= 3500) { pts += 2; notes.push(['good', `Definition ~${tok} tokens`]); }
    else if (tok <= 6000) { pts += 1; notes.push(['meh', `Long definition (~${tok} tokens)`]); }
    else { pts -= 1; notes.push(['bad', `Bloated definition (~${tok} tokens)`]); }
    const fw = first.split(/\s+/).filter(Boolean).length;
    if (fw < 40) { pts -= 1; notes.push(['bad', 'Barely-there first message']); }
    else if (fw > 700) { pts -= 1; notes.push(['meh', `Very long first message (${fw} words)`]); }
    else { pts += 1; notes.push(['good', `First message ${fw} words`]); }
    if (/\{\{user\}\}\s+(says|said|asks|nods|walks|feels|thinks)\b/i.test(first)) { pts -= 1; notes.push(['bad', 'First message acts for you']); }
    const alts = (def.alternate_greetings ?? []).length;
    if (alts) { pts += 1; notes.push(['good', `${alts} alternate greeting${alts > 1 ? 's' : ''}`]); }
    if (String(def.example_dialogs ?? '').trim().length > 80) { pts += 1; notes.push(['good', 'Has example dialogue']); }
    const lore = Object.keys(def.embedded_lorebook?.entries ?? {}).length;
    if (lore) notes.push(['good', `Built-in lorebook (${lore} entries)`]);
    const quick = quickGrade(node);
    const usage = quick.notes.filter(([, t]) => /stick|drop|Decent|favourites|Rated/.test(t));
    for (const u of usage) { pts += u[0] === 'good' ? 1 : -1; notes.push(u); }
    const ai = aiScore(`${desc}\n${first}`);
    if (ai !== null && ai >= 70) { pts -= 1; notes.push(['bad', 'Stock AI phrasing all through']); }
    const grade = pts >= 5 ? 'A' : pts >= 3 ? 'B' : pts >= 1 ? 'C' : 'D';
    return { grade, notes, ai, deep: true };
}

export function createFinder(h) {
    // h: { ctx, settings, save, escapeHtml, likeCount, tagNamesOf, openProfile(index)? , refresh() }
    const esc = h.escapeHtml;
    let root = null;
    const st = {
        loaded: false, busy: false, error: '', results: [], page: 1,
        taste: [], wild: [], off: new Set(), query: '',
        getting: new Set(), open: null, hidden: 0, hiddenWhy: new Map(),
        defs: new Map(), reviews: new Map(), checking: new Set(), excludeInput: '', showExclude: false,
    };

    const s = () => h.settings();
    const imported = () => (s().chubImported ??= {});

    // ---------- what you like ----------

    function usualTags() {
        const c = h.ctx();
        const score = new Map();
        const add = (t, n) => score.set(t, (score.get(t) ?? 0) + n);
        const chars = (c.characters ?? []).filter(ch => ch?.avatar);
        for (const ch of chars) {
            const likes = h.likeCount(ch.avatar);
            if (likes) for (const t of h.tagNamesOf(ch.avatar)) add(t, likes * 2);
        }
        for (const ch of chars.filter(x => Number(x.date_last_chat)).sort((a, b) => b.date_last_chat - a.date_last_chat).slice(0, 15)) {
            for (const t of h.tagNamesOf(ch.avatar)) add(t, 1);
        }
        return [...score.entries()].filter(([t]) => !NOISE.test(t)).sort((a, b) => b[1] - a[1]).map(([t]) => t);
    }

    function pickTags() {
        const usual = usualTags();
        st.taste = usual.slice(0, 6);
        const known = new Set(usual.map(t => t.toLowerCase()));
        st.wild = shuffle(WILD.filter(t => !known.has(t.toLowerCase()))).slice(0, 3);
        st.off = new Set();
    }

    // ---------- Chub ----------

    async function search(params) {
        const q = new URLSearchParams({
            search: '', first: String(PER), page: '1', sort: 'download_count', asc: 'false', include_forks: 'false',
            nsfw: String(s().finderNsfw !== false), nsfl: 'false', nsfw_only: 'false', min_tokens: '200',
            ...(excludes().length ? { exclude_tags: excludes().join(',') } : {}),
            ...params,
        });
        const url = `${API}?${q}`;
        let res;
        try {
            res = await fetch(url, { headers: { Accept: 'application/json' } });
        } catch {
            // Blocked by the browser: try SillyTavern's own proxy, if it's on.
            try {
                res = await fetch(`/proxy/${url}`, { headers: { Accept: 'application/json' } });
            } catch {
                res = null;
            }
            if (!res?.ok) throw new Error('Your browser couldn\'t reach Chub. If Chub opens fine in a tab, turn on enableCorsProxy: true in SillyTavern\'s config.yaml, restart it, and try again.');
        }
        if (!res.ok) throw new Error(`Chub answered ${res.status}.`);
        const json = await res.json();
        return json?.data?.nodes ?? json?.nodes ?? [];
    }

    const excludes = () => (s().finderExclude ??= [...DEFAULT_EXCLUDE]);
    const GRADES = { A: 4, B: 3, C: 2, D: 1 };

    function gradeOf(node) {
        const d = st.defs.get(node.fullPath);
        return d ?? (node._q ??= quickGrade(node));
    }

    function passes(node) {
        if (st.open === node.fullPath) return null;
        const min = s().finderMinGrade ?? '';
        const g = gradeOf(node);
        if (min && GRADES[g.grade] < GRADES[min]) return 'grade';
        if (s().finderHideAi && (g.ai ?? 0) >= 55) return 'ai';
        return null;
    }

    function haveIt(node) {
        if (imported()[node.fullPath]) return true;
        const names = new Set((h.ctx().characters ?? []).map(ch => String(ch?.name ?? '').trim().toLowerCase()));
        return names.has(String(node.name ?? '').trim().toLowerCase());
    }

    async function load(more = false) {
        if (st.busy) return;
        st.busy = true;
        st.error = '';
        if (!more) {
            st.results = [];
            st.page = 1;
            st.hidden = 0;
            st.hiddenWhy = new Map();
        } else {
            st.page += 1;
        }
        render();
        const taste = st.taste.filter(t => !st.off.has(t));
        const wild = st.wild.filter(t => !st.off.has(t));
        const jobs = [];
        const page = String(st.page);
        if (st.query.trim()) {
            jobs.push(['search', { search: st.query.trim(), page }]);
        } else {
            // pairs of your top tags, so results match more than one thing you like
            for (let i = 0; i < Math.min(taste.length, 3); i++) {
                const pair = [taste[i], taste[(i + 1) % taste.length]].filter((t, n, a) => a.indexOf(t) === n);
                jobs.push(['taste', { tags: pair.join(','), page }]);
            }
            if (taste.length > 3) jobs.push(['taste', { tags: taste.slice(3).join(','), inclusive_or: 'true', page, sort: 'star_count' }]);
            if (!taste.length) jobs.push(['taste', { page, sort: 'star_count' }]);
            for (const t of wild) jobs.push(['wild', { tags: t, page: String(st.page + Math.floor(Math.random() * 3)) }]);
        }
        const seen = new Set(st.results.map(r => r.fullPath));
        const found = await Promise.allSettled(jobs.map(([, p]) => search(p)));
        const lists = { taste: [], wild: [], search: [] };
        let firstError = '';
        found.forEach((r, i) => {
            const kind = jobs[i][0];
            if (r.status === 'rejected') {
                firstError ||= String(r.reason?.message ?? r.reason);
                return;
            }
            for (const node of r.value) {
                if (!node?.fullPath || seen.has(node.fullPath) || haveIt(node)) continue;
                seen.add(node.fullPath);
                const why = blockedBy(node, excludes());
                if (why) {
                    st.hidden += 1;
                    st.hiddenWhy.set(why, (st.hiddenWhy.get(why) ?? 0) + 1);
                    continue;
                }
                lists[kind].push({ ...node, kind, why: kind === 'wild' ? jobs[i][1].tags : '' });
            }
        });
        // your taste first, with a wildcard every few cards
        const taste2 = [...lists.search, ...lists.taste];
        const wild2 = shuffle(lists.wild);
        const mixed = [];
        while (taste2.length || wild2.length) {
            mixed.push(...taste2.splice(0, 3));
            if (wild2.length) mixed.push(wild2.shift());
            if (!taste2.length) mixed.push(...wild2.splice(0));
        }
        st.results.push(...mixed.slice(0, 30));
        if (!mixed.length) st.error = firstError || (more ? 'No more new cards for these tags.' : 'Nothing new found. Try other tags or a search.');
        st.busy = false;
        st.loaded = true;
        render();
    }

    // ---------- downloading ----------

    function tagSpelling(topic) {
        const lib = (h.ctx().tags ?? []).map(t => t.name).filter(Boolean);
        return lib.find(n => n.toLowerCase() === topic.toLowerCase())
            ?? topic.replace(/[|{}"\\<>#]/g, '').trim().replace(/\b\w/g, m => m.toUpperCase());
    }

    async function get(fullPath) {
        const node = st.results.find(r => r.fullPath === fullPath);
        if (!node || st.getting.has(fullPath) || imported()[fullPath]) return;
        st.getting.add(fullPath);
        node.error = '';
        render();
        const c = h.ctx();
        try {
            const res = await fetch('/api/content/importURL', {
                method: 'POST',
                headers: c.getRequestHeaders(),
                body: JSON.stringify({ url: `https://chub.ai/characters/${fullPath}` }),
            });
            if (!res.ok) throw new Error(`SillyTavern couldn't download it (${res.status}).`);
            const blob = await res.blob();
            const name = (res.headers.get('Content-Disposition') ?? '').split('filename=')[1]?.replace(/"/g, '') || `${node.name}.png`;
            const ext = (/\.(\w+)$/.exec(name)?.[1] ?? 'png').toLowerCase();
            const form = new FormData();
            form.append('avatar', new File([blob], name, { type: blob.type }));
            form.append('file_type', ext);
            form.append('user_name', c.name1 ?? 'User');
            const imp = await fetch('/api/characters/import', {
                method: 'POST',
                body: form,
                headers: c.getRequestHeaders({ omitContentType: true }),
                cache: 'no-cache',
            });
            const data = imp.ok ? await imp.json() : null;
            if (!data?.file_name || data.error) throw new Error('SillyTavern couldn\'t read the card.');
            const avatar = `${data.file_name}.png`;
            imported()[fullPath] = avatar;
            h.save();
            await c.getCharacters?.();
            const topics = (node.topics ?? []).filter(t => t && !NOISE.test(t)).slice(0, 6);
            for (const t of topics) {
                try { await c.executeSlashCommandsWithOptions(`/tag-add name=${JSON.stringify(avatar)} ${JSON.stringify(tagSpelling(t))}`); } catch { /* keep going */ }
            }
            h.refresh?.();
        } catch (err) {
            node.error = String(err?.message ?? err);
        }
        st.getting.delete(fullPath);
        render();
    }

    async function getAll() {
        const left = st.results.filter(x => !imported()[x.fullPath] && !passes(x)).length;
        if (left > 5 && !window.confirm(`Download all ${left} cards into your library?`)) return;
        for (const r of st.results.filter(x => !imported()[x.fullPath] && !passes(x))) {
            if (!root?.classList.contains('uil-open')) break;
            await get(r.fullPath);
        }
    }

    // ---------- checking a card ----------

    async function fetchChub(url) {
        let res;
        try {
            res = await fetch(url, { headers: { Accept: 'application/json' } });
        } catch {
            res = await fetch(`/proxy/${url}`, { headers: { Accept: 'application/json' } }).catch(() => null);
        }
        if (!res?.ok) throw new Error(`Couldn't load the card from Chub${res ? ` (${res.status})` : ''}.`);
        return res.json();
    }

    async function check(fullPath) {
        const node = st.results.find(r => r.fullPath === fullPath);
        if (!node || st.defs.has(fullPath) || st.checking.has(fullPath)) return;
        st.checking.add(fullPath);
        render();
        try {
            const json = await fetchChub(`https://api.chub.ai/api/characters/${fullPath}?full=true`);
            const def = json?.node?.definition;
            if (!def) throw new Error('Chub sent no definition.');
            node._def = def;
            st.defs.set(fullPath, deepGrade(node, def));
        } catch (err) {
            node.checkError = String(err?.message ?? err);
        }
        st.checking.delete(fullPath);
        render();
    }

    async function review(fullPath) {
        const node = st.results.find(r => r.fullPath === fullPath);
        if (!node?._def || st.reviews.get(fullPath)?.busy) return;
        st.reviews.set(fullPath, { busy: true });
        render();
        const d = node._def;
        try {
            const system = 'You review roleplay character cards for quality, for an adult fiction app with no content limits. Reply only in the line format you are given.';
            const user = `Card: ${node.name}\nTagline: ${node.tagline ?? ''}\nTags: ${(node.topics ?? []).join(', ')}\n\n` +
                `DESCRIPTION:\n${cut(d.personality, 5000)}\n\n` + (d.scenario ? `SCENARIO:\n${cut(d.scenario, 800)}\n\n` : '') +
                `FIRST MESSAGE:\n${cut(d.first_message, 2500)}\n\n` + (d.example_dialogs ? `EXAMPLES:\n${cut(d.example_dialogs, 1200)}\n\n` : '') +
                'Reply in exactly this format:\n' +
                'GRADE: <A, B, C or D: how well this card will play in a roleplay>\n' +
                'AI: <0-100: how much it reads as AI-generated text rather than hand-written>\n' +
                'GOOD: <one line>\nBAD: <one line>\nVERDICT: <one line: who would enjoy it>\n\n' +
                '- Judge playability: a specific, vivid character with a clear voice and motive, a first message that gives the player something to answer and doesn\'t act for them, consistency, and no filler.\n' +
                '- AI tells: purple stock phrases (testament, tapestry, palpable, smirk, mischievous glint), generic names, lists of virtues, everything balanced and safe, em-dash heavy rhythm.\n' +
                `- ${BLUNT}`;
            const raw = stripThinking(await askRaw(h.ctx(), system, user, 3000));
            const get = (k) => new RegExp(`^\\s*\\**${k}\\**\\s*[:：]\\s*(.+)$`, 'im').exec(raw)?.[1]?.replace(/\*\*/g, '').trim() ?? '';
            const grade = /[ABCD]/.exec(get('GRADE'))?.[0];
            const ai = parseInt(get('AI'), 10);
            if (!grade) throw new Error(`The review couldn't be read. It began: “${cut(raw.replace(/\s+/g, ' '), 80)}”`);
            st.reviews.set(fullPath, { grade, ai: Number.isFinite(ai) ? Math.max(0, Math.min(100, ai)) : null, good: get('GOOD'), bad: get('BAD'), verdict: get('VERDICT') });
        } catch (err) {
            st.reviews.set(fullPath, { error: String(err?.message ?? err) });
        }
        render();
    }

    function addExclude() {
        const terms = st.excludeInput.split(',').map(t => t.trim()).filter(Boolean);
        if (!terms.length) return;
        const list = excludes();
        for (const t of terms) if (!list.some(x => squash(x) === squash(t))) list.push(t);
        st.excludeInput = '';
        h.save();
        // drop what's already on screen
        const before = st.results.length;
        st.results = st.results.filter(r => {
            const why = blockedBy(r, list);
            if (why) st.hiddenWhy.set(why, (st.hiddenWhy.get(why) ?? 0) + 1);
            return !why;
        });
        st.hidden += before - st.results.length;
        render();
    }

    // ---------- view ----------

    function ensure() {
        if (root) return root;
        root = document.createElement('div');
        root.id = 'uif-root';
        root.addEventListener('click', onClick);
        root.addEventListener('input', (e) => {
            if (e.target.matches('[data-fq]')) st.query = e.target.value;
            if (e.target.matches('[data-fex]')) st.excludeInput = e.target.value;
        });
        root.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            if (e.target.matches('[data-fq]')) {
                e.preventDefault();
                load();
            }
            if (e.target.matches('[data-fex]')) {
                e.preventDefault();
                addExclude();
            }
        });
        document.body.appendChild(root);
        return root;
    }

    function gradeBadge(g) {
        return `<span class="uif-grade uif-g${g.grade}" title="${g.deep ? 'Checked from the full card' : 'Quick grade from the search result'}">${g.grade}${g.deep ? '' : '<sup>?</sup>'}</span>`;
    }

    function aiMeter(n, label = true) {
        if (n === null || n === undefined) return '';
        const tone = n < 25 ? 'low' : n < 55 ? 'mid' : 'high';
        return `<span class="uif-ai uif-ai-${tone}"><i class="fa-solid fa-robot"></i> ${n}%${label ? ` <em>${esc(aiLabel(n))}</em>` : ''}</span>`;
    }

    function checkPanel(r) {
        const g = gradeOf(r);
        const rev = st.reviews.get(r.fullPath);
        const busy = st.checking.has(r.fullPath);
        return `<div class="uif-check">
            <div class="uif-check-head">${gradeBadge(g)}<b>${g.deep ? 'Card check' : 'Quick grade'}</b>${aiMeter(g.ai)}</div>
            ${busy ? '<small class="uic-dim"><i class="fa-solid fa-spinner fa-spin"></i> Reading the full card…</small>' : ''}
            ${r.checkError ? `<small class="uif-err">${esc(r.checkError)}</small>` : ''}
            ${g.notes.length ? `<ul>${g.notes.map(([k, t]) => `<li class="uif-n-${k}">${esc(t)}</li>`).join('')}</ul>` : ''}
            ${g.deep ? (rev?.busy
                ? '<small class="uic-dim"><i class="fa-solid fa-feather-pointed uic-writing"></i> The AI is reading it…</small>'
                : rev?.grade
                    ? `<div class="uif-review"><div class="uif-check-head">${gradeBadge({ grade: rev.grade, deep: true })}<b>AI review</b>${aiMeter(rev.ai)}</div>
                        ${rev.good ? `<p><i class="fa-solid fa-plus"></i> ${esc(rev.good)}</p>` : ''}${rev.bad ? `<p><i class="fa-solid fa-minus"></i> ${esc(rev.bad)}</p>` : ''}${rev.verdict ? `<p class="uif-verdict">${esc(rev.verdict)}</p>` : ''}</div>`
                    : `${rev?.error ? `<small class="uif-err">${esc(rev.error)}</small>` : ''}<button type="button" class="uic-ghost uic-small" data-freview="${esc(r.fullPath)}"><i class="fa-solid fa-wand-magic-sparkles"></i> Ask the AI to review it</button>`)
            : ''}
        </div>`;
    }

    function card(r) {
        const g = gradeOf(r);
        const done = imported()[r.fullPath];
        const getting = st.getting.has(r.fullPath);
        const open = st.open === r.fullPath;
        const topics = (r.topics ?? []).filter(t => !NOISE.test(t));
        return `
            <div class="uif-card${open ? ' uif-open' : ''}">
                <button type="button" class="uif-pic" data-fopen="${esc(r.fullPath)}">
                    <img src="${esc(r.avatar_url || r.max_res_url || '')}" alt="" loading="lazy" referrerpolicy="no-referrer">
                    ${gradeBadge(g)}${(g.ai ?? 0) >= 55 ? '<span class="uif-aiflag" title="Reads AI-written"><i class="fa-solid fa-robot"></i></span>' : ''}
                    <span class="uif-badge uif-${r.kind}">${r.kind === 'wild' ? `<i class="fa-solid fa-dice"></i> ${esc(r.why || 'Wildcard')}` : r.kind === 'search' ? '<i class="fa-solid fa-magnifying-glass"></i> Search' : '<i class="fa-solid fa-heart"></i> Your taste'}</span>
                </button>
                <div class="uif-text">
                    <b>${esc(r.name ?? '')}</b>
                    ${r.tagline ? `<span>${esc(plain(r.tagline, open ? 400 : 90))}</span>` : ''}
                    ${open && r.description ? `<p>${esc(plain(r.description, 600))}</p>` : ''}
                    ${open ? checkPanel(r) : ''}
                    ${topics.length ? `<div class="uif-tags">${topics.slice(0, open ? 12 : 3).map(t => `<i>${esc(t)}</i>`).join('')}</div>` : ''}
                    ${open ? `<a href="https://chub.ai/characters/${esc(r.fullPath)}" target="_blank" rel="noopener" class="uif-link">Open on Chub <i class="fa-solid fa-arrow-up-right-from-square"></i></a>` : ''}
                    ${r.error ? `<small class="uif-err">${esc(r.error)}</small>` : ''}
                    <button type="button" class="uif-get${done ? ' uif-done' : ''}" data-fget="${esc(r.fullPath)}"${getting ? ' disabled' : ''}>${done
                        ? `<i class="fa-solid fa-check"></i> ${h.openProfile ? 'Added · open' : 'Added'}`
                        : getting ? '<i class="fa-solid fa-spinner fa-spin"></i> Getting…' : '<i class="fa-solid fa-download"></i> Get'}</button>
                </div>
            </div>`;
    }

    function render() {
        ensure();
        const scroll = root.querySelector('.uif-body')?.scrollTop ?? 0;
        const left = st.results.filter(r => !imported()[r.fullPath] && !passes(r)).length;
        const chip = (t, kind) => `<button type="button" class="uic-chip${st.off.has(t) ? '' : ' uic-on'} uif-${kind}chip" data-ftag="${esc(t)}">${kind === 'wild' ? '🎲 ' : ''}${esc(t)}</button>`;
        root.innerHTML = `
            <header class="uic-top">
                <button type="button" class="uic-icon" data-f="close" title="Close"><i class="fa-solid fa-xmark"></i></button>
                <b>Find new cards</b>
                <button type="button" class="uic-icon" data-f="reroll" title="New wildcards"${st.busy ? ' disabled' : ''}><i class="fa-solid fa-dice"></i></button>
            </header>
            <div class="uif-body uic-body">
                <div class="uif-search">
                    <i class="fa-solid fa-magnifying-glass"></i>
                    <input type="search" data-fq placeholder="Search Chub, or leave empty for picks" value="${esc(st.query)}" enterkeyhint="search">
                </div>
                ${st.query.trim() ? '' : `
                    <div class="uif-chiprow">${st.taste.length ? st.taste.map(t => chip(t, 'taste')).join('') : '<small class="uic-dim">Like or play a few tagged cards and picks will follow your taste. For now: popular cards.</small>'}</div>
                    <div class="uif-chiprow">${st.wild.map(t => chip(t, 'wild')).join('')}</div>`}
                <div class="uif-tools">
                    <label class="uic-check"><input type="checkbox" data-fnsfw${s().finderNsfw !== false ? ' checked' : ''}> NSFW</label>
                    <button type="button" class="uic-ghost uic-small" data-f="go"${st.busy ? ' disabled' : ''}><i class="fa-solid fa-rotate"></i> ${st.loaded ? 'Search again' : 'Search'}</button>
                    ${left > 1 ? `<button type="button" class="uic-ghost uic-small" data-f="all"${st.getting.size ? ' disabled' : ''}><i class="fa-solid fa-download"></i> Get all ${left}</button>` : ''}
                </div>
                <div class="uif-filters">
                    <span class="uic-dim">Grade</span>
                    ${[['', 'Any'], ['C', 'C+'], ['B', 'B+'], ['A', 'A']].map(([v, l]) => `<button type="button" class="uic-chip${(s().finderMinGrade ?? '') === v ? ' uic-on' : ''}" data-fgrade="${v}">${l}</button>`).join('')}
                    <label class="uic-check"><input type="checkbox" data-fhideai${s().finderHideAi ? ' checked' : ''}> Hide AI-written</label>
                </div>
                <div class="uif-exclude">
                    <button type="button" class="uif-ex-toggle" data-f="exclude"><i class="fa-solid fa-ban"></i> Excluded: ${excludes().length ? esc(excludes().slice(0, 4).join(', ')) + (excludes().length > 4 ? ` +${excludes().length - 4}` : '') : 'nothing'}${st.hidden ? ` · ${st.hidden} hidden` : ''} <i class="fa-solid fa-chevron-${st.showExclude ? 'up' : 'down'}"></i></button>
                    ${st.showExclude ? `
                        <div class="uif-chiprow">${excludes().map(t => `<span class="uif-exchip">${esc(t)}${st.hiddenWhy.get(t) ? ` <small>${st.hiddenWhy.get(t)}</small>` : ''}<button type="button" data-funex="${esc(t)}" title="Allow again">×</button></span>`).join('')}</div>
                        <div class="uil-add">
                            <input class="uic-in" data-fex placeholder="Tag or word to hide, e.g. raceplay, cuckold" value="${esc(st.excludeInput)}">
                            <button type="button" class="uic-ghost" data-f="addex"><i class="fa-solid fa-plus"></i></button>
                        </div>
                        <small class="uic-dim">Cards with these as a tag, or as a whole word in their name, tagline or blurb, never show up. Several at once: separate with commas.</small>` : ''}
                </div>
                ${st.error ? `<p class="uic-err">${esc(st.error)}</p>` : ''}
                ${(() => {
                    const shown = st.results.filter(r => !passes(r));
                    const filtered = st.results.length - shown.length;
                    return `<div class="uif-grid">${shown.map(card).join('')}</div>${filtered ? `<small class="uif-foot">${filtered} more hidden by the grade or AI filter.</small>` : ''}`;
                })()}
                ${st.busy ? '<div class="uic-busy uif-busy"><i class="fa-solid fa-compass"></i><h2>Looking on Chub…</h2></div>' : ''}
                ${st.results.length && !st.busy ? '<button type="button" class="uic-ghost uif-more" data-f="more">More</button>' : ''}
                <small class="uif-foot">Cards come from chub.ai. Downloads use SillyTavern's own link import.</small>
            </div>`;
        root.querySelector('.uif-body').scrollTop = scroll;
    }

    function onClick(event) {
        const t = event.target.closest('[data-f], [data-ftag], [data-fget], [data-fopen], [data-fnsfw], [data-fgrade], [data-fhideai], [data-funex], [data-freview]');
        if (!t) return;
        if (t.dataset.fgrade !== undefined) {
            s().finderMinGrade = t.dataset.fgrade;
            h.save();
            return render();
        }
        if (t.dataset.fhideai !== undefined) {
            s().finderHideAi = t.checked;
            h.save();
            return render();
        }
        if (t.dataset.funex !== undefined) {
            s().finderExclude = excludes().filter(x => x !== t.dataset.funex);
            h.save();
            return render();
        }
        if (t.dataset.freview !== undefined) return review(t.dataset.freview);
        if (t.dataset.fnsfw !== undefined) {
            s().finderNsfw = t.checked;
            h.save();
            return;
        }
        if (t.dataset.ftag !== undefined) {
            const tag = t.dataset.ftag;
            if (st.off.has(tag)) st.off.delete(tag);
            else st.off.add(tag);
            return render();
        }
        if (t.dataset.fopen !== undefined) {
            st.open = st.open === t.dataset.fopen ? null : t.dataset.fopen;
            render();
            if (st.open) check(st.open);
            return;
        }
        if (t.dataset.fget !== undefined) {
            const avatar = imported()[t.dataset.fget];
            if (avatar) {
                const index = (h.ctx().characters ?? []).findIndex(ch => ch?.avatar === avatar);
                if (index >= 0 && h.openProfile) {
                    close();
                    h.openProfile(index);
                }
                return;
            }
            return get(t.dataset.fget);
        }
        switch (t.dataset.f) {
            case 'close': return close();
            case 'go': return load();
            case 'more': return load(true);
            case 'all': return getAll();
            case 'exclude':
                st.showExclude = !st.showExclude;
                return render();
            case 'addex': return addExclude();
            case 'reroll':
                pickTags();
                return load();
        }
    }

    function close() {
        root?.classList.remove('uil-open');
    }

    return {
        open(query = '') {
            ensure().classList.add('uil-open');
            if (typeof query === 'string' && query) {
                if (!st.loaded) pickTags();
                st.query = query;
                return load();
            }
            if (!st.loaded) {
                pickTags();
                render();
                load();
            } else render();
        },
        close,
        isOpen: () => !!root?.classList.contains('uil-open'),
    };
}
