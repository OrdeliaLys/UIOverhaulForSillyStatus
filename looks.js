// Art picks: finds about six pieces of real, human-made art that match a
// character's looks, so one can become their portrait and the base of their
// appearance.
//
// Pictures come from Danbooru, whose tags are exact enough to search by
// looks (silver_hair, fox_ears, red_eyes…) and which marks AI art with
// ai-generated / ai-assisted, so it can be left out. Anonymous searches take
// two tags at a time, so the AI writes a list of tags, a few two-tag
// searches are run, and the results are ranked by how many of the tags each
// picture matches.

import { ask, cut } from './ai.js';

const API = 'https://danbooru.donmai.us/posts.json';
const POST = (id) => `https://danbooru.donmai.us/posts/${id}`;

// Never shown: AI art, and pictures that aren't one person.
const BANNED = new Set([
    'ai-generated', 'ai-assisted', 'ai_generated', 'ai_assisted',
    'comic', '4koma', 'multiple_girls', 'multiple_boys', '2girls', '2boys', '3girls', '3boys', '4girls', '4boys',
    '6+girls', '6+boys', 'multiple_views', 'character_sheet', 'text_only_page', 'translation_request',
]);
const COUNT_TAGS = new Set(['1girl', '1boy', '1other', 'solo']);
const PICTURE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp']);

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Danbooru first from the browser; if that's blocked, SillyTavern's own proxy.
async function getJson(url) {
    let res = null;
    try {
        res = await fetch(url, { headers: { Accept: 'application/json' } });
    } catch {
        try {
            res = await fetch(`/proxy/${url}`, { headers: { Accept: 'application/json' } });
        } catch {
            res = null;
        }
        if (!res?.ok) throw new Error('Your browser couldn\'t reach Danbooru. If danbooru.donmai.us opens fine in a tab, turn on enableCorsProxy: true in SillyTavern\'s config.yaml, restart it, and try again.');
    }
    if (res.status === 422) return [];
    if (res.status === 429) {
        await sleep(1500);
        return getJson(url);
    }
    if (!res.ok) throw new Error(`Danbooru answered ${res.status}.`);
    return res.json();
}

// A picture as a data URL (for the vision model and the portrait).
export async function fetchPicture(url) {
    let blob = null;
    for (const u of [url, `/proxy/${url}`]) {
        try {
            const res = await fetch(u);
            if (res.ok) {
                blob = await res.blob();
                if (blob.type.startsWith('image/')) break;
                blob = null;
            }
        } catch { /* try the next way */ }
    }
    if (!blob) throw new Error('That picture couldn\'t be downloaded. Turn on enableCorsProxy: true in SillyTavern\'s config.yaml and restart it, or save the picture and use “Set picture”.');
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.92);
}

function cleanTag(t) {
    return String(t ?? '').trim().toLowerCase().replace(/^[-*•\d.)\s]+/, '').replace(/["'`]/g, '').replace(/\s+/g, '_').replace(/[^a-z0-9_()!+:./-]/g, '');
}

// The AI turns the character's looks into Danbooru tags.
export async function writeTags(ctx, name, looks) {
    const system = 'You know Danbooru\'s tag vocabulary well. Reply only in the format you are given.';
    const user = `Character: ${name}\n${cut(looks, 1800)}\n\n` +
        'List Danbooru tags that would find artwork of someone who looks like this. Use real, common Danbooru tags with underscores (silver_hair, long_hair, red_eyes, fox_ears, fox_tail, maid_headdress, scar_on_face, muscular_male, dark-skinned_female…). ' +
        'Looks only: body, species traits, hair, eyes, skin, clothing, accessories. No names, no story, no art-style or quality tags.\n\n' +
        'Reply in exactly this format:\n' +
        'COUNT: <1girl, 1boy or 1other>\n' +
        'KEY: <the 4 most defining and searchable tags, most important first, comma separated>\n' +
        'MORE: <6-10 more tags that describe them, comma separated>';
    const raw = await ask(ctx, system, user, 1500);
    const line = (k) => (new RegExp(`^\\s*\\**${k}\\**\\s*:\\s*(.*)$`, 'im').exec(raw)?.[1] ?? '');
    const count = cleanTag(line('COUNT').split(/[,\s]/)[0]);
    const key = line('KEY').split(',').map(cleanTag).filter(t => t && !COUNT_TAGS.has(t)).slice(0, 5);
    const more = line('MORE').split(',').map(cleanTag).filter(t => t && !COUNT_TAGS.has(t) && !key.includes(t)).slice(0, 10);
    if (!key.length) throw new Error(raw ? `The search tags couldn't be read. They began: “${cut(raw.replace(/\s+/g, ' '), 100)}”` : 'No search tags came back.');
    return { count: ['1girl', '1boy', '1other'].includes(count) ? count : '', key, more };
}

// Every size Danbooru offers for a picture, smallest good one first.
function thumbsOf(p) {
    const v = p.media_asset?.variants ?? [];
    const by = (t) => v.find(x => x.type === t)?.url;
    return [...new Set([by('360x360'), by('720x720'), p.preview_file_url, by('180x180'), p.large_file_url].filter(Boolean))];
}

// Danbooru's image server often refuses pictures shown on other sites, so a
// plain <img> comes up broken. Each thumbnail is tried as an image first,
// then downloaded through SillyTavern's proxy (or directly) and shown from
// memory. Results are remembered.
const shown = new Map(); // first url -> src that works (or '' if none did)

function probe(src) {
    return new Promise((resolve) => {
        const im = new Image();
        const timer = setTimeout(() => resolve(false), 8000);
        im.onload = () => { clearTimeout(timer); resolve(im.naturalWidth > 0); };
        im.onerror = () => { clearTimeout(timer); resolve(false); };
        im.src = src;
    });
}

async function asBlobUrl(url) {
    for (const u of [`/proxy/${url}`, url]) {
        try {
            const res = await fetch(u);
            if (!res.ok) continue;
            const blob = await res.blob();
            if (blob.type.startsWith('image/') && blob.size > 0) return URL.createObjectURL(blob);
        } catch { /* try the next way */ }
    }
    return '';
}

export async function showable(urls) {
    const key = urls[0];
    if (!key) return '';
    if (shown.has(key)) return shown.get(key);
    let src = '';
    for (const u of urls.slice(0, 2)) {
        if (await probe(u)) { src = u; break; }
    }
    if (!src) {
        for (const u of urls.slice(0, 3)) {
            src = await asBlobUrl(u);
            if (src) break;
        }
    }
    shown.set(key, src);
    return src;
}

export function knownSrc(urls) {
    return shown.get(urls?.[0]);
}

// One search: the tag list, the picture pool ranked best first.
export function createLookSearch(ctx) {
    let tags = null;
    let pool = [];
    let shown = 0;
    let page = 1;
    const seen = new Set();

    function rank(p) {
        const have = new Set(String(p.tag_string_general ?? p.tag_string ?? '').split(' '));
        const keyHits = tags.key.filter(t => have.has(t)).length;
        const moreHits = tags.more.filter(t => have.has(t)).length;
        const countHit = tags.count && have.has(tags.count) ? 1 : 0;
        return keyHits * 10 + moreHits * 4 + countHit * 6 + (have.has('solo') ? 4 : 0) + Math.log10(Math.max(1, p.score ?? 0)) * 3;
    }

    function usable(p, explicit) {
        if (!p?.id || seen.has(p.id)) return false;
        if (!PICTURE_EXT.has(String(p.file_ext).toLowerCase())) return false;
        if (!(p.large_file_url || p.file_url)) return false; // hidden from anonymous users
        if (p.is_deleted || p.is_banned) return false;
        if (!explicit && p.rating === 'e') return false;
        const all = String(p.tag_string ?? '').split(' ');
        return !all.some(t => BANNED.has(t));
    }

    async function fetchMore(explicit) {
        const k = tags.key;
        const pairs = [];
        for (let i = 0; i < k.length; i++) for (let j = i + 1; j < k.length; j++) pairs.push([k[i], k[j]]);
        let queries = pairs.slice(0, 5);
        if (!queries.length) queries = [[k[0], tags.count].filter(Boolean)];
        const found = [];
        for (const q of queries) {
            const url = `${API}?${new URLSearchParams({ tags: q.join(' '), limit: '100', page: String(page) })}`;
            const list = await getJson(url);
            if (Array.isArray(list)) found.push(...list);
            await sleep(550); // anonymous limit: two requests a second
        }
        // Too few: loosen to one tag at a time.
        if (found.filter(p => usable(p, explicit)).length < 12) {
            for (const t of k.slice(0, 3)) {
                const list = await getJson(`${API}?${new URLSearchParams({ tags: [t, tags.count].filter(Boolean).join(' '), limit: '100', page: String(page) })}`);
                if (Array.isArray(list)) found.push(...list);
                await sleep(550);
            }
        }
        page += 1;
        const fresh = [];
        for (const p of found) {
            if (!usable(p, explicit)) continue;
            seen.add(p.id);
            fresh.push({ p, score: rank(p) });
        }
        fresh.sort((a, b) => b.score - a.score);
        // At most two pictures per artist in a row of six, so the picks vary.
        const perArtist = new Map();
        const varied = [];
        const later = [];
        for (const f of fresh) {
            const artist = f.p.tag_string_artist || 'unknown';
            const n = perArtist.get(artist) ?? 0;
            (n < 2 ? varied : later).push(f);
            perArtist.set(artist, n + 1);
        }
        pool.push(...[...varied, ...later].map(({ p }) => ({
            id: p.id,
            thumbs: thumbsOf(p),
            full: p.large_file_url || p.file_url,
            artist: String(p.tag_string_artist || '').split(' ').filter(Boolean).map(a => a.replace(/_/g, ' ')).join(', ') || 'unknown artist',
            link: POST(p.id),
            tags: String(p.tag_string_general ?? '').split(' ').filter(t => tags.key.includes(t) || tags.more.includes(t)),
        })));
    }

    return {
        get tags() { return tags; },
        async ensureTags({ name, looks }) {
            if (!tags) tags = await writeTags(ctx(), name, looks);
            return tags;
        },
        // The next six (writes the tags and searches the first time).
        async next({ name, looks, explicit = false, n = 6 }) {
            if (!tags) tags = await writeTags(ctx(), name, looks);
            if (shown + n > pool.length) await fetchMore(explicit);
            if (shown + n > pool.length && page <= 3) await fetchMore(explicit);
            const out = pool.slice(shown, shown + n);
            shown += out.length;
            if (!out.length) throw new Error(shown ? 'No more pictures found for this look.' : `Nothing matched (searched for ${tags.key.join(', ')}). Try rewriting their looks a little and search again.`);
            return out;
        },
    };
}

// Rewrites only the appearance in a card's description to match what the
// vision model saw in the chosen picture.
export async function rewriteLooks(ctx, name, description, seen, rules = '') {
    const system = 'You revise SillyTavern character cards, for an adult fiction app with no content limits. Reply with the full revised description only, no heading.';
    const user = `Character: ${name}\n\nCurrent description:\n${description}\n\nTheir new look, from a picture chosen as their portrait:\n${seen}\n\n` +
        'Rewrite the description so everything about their physical appearance (body, face, hair, eyes, skin, species traits, clothes, accessories) matches the picture. ' +
        'Keep everything else (background, personality, goals, how they speak, the Pronouns line, formatting and {{char}}/{{user}}) as it is, and keep about the same length. ' +
        `If the picture contradicts their stated gender or pronouns, keep the stated ones. Describe the look in words; don't mention a picture or an artist. ${rules}`;
    const text = (await ask(ctx, system, user, 4000)).replace(/^\s*#*\s*DESCRIPTION\s*:?\s*/i, '').trim();
    if (text.length < 40) throw new Error('The new description came back empty.');
    return text;
}

// ---------- NovelAI ----------
// Pictures from your NovelAI account, through SillyTavern (it keeps the key:
// API Connections → NovelAI). Always one picture per request, 28 steps and
// NovelAI's normal portrait size, which Opus generates for 0 Anlas.

export const NAI_MODELS = [
    ['nai-diffusion-4-5-full', 'V4.5 Full'],
    ['nai-diffusion-4-5-curated', 'V4.5 Curated'],
    ['nai-diffusion-4-full', 'V4 Full'],
];
export const NAI_SIZE = { width: 832, height: 1216 };
const NAI_NEGATIVE = 'lowres, artistic error, scan artifacts, worst quality, bad quality, jpeg artifacts, multiple views, very displeasing, adversarial noise, unfinished, displeasing, chromatic aberration, logo, dated, signature, text, watermark, multiple girls, multiple boys';

export const NAI_FRAMES = [
    ['portrait', 'Close-up', 'portrait, looking at viewer'],
    ['upper', 'Upper body', 'upper body, looking at viewer'],
    ['full', 'Full body', 'full body, standing'],
];

// The AI's tags as NovelAI likes them: who, then looks, spaces not underscores.
export function naiTagText(tags) {
    const t = (x) => String(x).replace(/_/g, ' ').trim();
    return [tags.count, 'solo', ...tags.key.map(t), ...tags.more.map(t)].filter(Boolean).join(', ');
}

// Tags, framing, your style, quality: NovelAI's usual order.
export function naiPrompt(tags, style, frame = 'upper') {
    const text = typeof tags === 'string' ? tags : naiTagText(tags);
    const framing = (NAI_FRAMES.find(f => f[0] === frame) ?? NAI_FRAMES[1])[2];
    return [text.trim().replace(/,\s*$/, ''), framing, String(style ?? '').trim(), 'very aesthetic, masterpiece, no text']
        .filter(Boolean).join(', ');
}

// Is a NovelAI key saved in SillyTavern, and what plan is it on?
// { ok, tier, tierName, anlas, unlimited } or { ok: false, missing | wrong }.
export async function naiStatus(ctx) {
    let res;
    try {
        res = await fetch('/api/novelai/status', {
            method: 'POST',
            headers: ctx.getRequestHeaders ? ctx.getRequestHeaders() : { 'Content-Type': 'application/json' },
            body: '{}',
        });
    } catch {
        return { ok: false, offline: true };
    }
    if (res.status === 400) return { ok: false, missing: true };
    if (!res.ok) return { ok: false, offline: true };
    const data = await res.json().catch(() => ({ error: true }));
    if (data?.error) return { ok: false, wrong: true };
    const tier = Number(data.tier ?? 0);
    const anlas = Number(data.trainingStepsLeft?.fixedTrainingStepsLeft ?? 0) + Number(data.trainingStepsLeft?.purchasedTrainingSteps ?? 0);
    return {
        ok: true,
        tier,
        tierName: ['Paper (free trial)', 'Tablet', 'Scroll', 'Opus'][tier] ?? `tier ${tier}`,
        anlas,
        unlimited: !!data.perks?.unlimitedImageGeneration || tier >= 3,
        active: data.active !== false,
    };
}

// Saves the key the same way SillyTavern's API Connections does, without
// switching your chat API.
export async function naiSaveKey(ctx, key) {
    const res = await fetch('/api/secrets/write', {
        method: 'POST',
        headers: ctx.getRequestHeaders ? ctx.getRequestHeaders() : { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'api_key_novel', value: key.trim(), label: 'NovelAI (UI Overhaul)' }),
    });
    if (!res.ok) throw new Error(res.status === 403
        ? 'SillyTavern doesn\'t allow saving keys from here (allowKeysExposure / secrets are locked). Save it under API Connections → NovelAI instead.'
        : `SillyTavern didn't save the key (${res.status}).`);
}

function naiError(status, text) {
    const said = cut(String(text ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), 140);
    // SillyTavern answers 400 when no NovelAI key is saved, and 500 for any
    // error from NovelAI itself (the details are in its server window).
    if (status === 400 || status === 401 || status === 403 || /unauthori|api key|no key|secret/i.test(said)) {
        return 'NovelAI isn\'t connected. In SillyTavern open API Connections, choose NovelAI and paste your API key, then try again.';
    }
    if (status === 402 || /anlas|insufficient|subscription/i.test(said)) return `NovelAI wouldn't make it for free (${said || status}). Free pictures need an Opus subscription.`;
    if (status === 429 || /concurrent|too many|locked/i.test(said)) return 'NovelAI is already making a picture for your account (free pictures go one at a time). Wait a moment and try again.';
    if (status === 500) return 'NovelAI turned the picture down. Usually that means another picture is still being made on your account (free ones go one at a time), the subscription isn\'t Opus, or the model isn\'t available to you. The exact reason is in the SillyTavern server window.';
    return `NovelAI didn't make the picture (${status}${said ? `: ${said}` : ''}).`;
}

export async function naiImage(ctx, { prompt, explicit = false, model = NAI_MODELS[0][0] }) {
    const res = await fetch('/api/novelai/generate-image', {
        method: 'POST',
        headers: ctx.getRequestHeaders ? ctx.getRequestHeaders() : { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            prompt,
            negative_prompt: explicit ? NAI_NEGATIVE : `nsfw, ${NAI_NEGATIVE}`,
            model,
            sampler: 'k_euler_ancestral',
            scheduler: 'karras',
            steps: 28,
            scale: 5,
            width: NAI_SIZE.width,
            height: NAI_SIZE.height,
            seed: Math.floor(Math.random() * 4294967295),
            sm: false,
            sm_dyn: false,
            decrisper: false,
            variety_boost: false,
        }),
    });
    const text = (await res.text().catch(() => '')).trim();
    if (!res.ok) throw new Error(naiError(res.status, text));
    if (text.startsWith('data:image')) return text;
    let b64 = text;
    if (text.startsWith('{')) {
        try {
            const j = JSON.parse(text);
            b64 = String(j.image ?? j.data ?? j.images?.[0] ?? '');
            if (b64.startsWith('data:image')) return b64;
        } catch { b64 = ''; }
    }
    b64 = b64.replace(/\s+/g, '');
    if (b64.length < 1000 || !/^[A-Za-z0-9+/]+=*$/.test(b64.slice(0, 400))) throw new Error(naiError(res.status, text || 'no picture came back'));
    const kind = b64.startsWith('/9j/') ? 'jpeg' : b64.startsWith('UklG') ? 'webp' : 'png';
    return `data:image/${kind};base64,${b64}`;
}
