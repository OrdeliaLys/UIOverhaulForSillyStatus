// Character generator and picture tools.
//
// Generate: a rough idea (plus optional tone and setting chips) becomes a full
// draft card written for how this setup plays: explicit pronouns, a goal,
// a voice (and accent), a short dialogue-led first message, tags that reuse
// your library. Every field is editable and can be rerolled on its own before
// the card is created.
//
// Pictures: the AI writes image-search queries from the card and opens them
// in Google Images, Pinterest or DuckDuckGo; "Set picture" uploads an image
// from the phone as the card's portrait (cropped to portrait shape).

import { ask, cut, personaInfo, scrubPersona, scrubPersonas, dropPlayer, BLUNT, CARD_PRONOUNS, ANY_USER } from './ai.js';
import { ACCENTS, STRENGTH_NAMES } from './accents.js';
import { createLookSearch, fetchPicture, rewriteLooks, showable, knownSrc, naiImage, naiPrompt, naiTagText, naiStatus, naiSaveKey, writeTags, NAI_MODELS, NAI_SIZE, NAI_FRAMES } from './looks.js';

const TONES = ['Sweet', 'Teasing', 'Bratty', 'Dark', 'Chaotic', 'Wholesome', 'Dominant', 'Submissive', 'Yandere', 'Slow burn'];
const SETTINGS = ['Modern', 'Fantasy', 'Sci-fi', 'Historical', 'School', 'Supernatural', 'Post-apocalyptic', 'Office'];

const ENGINES = [
    { id: 'google', name: 'Google Images', icon: 'fa-brands fa-google', url: q => `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(q)}` },
    { id: 'pinterest', name: 'Pinterest', icon: 'fa-brands fa-pinterest', url: q => `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(q)}` },
    { id: 'ddg', name: 'DuckDuckGo', icon: 'fa-solid fa-magnifying-glass', url: q => `https://duckduckgo.com/?q=${encodeURIComponent(q)}&ia=images&iax=images` },
];

const FIELDS = [
    ['NAME', 'Name', 1],
    ['DESCRIPTION', 'Description', 9],
    ['PERSONALITY', 'Personality', 2],
    ['SCENARIO', 'Scenario', 2],
    ['FIRST MESSAGE', 'First message', 7],
    ['TAGS', 'Tags (comma separated)', 1],
];

export function createCreator(h) {
    // h: { ctx, settings, save, escapeHtml, accents, openProfile(index)?, refresh() }
    const esc = h.escapeHtml;
    let root = null;
    const st = { view: 'idea', idea: '', tones: new Set(), places: new Set(), draft: null, busy: '', error: '', avatar: null, queries: null,
        ref: null,        // reference picture as a data URL
        refAsPortrait: true,
        refDesc: '',      // what the vision model saw
        artCredit: null,  // { artist, link } of a picked piece of art
        art: null,        // art picks: { mode, back, search, items, picked, explicit, busy, error, newDesc, asPortrait, dataUrl }
        nai: { status: null, who: '', tags: '', tagsFor: '', results: [], sel: null, gen: null, busy: '', error: '', keyBusy: false },
    };

    // ---------- shell ----------

    function ensure() {
        if (root) return root;
        root = document.createElement('div');
        root.id = 'uic-root';
        root.addEventListener('click', onClick);
        root.addEventListener('input', onInput);
        document.body.appendChild(root);
        return root;
    }

    function show() {
        ensure().classList.add('uic-open');
    }

    function close() {
        root?.classList.remove('uic-open');
    }

    function render() {
        ensure();
        const views = { idea: viewIdea, drafting: viewBusy, preview: viewPreview, done: viewDone, picture: viewPicture, art: viewArt, artReview: viewArtReview, nai: viewNai };
        root.innerHTML = `
            <header class="uic-top">
                <button type="button" class="uic-icon" data-c="close" title="Close"><i class="fa-solid fa-xmark"></i></button>
                <b>${st.view === 'nai' ? 'NovelAI' : st.view === 'picture' ? 'Picture' : st.view === 'art' || st.view === 'artReview' ? 'Find a look' : 'New character'}</b>
                <span></span>
            </header>
            <div class="uic-body">${views[st.view]()}</div>`;
        if (st.view === 'art') loadThumbs();
    }

    function blockedNote() {
        const grid = root.querySelector('.uic-art');
        if (!grid || root.querySelector('.uic-art-note')) return;
        const p = document.createElement('p');
        p.className = 'uic-dim uic-art-note';
        p.textContent = 'Danbooru blocked some previews. Turning on enableCorsProxy: true in SillyTavern\'s config.yaml (then restarting it) lets them through; the artist link still works.';
        grid.after(p);
    }

    // Fills in the art thumbnails as they arrive, without redrawing the page.
    function loadThumbs() {
        const items = st.art?.items ?? [];
        items.forEach((it, i) => {
            if (knownSrc(it.thumbs) !== undefined) return;
            showable(it.thumbs).then((src) => {
                if (st.view !== 'art' || st.art?.items !== items) return;
                const slot = root.querySelector(`[data-art="${i}"] .uic-art-miss`);
                if (!slot) return;
                if (src) {
                    const im = document.createElement('img');
                    im.alt = '';
                    im.src = src;
                    slot.replaceWith(im);
                } else {
                    slot.innerHTML = '<i class="fa-solid fa-image"></i> Preview blocked';
                    blockedNote();
                }
            });
        });
    }

    // ---------- views ----------

    const chips = (list, set, kind) => list.map(x => `<button type="button" class="uic-chip${set.has(x) ? ' uic-on' : ''}" data-chip="${kind}" data-v="${esc(x)}">${esc(x)}</button>`).join('');

    function viewIdea() {
        return `
            <h1>Who should they be?</h1>
            <p class="uic-dim">A rough idea is enough. The AI fills in the rest, written to work with any persona.</p>
            <textarea class="uic-idea" data-f="idea" rows="4" placeholder="e.g. a bratty fox-girl thief who thinks she owns you">${esc(st.idea)}</textarea>
            <h3>Reference picture <small>(optional)</small></h3>
            ${st.ref ? `
                <div class="uic-ref">
                    <img src="${st.ref}" alt="">
                    <div>
                        <p class="uic-dim">Their looks will be based on this picture.</p>
                        <label class="uic-check"><input type="checkbox" data-f="refAsPortrait"${st.refAsPortrait ? ' checked' : ''}> Also use it as their portrait</label>
                        <button type="button" class="uic-ghost uic-small" data-c="ref-remove"><i class="fa-solid fa-xmark"></i> Remove</button>
                    </div>
                </div>` : `
                <button type="button" class="uic-ghost" data-c="ref-add"><i class="fa-solid fa-image"></i> Add a picture to base their looks on</button>`}
            <h3>Tone</h3><div class="uic-chips">${chips(TONES, st.tones, 'tone')}</div>
            <h3>Setting</h3><div class="uic-chips">${chips(SETTINGS, st.places, 'place')}</div>
            ${st.error ? `<p class="uic-err">${esc(st.error)}</p>` : ''}
            <button type="button" class="uic-primary" data-c="generate"${st.idea.trim() ? '' : ' disabled'}><i class="fa-solid fa-wand-magic-sparkles"></i> Write the card</button>`;
    }

    function viewBusy() {
        return `<div class="uic-busy"><i class="fa-solid fa-feather-pointed"></i><h2>${esc(st.busy || 'Working…')}</h2><p class="uic-dim">This takes a little while with a thinking model.</p></div>`;
    }

    function viewPreview() {
        const d = st.draft;
        const acc = d.accent ?? { id: '', strength: 2 };
        return `
            <p class="uic-dim">Edit anything, or reroll one part. Nothing is saved until you create the card.</p>
            ${st.ref ? `<details class="uic-seen"><summary><img src="${st.ref}" alt=""> What the AI saw in your picture</summary><p>${esc(st.refDesc)}</p></details>` : ''}
            <button type="button" class="uic-ghost" data-c="art-draft"${st.busy ? ' disabled' : ''}><i class="fa-solid fa-palette"></i> Find a look <small>(real art or NovelAI)</small></button>
            ${FIELDS.map(([k, label, rows]) => `
                <div class="uic-field">
                    <div class="uic-label"><span>${label}</span>
                        ${k !== 'NAME' ? `<button type="button" class="uic-reroll" data-reroll="${k}"${st.busy ? ' disabled' : ''} title="Rewrite this part">${st.busy === k ? '<i class="fa-solid fa-feather-pointed uic-writing"></i>' : '<i class="fa-solid fa-rotate"></i>'}</button>` : ''}
                    </div>
                    ${rows === 1
                        ? `<input class="uic-in" data-field="${k}" value="${esc(d[k] ?? '')}">`
                        : `<textarea class="uic-in" data-field="${k}" rows="${rows}">${esc(d[k] ?? '')}</textarea>`}
                </div>`).join('')}
            <div class="uic-field">
                <div class="uic-label"><span>Accent</span></div>
                <div class="uic-row">
                    <select class="uic-in" data-accent="id">
                        <option value="">None</option>
                        ${Object.entries(ACCENTS).filter(([k]) => k !== 'custom').map(([k, a]) => `<option value="${k}"${acc.id === k ? ' selected' : ''}>${a.flag} ${esc(a.name)}</option>`).join('')}
                        ${acc.id === 'custom' ? `<option value="custom" selected>✏️ ${esc(acc.custom?.name ?? 'Custom')}</option>` : ''}
                    </select>
                    <select class="uic-in" data-accent="strength">${[1, 2, 3].map(n => `<option value="${n}"${(acc.strength ?? 2) === n ? ' selected' : ''}>${STRENGTH_NAMES[n]}</option>`).join('')}</select>
                </div>
            </div>
            ${st.error ? `<p class="uic-err">${esc(st.error)}</p>` : ''}
            <div class="uic-actions">
                <button type="button" class="uic-ghost" data-c="restart"><i class="fa-solid fa-arrow-left"></i> Start over</button>
                <button type="button" class="uic-primary" data-c="create"${st.busy ? ' disabled' : ''}><i class="fa-solid fa-user-plus"></i> Create card</button>
            </div>`;
    }

    function viewDone() {
        const c = h.ctx();
        const ch = c.characters?.find(x => x?.avatar === st.avatar);
        return `
            <div class="uic-done">
                <div class="uic-portrait">${portrait(st.avatar)}</div>
                <h1>${esc(ch?.name ?? st.draft?.NAME ?? 'Done')}</h1>
                <p class="uic-dim">Created. Give them a face, then start playing.</p>
                <button type="button" class="uic-primary" data-c="picture"><i class="fa-solid fa-image"></i> Find a picture</button>
                <button type="button" class="uic-ghost" data-c="upload"><i class="fa-solid fa-upload"></i> Set picture from phone</button>
                <button type="button" class="uic-ghost" data-c="play"><i class="fa-solid fa-comment"></i> ${h.openProfile ? 'Open their profile' : 'Start chatting'}</button>
            </div>`;
    }

    function viewPicture() {
        const c = h.ctx();
        const ch = c.characters?.find(x => x?.avatar === st.avatar);
        const q = st.queries;
        return `
            <div class="uic-pic-head">
                <div class="uic-portrait uic-small">${portrait(st.avatar)}</div>
                <div><h2>${esc(ch?.name ?? '')}</h2><p class="uic-dim">Search ideas written from the card. Tap one to search; save an image you like, then set it here.</p></div>
            </div>
            <button type="button" class="uic-primary" data-c="art-card"${st.busy ? ' disabled' : ''}><i class="fa-solid fa-palette"></i> Find a look</button>
            <p class="uic-dim">Six pictures from real artists or your NovelAI account. Pick one and their looks are rewritten to match it.</p>
            ${st.busy ? viewBusy() : q?.length ? q.map((query, i) => `
                <div class="uic-query">
                    <b>${esc(query)}</b>
                    <div class="uic-engines">${ENGINES.map(e => `<button type="button" data-search="${i}" data-engine="${e.id}"><i class="${e.icon}"></i> ${e.name}</button>`).join('')}</div>
                </div>`).join('') : ''}
            ${st.error ? `<p class="uic-err">${esc(st.error)}</p>` : ''}
            <div class="uic-actions">
                <button type="button" class="uic-ghost" data-c="more"${st.busy ? ' disabled' : ''}><i class="fa-solid fa-rotate"></i> New ideas</button>
                <button type="button" class="uic-primary" data-c="upload"><i class="fa-solid fa-upload"></i> Set picture</button>
            </div>`;
    }

    function viewArt() {
        const a = st.art;
        const s = h.settings();
        const nai = a.source === 'nai';
        const who = a.mode === 'draft' ? st.draft?.NAME : h.ctx().characters?.find(x => x?.avatar === st.avatar)?.name;
        const tabs = `<div class="uic-tabs">
                <button type="button" class="${nai ? '' : 'uic-on'}" data-c="art-src" data-v="danbooru"><i class="fa-solid fa-paintbrush"></i> Real art</button>
                <button type="button" class="${nai ? 'uic-on' : ''}" data-c="art-src" data-v="nai"><i class="fa-solid fa-wand-magic-sparkles"></i> NovelAI</button>
            </div>`;
        if (a.busy) return `${tabs}<div class="uic-busy"><i class="fa-solid fa-palette"></i><h2>${esc(a.busy)}</h2><p class="uic-dim">${nai ? 'The AI is writing tags from their looks.' : 'Searching Danbooru for human-made art; AI art is left out.'}</p></div>`;
        const tags = a.search?.tags;
        const gen = a.gen;
        const slots = nai && gen ? Math.max(0, gen.total - (a.items?.length ?? 0)) : 0;
        return `
            ${tabs}
            <h2>A look for ${esc(who || 'them')}</h2>
            ${nai ? `
                <div class="uic-field">
                    <div class="uic-label"><span>Art style / artists</span></div>
                    <input class="uic-in" data-f="naiStyle" value="${esc(s.naiStyle ?? '')}" placeholder="e.g. artist:ningen mame, watercolor, flat color" autocomplete="off">
                </div>
                <p class="uic-dim">${tags ? `Tags from the card: <i>${esc([tags.count, ...tags.key, ...tags.more].filter(Boolean).join(', ').replace(/_/g, ' '))}</i>. ` : 'The AI writes the tags from the card. '}Upper body, ${NAI_SIZE.width}×${NAI_SIZE.height}, 28 steps, one at a time: free on Opus.</p>`
                : `<p class="uic-dim">Tap the one that feels right. ${tags ? `Searched for <i>${esc([...tags.key, ...tags.more.slice(0, 4)].join(', ').replace(/_/g, ' '))}</i>.` : ''}</p>`}
            <div class="uic-art">${(a.items ?? []).map((it, i) => `
                <button type="button" class="uic-art-pick${a.picked === i ? ' uic-on' : ''}" data-art="${i}">
                    ${knownSrc(it.thumbs) ? `<img src="${esc(knownSrc(it.thumbs))}" alt="">`
                        : knownSrc(it.thumbs) === '' ? '<span class="uic-art-miss"><i class="fa-solid fa-image"></i> Preview blocked</span>'
                        : '<span class="uic-art-miss"><i class="fa-solid fa-spinner fa-spin"></i></span>'}
                    ${nai ? '' : `<small>${esc(it.artist)}</small>`}
                </button>`).join('')}${Array.from({ length: slots }, (_, i) => `
                <div class="uic-art-pick uic-art-wait"><span class="uic-art-miss">${i === 0 ? '<i class="fa-solid fa-spinner fa-spin"></i>' : '<i class="fa-regular fa-clock"></i>'}</span></div>`).join('')}</div>
            ${!nai && a.picked !== null && a.items?.[a.picked]?.link ? `<p class="uic-dim uic-art-credit">Art by ${esc(a.items[a.picked].artist)} · <a href="${esc(a.items[a.picked].link)}" target="_blank" rel="noopener">see on Danbooru</a></p>` : ''}
            ${!nai && (a.items ?? []).some(it => knownSrc(it.thumbs) === '') ? '<p class="uic-dim uic-art-note">Danbooru blocked some previews. Turning on enableCorsProxy: true in SillyTavern\'s config.yaml (then restarting it) lets them through; the artist link still works.</p>' : ''}
            ${a.error ? `<p class="uic-err">${esc(a.error)}</p>` : ''}
            <details class="uic-more-opts">
                <summary>Options</summary>
                <label class="uic-check"><input type="checkbox" data-f="artExplicit"${a.explicit ? ' checked' : ''}> Allow explicit pictures</label>
                ${nai ? `<label class="uic-row-label">Model <select class="uic-in" data-f="naiModel">${NAI_MODELS.map(([id, label]) => `<option value="${id}"${(s.naiModel ?? NAI_MODELS[0][0]) === id ? ' selected' : ''}>${label}</option>`).join('')}</select></label>` : ''}
            </details>
            <div class="uic-actions">
                <button type="button" class="uic-ghost" data-c="art-back"><i class="fa-solid fa-arrow-left"></i> Back</button>
                ${nai
                    ? (gen ? '<button type="button" class="uic-ghost" data-c="nai-stop"><i class="fa-solid fa-stop"></i> Stop</button>'
                        : `<button type="button" class="uic-ghost" data-c="nai-go"><i class="fa-solid fa-wand-magic-sparkles"></i> ${a.items?.length ? '6 more' : 'Generate 6'}</button>`)
                    : '<button type="button" class="uic-ghost" data-c="art-more"><i class="fa-solid fa-rotate"></i> 6 more</button>'}
            </div>
            <button type="button" class="uic-primary" data-c="art-use"${a.picked === null || gen ? ' disabled' : ''}><i class="fa-solid fa-wand-magic-sparkles"></i> Use this look</button>`;
    }

    // ---------- NovelAI tab ----------

    function naiSetup(stt) {
        return `
            <div class="uic-nai-status uic-nai-warn">
                <i class="fa-solid fa-plug-circle-xmark"></i>
                <div><b>${stt?.wrong ? 'Your NovelAI key didn\'t work' : stt?.offline ? 'Couldn\'t reach SillyTavern' : 'NovelAI isn\'t set up yet'}</b>
                <small>${stt?.wrong ? 'It may be mistyped or expired. Paste a fresh one below.' : stt?.offline ? 'Check that SillyTavern is running, then check again.' : 'Four steps, about two minutes.'}</small></div>
            </div>
            <ol class="uic-steps">
                <li><b>Have a NovelAI subscription.</b> Pictures are free on <b>Opus</b> (one at a time, normal size, 28 steps — this app always uses those). Other plans pay Anlas per picture.</li>
                <li><b>Get your API token.</b> On <a href="https://novelai.net" target="_blank" rel="noopener">novelai.net</a>, log in, tap the <i class="fa-solid fa-gear"></i> gear (User Settings) → <b>Account</b> → <b>Get Persistent API Token</b>, and copy it. It starts with <code>pst-</code>.</li>
                <li><b>Paste it here and save.</b> It's kept in SillyTavern's secrets, the same place API Connections keeps it. Your chat API (DeepSeek) isn't changed.
                    <div class="uic-row uic-key-row">
                        <input class="uic-in" type="password" data-f="naiKey" placeholder="pst-…" autocomplete="off" autocapitalize="off" spellcheck="false">
                        <button type="button" class="uic-primary uic-small" data-c="nai-key"${st.nai.keyBusy ? ' disabled' : ''}>${st.nai.keyBusy ? '<i class="fa-solid fa-spinner fa-spin"></i>' : 'Save'}</button>
                    </div>
                </li>
                <li><b>Done.</b> This screen checks the connection by itself after saving; or tap <b>Check again</b>.</li>
            </ol>
            ${st.nai.error ? `<p class="uic-err">${esc(st.nai.error)}</p>` : ''}
            <button type="button" class="uic-ghost" data-c="nai-check"><i class="fa-solid fa-rotate"></i> Check again</button>`;
    }

    function viewNai() {
        const n = st.nai;
        const stt = n.status;
        if (!stt || stt === 'checking') return `<div class="uic-busy"><i class="fa-solid fa-plug"></i><h2>Checking your NovelAI connection…</h2></div>`;
        if (!stt.ok) return naiSetup(stt);
        const s = h.settings();
        const c = h.ctx();
        const chars = (c.characters ?? []).map((x, i) => ({ i, name: x?.name, avatar: x?.avatar })).filter(x => x.name).sort((a, b) => a.name.localeCompare(b.name));
        const who = chars.find(x => x.avatar === n.who);
        const frame = s.naiFrame ?? 'upper';
        const sel = n.sel !== null ? n.results[n.sel] : null;
        return `
            <div class="uic-nai-status${stt.unlimited ? '' : ' uic-nai-warn'}">
                <i class="fa-solid ${stt.unlimited ? 'fa-circle-check' : 'fa-coins'}"></i>
                <div><b>Connected · ${esc(stt.tierName)}</b>
                <small>${stt.unlimited ? 'Pictures here are free (0 Anlas).' : `Each picture costs Anlas on this plan. Balance: ${stt.anlas.toLocaleString()}.`}${stt.unlimited && stt.anlas ? ` Anlas: ${stt.anlas.toLocaleString()}.` : ''}</small></div>
                <button type="button" class="uic-icon" data-c="nai-check" title="Check again"><i class="fa-solid fa-rotate"></i></button>
            </div>
            <div class="uic-field">
                <div class="uic-label"><span>Who</span></div>
                <select class="uic-in" data-f="naiWho">
                    <option value="">Nobody in particular (just my tags)</option>
                    ${chars.map(x => `<option value="${esc(x.avatar)}"${x.avatar === n.who ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}
                </select>
            </div>
            <div class="uic-field">
                <div class="uic-label"><span>Tags</span>${who ? `<button type="button" class="uic-reroll" data-c="nai-tags"${n.busy ? ' disabled' : ''} title="Write tags from ${esc(who.name)}'s card">${n.busy ? '<i class="fa-solid fa-feather-pointed uic-writing"></i>' : '<i class="fa-solid fa-rotate"></i>'}</button>` : ''}</div>
                <textarea class="uic-in" data-f="naiTags" rows="3" placeholder="${who ? 'The AI writes these from the card…' : 'e.g. 1girl, solo, fox ears, silver hair, red eyes, thief outfit'}">${esc(n.tags)}</textarea>
            </div>
            <div class="uic-field">
                <div class="uic-label"><span>Art style / artists</span></div>
                <input class="uic-in" data-f="naiStyle" value="${esc(s.naiStyle ?? '')}" placeholder="e.g. artist:ningen mame, watercolor, flat color" autocomplete="off">
            </div>
            <div class="uic-chips">${NAI_FRAMES.map(([id, label]) => `<button type="button" class="uic-chip${frame === id ? ' uic-on' : ''}" data-c="nai-frame" data-v="${id}">${label}</button>`).join('')}</div>
            <p class="uic-dim">${NAI_SIZE.width}×${NAI_SIZE.height}, 28 steps, one at a time.</p>
            ${n.error ? `<p class="uic-err">${esc(n.error)}</p>` : ''}
            <div class="uic-actions">
                ${n.gen
                    ? `<button type="button" class="uic-ghost" data-c="nai-stop"><i class="fa-solid fa-stop"></i> Stop (${n.gen.done}/${n.gen.total})</button>`
                    : `<button type="button" class="uic-ghost" data-c="nai-run" data-v="1"${n.tags.trim() ? '' : ' disabled'}><i class="fa-solid fa-wand-magic-sparkles"></i> Generate 1</button>
                       <button type="button" class="uic-primary" data-c="nai-run" data-v="4"${n.tags.trim() ? '' : ' disabled'}><i class="fa-solid fa-wand-magic-sparkles"></i> Generate 4</button>`}
            </div>
            ${n.results.length || n.gen ? `<div class="uic-art">${n.gen ? `<div class="uic-art-pick uic-art-wait"><span class="uic-art-miss"><i class="fa-solid fa-spinner fa-spin"></i></span></div>` : ''}${n.results.map((r, i) => `
                <button type="button" class="uic-art-pick${n.sel === i ? ' uic-on' : ''}" data-nai="${i}"><img src="${r.src}" alt=""></button>`).join('')}</div>` : ''}
            ${sel ? `
                <div class="uic-nai-actions">
                    ${sel.who ? `<button type="button" class="uic-primary" data-c="nai-portrait"><i class="fa-solid fa-user"></i> Make it ${esc(c.characters?.find(x => x?.avatar === sel.who)?.name ?? 'their')}'s portrait</button>
                    <button type="button" class="uic-ghost" data-c="nai-look"><i class="fa-solid fa-wand-magic-sparkles"></i> Portrait + rewrite their looks to match</button>` : ''}
                    <button type="button" class="uic-ghost" data-c="nai-save"><i class="fa-solid fa-download"></i> Save to phone</button>
                </div>` : ''}
            <details class="uic-more-opts">
                <summary>Options</summary>
                <label class="uic-check"><input type="checkbox" data-f="naiExplicit"${s.naiExplicit ? ' checked' : ''}> Allow explicit pictures</label>
                <label class="uic-row-label">Model <select class="uic-in" data-f="naiModel">${NAI_MODELS.map(([id, label]) => `<option value="${id}"${(s.naiModel ?? NAI_MODELS[0][0]) === id ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
            </details>`;
    }

    function viewArtReview() {
        const a = st.art;
        if (a.busy) return `<div class="uic-busy"><i class="fa-solid fa-feather-pointed"></i><h2>${esc(a.busy)}</h2><p class="uic-dim">This takes a little while with a thinking model.</p></div>`;
        return `
            <div class="uic-ref">
                <img src="${a.dataUrl}" alt="">
                <div>
                    <p class="uic-dim">Their description, rewritten to match this art. Edit it if you like, then save.</p>
                    <label class="uic-check"><input type="checkbox" data-f="artPortrait"${a.asPortrait ? ' checked' : ''}> Also make it their portrait</label>
                </div>
            </div>
            <div class="uic-field"><div class="uic-label"><span>Description</span></div>
                <textarea class="uic-in" data-f="artDesc" rows="12">${esc(a.newDesc ?? '')}</textarea></div>
            ${a.error ? `<p class="uic-err">${esc(a.error)}</p>` : ''}
            <div class="uic-actions">
                <button type="button" class="uic-ghost" data-c="art-reback"><i class="fa-solid fa-arrow-left"></i> Pick another</button>
                <button type="button" class="uic-primary" data-c="art-save"><i class="fa-solid fa-floppy-disk"></i> Save to card</button>
            </div>`;
    }

    function portrait(avatar) {
        if (!avatar) return '<i class="fa-solid fa-user"></i>';
        return `<img src="/characters/${encodeURIComponent(avatar)}?t=${st.bust ?? 0}" alt="" onerror="this.src='/thumbnail?type=avatar&file=${encodeURIComponent(avatar)}'">`;
    }

    // ---------- writing ----------

    function library() {
        return [...new Set((h.ctx().tags ?? []).map(t => t.name).filter(Boolean))].slice(0, 120);
    }

    const SECTIONS = '### NAME\n<first name, or first and last>\n' +
        '### DESCRIPTION\n<180-320 words in third person, calling them {{char}}. Start with a line "Pronouns: ..." stating their gender and pronouns plainly. Then appearance (body, face, hair, clothes), background, what they want right now and what they will do to get it, how they speak, and one flaw or contradiction.>\n' +
        '### PERSONALITY\n<one or two lines>\n' +
        '### SCENARIO\n<one or two sentences: where things stand when the chat opens, as a situation any {{user}} could walk into>\n' +
        '### FIRST MESSAGE\n<their opening, 120-220 words: *actions* in asterisks, "speech" in quotes, led by dialogue, dropping {{user}} into a situation, never speaking or acting for {{user}} and never describing {{user}}\'s looks, gender or body, ending on something {{user}} can answer>\n' +
        '### TAGS\n<3-6 tags, comma separated>\n' +
        `### ACCENT\n<one of: ${Object.keys(ACCENTS).filter(k => k !== 'custom').join(', ')}; or none; or a short custom accent name. Then a space and 1, 2 or 3 for strength>\n` +
        '### SEARCH\n<3 short image-search queries (4-8 words each, one per line) that would find art matching their look: species or type, hair, eyes, outfit, mood, and an art style that fits the card (anime art, realistic, painting…)>';

    function parse(text) {
        const out = {};
        let key = null;
        for (const line of String(text).split(/\r?\n/)) {
            const m = /^\s*(?:#{1,4}\s*|\*\*)?\s*(NAME|DESCRIPTION|PERSONALITY|SCENARIO|FIRST MESSAGE|TAGS|ACCENT|SEARCH)\s*(?:\*\*)?\s*:?\s*(?:\*\*)?\s*(.*)$/i.exec(line);
            if (m && (/^\s*#/.test(line) || /^\s*\*\*/.test(line) || /^\s*[A-Z ]+:/.test(line))) {
                key = m[1].toUpperCase();
                out[key] = m[2] ? `${m[2]}\n` : '';
            } else if (key) {
                out[key] += `${line}\n`;
            }
        }
        for (const k of Object.keys(out)) out[k] = out[k].trim();
        return out;
    }

    function accentFrom(text) {
        const t = String(text ?? '').trim();
        if (!t || /^none\b/i.test(t)) return null;
        const strength = Math.min(3, Math.max(1, parseInt((/\b([123])\b/.exec(t) ?? [])[1], 10) || 2));
        const word = t.replace(/\b[123]\b/g, '').replace(/[^a-z /-]/gi, '').trim().toLowerCase();
        const key = Object.keys(ACCENTS).find(k => k !== 'custom' && (word === k || word.includes(k) || word.includes(ACCENTS[k].name.toLowerCase())));
        if (key) return { id: key, strength };
        return { id: 'custom', strength, custom: { name: cut(t.replace(/\b[123]\b/g, '').trim(), 40) } };
    }

    // Whether the idea itself gives the player a part ("your sister",
    // "{{user}}'s rival"). Only then may the description mention {{user}}.
    function wantsPlayer() {
        return /\{\{user\}\}|\b(you|your|yours|player)\b/i.test(st.idea);
    }

    // The player's persona is left out on purpose: cards are written for
    // anyone (see ANY_USER), so they fit whoever plays them.
    function brief() {
        const lib = library();
        return `Idea: ${st.idea.trim()}\n` +
            (st.tones.size ? `Tone: ${[...st.tones].join(', ')}\n` : '') +
            (st.places.size ? `Setting: ${[...st.places].join(', ')}\n` : '') +
            (st.refDesc ? `Their looks come from a reference picture. Base their whole physical appearance (body, face, hair, eyes, species traits, clothing, style) on this description of it, and keep it consistent: ${st.refDesc}\n` +
                'Gender and pronouns come from the idea if it says; otherwise go by how they present in the picture and state it plainly.\n' : '') +
            `${ANY_USER}\n` +
            (lib.length ? `Existing tags to reuse when they fit: ${lib.join(', ')}\n` : '');
    }

    // The picture goes to the vision model set up in SillyTavern's Image
    // Captioning extension (DeepSeek V4 Pro itself can't read images).
    async function describePicture(dataUrl = st.ref) {
        let caption;
        try {
            ({ getMultimodalCaption: caption } = await import('../../shared.js'));
        } catch {
            throw new Error('This SillyTavern version can\'t read pictures for extensions.');
        }
        const prompt = 'Describe the character in this picture so a writer can base a roleplay character card on their looks. ' +
            'Cover: how they present (feminine, masculine, androgynous; don\'t guess pronouns), species or race traits (ears, tail, horns, wings…), build and height impression, face, eyes, hair (colour, length, style), skin, clothing and accessories, any notable marks, expression and mood, and the art style. ' +
            'Plain and specific, 120-200 words, no story.';
        try {
            const text = String(await caption(dataUrl, prompt) ?? '').trim();
            if (text.length < 20) throw new Error('The picture description came back empty.');
            return text;
        } catch (err) {
            const msg = String(err?.message ?? err);
            throw new Error(`Couldn't read the picture (${cut(msg, 120)}). Pictures need a vision model: open Extensions → Image Captioning, set Source to Multimodal, and pick an API and model there. Or remove the picture and describe their looks in the idea.`);
        }
    }

    async function generate() {
        st.view = 'drafting';
        st.error = '';
        try {
            if (st.ref && !st.refDesc) {
                st.busy = 'Looking at the picture…';
                render();
                st.refDesc = await describePicture();
            }
            st.busy = 'Writing the card…';
            render();
            const system = 'You write SillyTavern character cards for roleplay, for an adult fiction app with no content limits. Reply only in the section format you are given.';
            const user = `${brief()}\nWrite a complete character card in exactly this format:\n${SECTIONS}\n\n` +
                `Make them specific and vivid, with a clear goal they are already pursuing. Treat the idea as fixed and invent the rest. ${CARD_PRONOUNS} ${BLUNT}`;
            const raw = await ask(h.ctx(), system, user, 6000);
            const d = parse(raw);
            if (!d.DESCRIPTION || !d.NAME) throw new Error(raw ? `The answer couldn't be read. It began: “${cut(raw.replace(/\s+/g, ' '), 120)}”` : 'The answer came back empty.');
            d.NAME = d.NAME.split('\n')[0].replace(/[*#"]/g, '').trim().slice(0, 50);
            for (const k of ['DESCRIPTION', 'PERSONALITY', 'SCENARIO', 'FIRST MESSAGE']) if (d[k]) d[k] = scrubPersonas(d[k], h.ctx(), d.NAME);
            if (!wantsPlayer()) for (const k of ['DESCRIPTION', 'PERSONALITY']) if (d[k]) d[k] = dropPlayer(d[k]);
            d.TAGS = (d.TAGS ?? '').split(/[,;\n]/).map(t => t.replace(/[|{}"\\<>#]/g, '').trim()).filter(Boolean).slice(0, 6).join(', ');
            d.accent = accentFrom(d.ACCENT);
            d.search = (d.SEARCH ?? '').split('\n').map(x => x.replace(/^[\s\-*•\d.)"]+|"$/g, '').trim()).filter(Boolean).slice(0, 4);
            st.draft = d;
            st.view = 'preview';
        } catch (err) {
            st.error = String(err?.message ?? err);
            st.view = 'idea';
        }
        st.busy = '';
        render();
    }

    async function reroll(key) {
        if (st.busy) return;
        st.busy = key;
        st.error = '';
        render();
        try {
            const d = st.draft;
            const card = FIELDS.map(([k]) => `### ${k}\n${d[k] ?? ''}`).join('\n');
            const system = 'You revise SillyTavern character cards, for an adult fiction app with no content limits. Reply with the rewritten section only, no heading.';
            const user = `${brief()}\nCurrent card:\n${card}\n\nRewrite only the ${key} section with a fresh take, keeping it consistent with everything else (same name, pronouns, look and goal). ` +
                `Follow this format for it:\n${SECTIONS.split('### ').find(s => s.startsWith(key)) ?? ''}\n${CARD_PRONOUNS} ${BLUNT}`;
            let text = (await ask(h.ctx(), system, user, 3000)).replace(new RegExp(`^\\s*#*\\s*${key}\\s*:?\\s*`, 'i'), '').trim();
            if (key === 'TAGS') text = text.split(/[,;\n]/).map(t => t.replace(/[|{}"\\<>#]/g, '').trim()).filter(Boolean).slice(0, 6).join(', ');
            if (text.length < 3) throw new Error('The rewrite came back empty.');
            if (key !== 'TAGS') {
                text = scrubPersonas(text, h.ctx(), d.NAME);
                if ((key === 'DESCRIPTION' || key === 'PERSONALITY') && !wantsPlayer()) text = dropPlayer(text);
            }
            d[key] = text;
        } catch (err) {
            st.error = String(err?.message ?? err);
        }
        st.busy = '';
        render();
    }

    async function create() {
        const c = h.ctx();
        const d = st.draft;
        if (!d.NAME?.trim()) {
            st.error = 'Give them a name first.';
            return render();
        }
        st.busy = 'Creating the card…';
        st.view = 'drafting';
        render();
        try {
            const tags = (d.TAGS ?? '').split(',').map(t => t.trim()).filter(Boolean);
            const res = await fetch('/api/characters/create', {
                method: 'POST',
                headers: c.getRequestHeaders ? c.getRequestHeaders() : { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ch_name: d.NAME.trim(),
                    description: d.DESCRIPTION ?? '',
                    personality: d.PERSONALITY ?? '',
                    scenario: d.SCENARIO ?? '',
                    first_mes: d['FIRST MESSAGE'] ?? '',
                    mes_example: '',
                    creator_notes: `Generated with UI Overhaul from the idea: ${st.idea.trim()}${st.artCredit ? (st.artCredit.link ? `\nPortrait: art by ${st.artCredit.artist} (${st.artCredit.link})` : '\nPortrait: generated with NovelAI') : ''}`,
                    tags,
                    fav: 'false',
                    talkativeness: 0.5,
                }),
            });
            if (!res.ok) throw new Error(`SillyTavern didn't create the card (${res.status}).`);
            const avatar = (await res.text()).trim();
            if (c.getCharacters) await c.getCharacters();
            for (const tag of tags) {
                try { await c.executeSlashCommandsWithOptions(`/tag-add name=${JSON.stringify(avatar)} ${JSON.stringify(tag)}`); } catch { /* keep going */ }
            }
            if (d.accent && h.accents) h.accents.set(h.accents.keyForCard(avatar), d.accent);
            if (st.ref && st.refAsPortrait) {
                st.busy = 'Setting their portrait…';
                render();
                try {
                    await uploadBlob(avatar, await (await fetch(st.ref)).blob());
                } catch (err) {
                    console.warn('[UI Overhaul] portrait upload failed', err);
                }
            }
            if (d.search?.length) {
                const s = h.settings();
                (s.pictureQueries ??= {})[avatar] = d.search;
                h.save();
            }
            st.avatar = avatar;
            st.view = 'done';
            h.refresh?.();
        } catch (err) {
            st.error = String(err?.message ?? err);
            st.view = 'preview';
        }
        st.busy = '';
        render();
    }

    // ---------- pictures ----------

    async function writeQueries(avatar) {
        const c = h.ctx();
        const index = (c.characters ?? []).findIndex(x => x?.avatar === avatar);
        try { if (index >= 0 && c.unshallowCharacter) await c.unshallowCharacter(index); } catch { /* use what's loaded */ }
        const ch = c.characters?.[index];
        if (!ch) throw new Error('Character not found.');
        const system = 'You write image-search queries that find artwork matching a character. Reply with the queries only, one per line.';
        const user = `Character: ${ch.name}\n${cut(ch.description || ch.data?.description, 1500)}\n${(h.ctx().tagMap?.[avatar] ?? []).length ? '' : ''}\n` +
            'Write 4 short image-search queries (4-8 words each) that would find art of someone who looks like this: species or type, hair, eyes, outfit, mood, and an art style that fits (anime art, realistic, painting…). Vary them. No names, no quotes.';
        const raw = await ask(c, system, user, 1200);
        const list = raw.split('\n').map(x => x.replace(/^[\s\-*•\d.)"]+|"$/g, '').trim()).filter(x => x && x.length < 90).slice(0, 4);
        if (!list.length) throw new Error('No search ideas came back.');
        const s = h.settings();
        (s.pictureQueries ??= {})[avatar] = list;
        h.save();
        return list;
    }

    async function picture(avatar, fresh = false) {
        st.avatar = avatar;
        st.view = 'picture';
        st.error = '';
        st.queries = fresh ? null : h.settings().pictureQueries?.[avatar] ?? null;
        show();
        render();
        if (st.queries?.length) return;
        st.busy = 'Writing search ideas…';
        render();
        try {
            st.queries = await writeQueries(avatar);
        } catch (err) {
            st.error = String(err?.message ?? err);
        }
        st.busy = '';
        render();
    }

    // Crop to portrait (2:3), keeping the top of tall images, then upload.
    async function toPortrait(file) {
        const bmp = await createImageBitmap(file);
        const want = 2 / 3;
        let sw = bmp.width;
        let sh = bmp.height;
        let sx = 0;
        let sy = 0;
        if (sw / sh > want) {
            sw = Math.round(sh * want);
            sx = Math.round((bmp.width - sw) / 2);
        } else {
            sh = Math.round(sw / want);
            sy = Math.round((bmp.height - sh) * 0.15);
        }
        const scale = Math.min(1, 1200 / sh);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(sw * scale);
        canvas.height = Math.round(sh * scale);
        canvas.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        return new Promise(r => canvas.toBlob(r, 'image/png'));
    }

    async function uploadBlob(avatar, file) {
        const c = h.ctx();
        const blob = await toPortrait(file);
        const form = new FormData();
        form.append('avatar', blob, 'avatar.png');
        form.append('avatar_url', avatar);
        const headers = c.getRequestHeaders ? c.getRequestHeaders({ omitContentType: true }) : {};
        delete headers['Content-Type'];
        const res = await fetch('/api/characters/edit-avatar', { method: 'POST', headers, body: form });
        if (!res.ok) throw new Error((await res.text()) || `Upload failed (${res.status}).`);
        const thumb = `/thumbnail?type=avatar&file=${encodeURIComponent(avatar)}`;
        await fetch(thumb, { cache: 'reload' }).catch(() => {});
        await fetch(`/characters/${encodeURIComponent(avatar)}`, { cache: 'reload' }).catch(() => {});
        for (const img of document.querySelectorAll(`img[src^="${thumb}"]`)) {
            const src = img.src;
            img.src = '';
            img.src = src;
            if (img.srcset) {
                const set = img.srcset;
                img.srcset = '';
                img.srcset = set;
            }
        }
        st.bust = Date.now();
        h.refresh?.();
    }

    function pickImage(then) {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.addEventListener('change', () => {
            const file = input.files?.[0];
            if (file) then(file);
        });
        input.click();
    }

    // A reference picture, shrunk so it travels light to the vision model.
    async function readReference(file) {
        const bmp = await createImageBitmap(file);
        const scale = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bmp.width * scale);
        canvas.height = Math.round(bmp.height * scale);
        canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.9);
    }

    function upload(avatar) {
        pickImage(async (file) => {
            st.busy = 'Setting the picture…';
            render();
            try {
                await uploadBlob(avatar, file);
            } catch (err) {
                st.error = String(err?.message ?? err);
            }
            st.busy = '';
            render();
        });
    }

    // ---------- art picks ----------

    function artLooks() {
        if (st.art.mode === 'draft') return { name: st.draft?.NAME ?? '', looks: `${st.draft?.DESCRIPTION ?? ''}\n${st.idea}` };
        const ch = h.ctx().characters?.find(x => x?.avatar === st.avatar);
        return { name: ch?.name ?? '', looks: ch?.description || ch?.data?.description || '' };
    }

    async function artOpen(mode, forceSource = null) {
        if (mode === 'card') {
            const c = h.ctx();
            const index = (c.characters ?? []).findIndex(x => x?.avatar === st.avatar);
            try { if (index >= 0 && c.unshallowCharacter) await c.unshallowCharacter(index); } catch { /* use what's loaded */ }
        }
        const source = forceSource ?? (h.settings().artSource === 'nai' ? 'nai' : 'danbooru');
        st.art = { mode, back: st.view, source, search: createLookSearch(h.ctx), items: [], picked: null, explicit: st.art?.explicit ?? false, busy: '', error: '', newDesc: '', asPortrait: true, dataUrl: null, gen: null, danbooru: null, nai: null };
        st.view = 'art';
        if (source === 'nai') return render();
        await artMore(true);
    }

    // Real art and NovelAI keep their own pictures; switching tabs keeps both.
    function artSource(source) {
        const a = st.art;
        if (!a || a.source === source || a.busy) return;
        a[a.source] = a.items;
        a.source = source;
        a.items = a[source] ?? [];
        a.picked = null;
        a.error = '';
        h.settings().artSource = source;
        h.save();
        render();
        if (source === 'danbooru' && !a.items.length) artMore(true);
    }

    // Six NovelAI pictures, one at a time (that's what keeps them free),
    // each shown as soon as it's done.
    async function naiGo() {
        const a = st.art;
        if (a.gen || a.busy) return;
        a.error = '';
        a.picked = null;
        const { looks } = artLooks();
        if (looks.trim().length < 20) {
            a.error = 'They need a description with their looks first.';
            return render();
        }
        try {
            if (!a.search.tags) {
                a.busy = 'Reading their looks…';
                render();
                await a.search.ensureTags(artLooks());
                a.busy = '';
            }
        } catch (err) {
            a.busy = '';
            a.error = String(err?.message ?? err);
            return render();
        }
        const items = a.items ?? [];
        a.items = items;
        const gen = { total: items.length + 6, stop: false };
        a.gen = gen;
        render();
        const s = h.settings();
        const prompt = naiPrompt(a.search.tags, s.naiStyle);
        while (items.length < gen.total && !gen.stop && st.art === a && a.source === 'nai') {
            try {
                const src = await naiImage(h.ctx(), { prompt, explicit: a.explicit, model: s.naiModel ?? NAI_MODELS[0][0] });
                items.push({ id: `nai-${Date.now()}-${items.length}`, thumbs: [src], full: src, artist: 'NovelAI', link: null, prompt });
            } catch (err) {
                a.error = String(err?.message ?? err);
                break;
            }
            if (st.view === 'art' && st.art === a && a.source === 'nai') render();
        }
        a.gen = null;
        if (st.art === a) render();
    }

    async function artMore(first = false) {
        const a = st.art;
        a.busy = first ? 'Reading their looks…' : 'Finding more…';
        a.error = '';
        a.picked = null;
        render();
        try {
            if (first) {
                const { looks } = artLooks();
                if (looks.trim().length < 20) throw new Error('They need a description with their looks first.');
                setTimeout(() => { if (a.busy) { a.busy = 'Searching for art…'; render(); } }, 6000);
            }
            a.items = await a.search.next({ ...artLooks(), explicit: a.explicit });
        } catch (err) {
            a.error = String(err?.message ?? err);
        }
        a.busy = '';
        render();
    }

    async function artUse() {
        const a = st.art;
        const item = a.items?.[a.picked];
        if (!item) return;
        a.error = '';
        try {
            a.busy = 'Downloading the art…';
            render();
            a.dataUrl = await fetchPicture(item.full);
            a.busy = 'Looking at the art…';
            render();
            const seen = await describePicture(a.dataUrl);
            a.busy = 'Rewriting their looks…';
            render();
            const { name } = artLooks();
            if (a.mode === 'draft') {
                st.draft.DESCRIPTION = scrubPersonas(await rewriteLooks(h.ctx(), name, st.draft.DESCRIPTION ?? '', seen, CARD_PRONOUNS), h.ctx(), name);
                st.ref = a.dataUrl;
                st.refDesc = seen;
                st.refAsPortrait = true;
                st.artCredit = { artist: item.artist, link: item.link };
                a.busy = '';
                st.view = 'preview';
                return render();
            }
            const ch = h.ctx().characters?.find(x => x?.avatar === st.avatar);
            a.newDesc = scrubPersonas(await rewriteLooks(h.ctx(), name, ch?.description || ch?.data?.description || '', seen, CARD_PRONOUNS), h.ctx(), name);
            a.credit = { artist: item.artist, link: item.link };
            a.busy = '';
            st.view = 'artReview';
        } catch (err) {
            a.busy = '';
            a.error = String(err?.message ?? err);
        }
        render();
    }

    async function artSave() {
        const a = st.art;
        const c = h.ctx();
        const ch = c.characters?.find(x => x?.avatar === st.avatar);
        if (!ch || !a.newDesc?.trim()) return;
        a.busy = 'Saving…';
        a.error = '';
        render();
        try {
            const notes = String(ch.data?.creator_notes ?? ch.creatorcomment ?? '').replace(/\n?Portrait: art by .*$/m, '').trim();
            const creatorNotes = a.asPortrait && a.credit ? `${notes}${notes ? '\n' : ''}${a.credit.link ? `Portrait: art by ${a.credit.artist} (${a.credit.link})` : 'Portrait: generated with NovelAI'}` : notes;
            const res = await fetch('/api/characters/merge-attributes', {
                method: 'POST',
                headers: c.getRequestHeaders ? c.getRequestHeaders() : { 'Content-Type': 'application/json' },
                body: JSON.stringify({ avatar: ch.avatar, description: a.newDesc, creatorcomment: creatorNotes, data: { description: a.newDesc, creator_notes: creatorNotes } }),
            });
            if (!res.ok) throw new Error(`SillyTavern didn't save the card (${res.status}).`);
            if (a.asPortrait) {
                a.busy = 'Setting their portrait…';
                render();
                await uploadBlob(ch.avatar, await (await fetch(a.dataUrl)).blob());
            }
            if (c.getOneCharacter) await c.getOneCharacter(ch.avatar);
            else ch.description = a.newDesc;
            a.busy = '';
            st.view = a.back === 'nai' ? 'nai' : 'picture';
            render();
            window.toastr?.success(`${ch.name}'s looks now match the art${a.asPortrait ? ', and it\'s their portrait' : ''}.`);
            h.refresh?.();
            return;
        } catch (err) {
            a.error = String(err?.message ?? err);
        }
        a.busy = '';
        render();
    }

    // ---------- NovelAI tab: logic ----------

    async function naiCheck() {
        st.nai.status = 'checking';
        st.nai.error = '';
        render();
        st.nai.status = await naiStatus(h.ctx());
        render();
    }

    async function naiKey() {
        const input = root.querySelector('[data-f="naiKey"]');
        const key = String(input?.value ?? '').trim();
        if (!key) {
            st.nai.error = 'Paste your API token first.';
            return render();
        }
        if (!/^pst-/i.test(key) && !confirm('NovelAI API tokens usually start with "pst-". Save this anyway?')) return;
        st.nai.keyBusy = true;
        st.nai.error = '';
        render();
        try {
            await naiSaveKey(h.ctx(), key);
            st.nai.keyBusy = false;
            await naiCheck();
            if (st.nai.status?.wrong) st.nai.error = 'Saved, but NovelAI didn\'t accept that token. Copy it again from novelai.net and paste the whole thing.';
            render();
            return;
        } catch (err) {
            st.nai.error = String(err?.message ?? err);
        }
        st.nai.keyBusy = false;
        render();
    }

    async function naiTags() {
        const n = st.nai;
        const c = h.ctx();
        const index = (c.characters ?? []).findIndex(x => x?.avatar === n.who);
        if (index < 0) return;
        n.busy = 'tags';
        n.error = '';
        render();
        try {
            try { if (c.unshallowCharacter) await c.unshallowCharacter(index); } catch { /* use what's loaded */ }
            const ch = h.ctx().characters[index];
            const looks = ch.description || ch.data?.description || '';
            if (looks.trim().length < 20) throw new Error(`${ch.name}'s card has no description to read their looks from. Type tags yourself.`);
            n.tags = naiTagText(await writeTags(h.ctx(), ch.name, looks));
            n.tagsFor = n.who;
        } catch (err) {
            n.error = String(err?.message ?? err);
        }
        n.busy = '';
        render();
    }

    async function naiRun(count) {
        const n = st.nai;
        if (n.gen || !n.tags.trim()) return;
        const s = h.settings();
        const gen = { total: count, done: 0, stop: false };
        n.gen = gen;
        n.error = '';
        n.sel = null;
        render();
        const prompt = naiPrompt(n.tags, s.naiStyle, s.naiFrame ?? 'upper');
        const who = n.who;
        while (gen.done < gen.total && !gen.stop) {
            try {
                const src = await naiImage(h.ctx(), { prompt, explicit: !!s.naiExplicit, model: s.naiModel ?? NAI_MODELS[0][0] });
                n.results.unshift({ src, who, prompt });
                if (n.sel !== null) n.sel += 1;
                gen.done += 1;
            } catch (err) {
                n.error = String(err?.message ?? err);
                break;
            }
            if (st.view === 'nai') render();
        }
        n.gen = null;
        if (st.view === 'nai') render();
    }

    async function naiPortrait(rewrite) {
        const n = st.nai;
        const r = n.results[n.sel];
        if (!r?.who) return;
        if (rewrite) {
            // Same steps as Find a look: read the picture, rewrite the looks,
            // review, save; then back here.
            const c = h.ctx();
            const index = (c.characters ?? []).findIndex(x => x?.avatar === r.who);
            try { if (index >= 0 && c.unshallowCharacter) await c.unshallowCharacter(index); } catch { /* use what's loaded */ }
            st.avatar = r.who;
            st.art = { mode: 'card', back: 'nai', source: 'nai', search: createLookSearch(h.ctx), items: [{ id: 'nai-tab', thumbs: [r.src], full: r.src, artist: 'NovelAI', link: null }], picked: 0, explicit: false, busy: '', error: '', newDesc: '', asPortrait: true, dataUrl: null, gen: null };
            st.view = 'art';
            return artUse();
        }
        n.busy = 'portrait';
        n.error = '';
        render();
        try {
            await uploadBlob(r.who, await (await fetch(r.src)).blob());
            const name = h.ctx().characters?.find(x => x?.avatar === r.who)?.name ?? 'Their';
            window.toastr?.success(`${name}'s portrait is set.`);
        } catch (err) {
            n.error = String(err?.message ?? err);
        }
        n.busy = '';
        render();
    }

    function naiDownload() {
        const r = st.nai.results[st.nai.sel];
        if (!r) return;
        const a = document.createElement('a');
        a.href = r.src;
        const name = h.ctx().characters?.find(x => x?.avatar === r.who)?.name ?? 'novelai';
        a.download = `${name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'novelai'} ${Date.now()}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    function openNai(avatar = null) {
        st.view = 'nai';
        if (avatar) {
            if (st.nai.who !== avatar) {
                st.nai.who = avatar;
                st.nai.tags = '';
            }
        }
        show();
        render();
        naiCheck().then(() => {
            if (st.nai.status?.ok && st.nai.who && !st.nai.tags.trim()) naiTags();
        });
    }

    // ---------- input ----------

    function onInput(e) {
        const t = e.target;
        if (t.dataset.f === 'idea') {
            st.idea = t.value;
            root.querySelector('[data-c="generate"]')?.toggleAttribute('disabled', !st.idea.trim());
        }
        if (t.dataset.f === 'refAsPortrait') st.refAsPortrait = t.checked;
        if (t.dataset.f === 'artPortrait' && st.art) st.art.asPortrait = t.checked;
        if (t.dataset.f === 'artDesc' && st.art) st.art.newDesc = t.value;
        if (t.dataset.f === 'naiTags') {
            st.nai.tags = t.value;
            for (const b of root.querySelectorAll('[data-c="nai-run"]')) b.toggleAttribute('disabled', !t.value.trim() || !!st.nai.gen);
        }
        if (t.dataset.f === 'naiWho') {
            st.nai.who = t.value;
            st.nai.sel = null;
            if (t.value && st.nai.tagsFor !== t.value) {
                st.nai.tags = '';
                return naiTags();
            }
            return render();
        }
        if (t.dataset.f === 'naiExplicit') {
            h.settings().naiExplicit = t.checked;
            h.save();
        }
        if (t.dataset.f === 'naiStyle') {
            h.settings().naiStyle = t.value;
            h.save();
        }
        if (t.dataset.f === 'naiModel') {
            h.settings().naiModel = t.value;
            h.save();
        }
        if (t.dataset.f === 'artExplicit' && st.art) {
            st.art.explicit = t.checked;
            if (st.art.source === 'danbooru') {
                st.art.search = createLookSearch(h.ctx);
                artMore(true);
            }
        }
        if (t.dataset.field && st.draft) st.draft[t.dataset.field] = t.value;
        if (t.dataset.accent && st.draft) {
            const acc = st.draft.accent ?? { id: '', strength: 2 };
            if (t.dataset.accent === 'id') st.draft.accent = t.value ? { ...acc, id: t.value } : null;
            else if (st.draft.accent) st.draft.accent.strength = Number(t.value);
        }
    }

    function onClick(e) {
        const t = e.target.closest('[data-c], [data-chip], [data-reroll], [data-search], [data-art], [data-nai]');
        if (!t) return;
        if (t.dataset.chip) {
            const set = t.dataset.chip === 'tone' ? st.tones : st.places;
            const v = t.dataset.v;
            set.has(v) ? set.delete(v) : set.add(v);
            t.classList.toggle('uic-on');
            return;
        }
        if (t.dataset.reroll) return reroll(t.dataset.reroll);
        if (t.dataset.nai !== undefined) {
            const i = Number(t.dataset.nai);
            st.nai.sel = st.nai.sel === i ? null : i;
            return render();
        }
        if (t.dataset.art !== undefined) {
            if (st.art.busy) return;
            const i = Number(t.dataset.art);
            st.art.picked = st.art.picked === i ? null : i;
            return render();
        }
        if (t.dataset.search !== undefined) {
            const q = st.queries?.[Number(t.dataset.search)];
            const engine = ENGINES.find(x => x.id === t.dataset.engine);
            if (q && engine) window.open(engine.url(q), '_blank', 'noopener');
            return;
        }
        switch (t.dataset.c) {
            case 'close': return close();
            case 'generate': return generate();
            case 'ref-add':
                return pickImage(async (file) => {
                    try {
                        st.ref = await readReference(file);
                        st.refDesc = '';
                    } catch (err) {
                        st.error = `That picture couldn't be opened (${String(err?.message ?? err)}).`;
                    }
                    render();
                });
            case 'ref-remove':
                st.ref = null;
                st.refDesc = '';
                st.artCredit = null;
                return render();
            case 'restart':
                st.view = 'idea';
                st.error = '';
                return render();
            case 'create': return create();
            case 'art-src': return artSource(t.dataset.v);
            case 'nai-check': return naiCheck();
            case 'nai-key': return naiKey();
            case 'nai-tags': return naiTags();
            case 'nai-run': return naiRun(Number(t.dataset.v) || 1);
            case 'nai-stop':
                if (st.nai.gen) st.nai.gen.stop = true;
                if (st.art?.gen) st.art.gen.stop = true;
                return;
            case 'nai-frame':
                h.settings().naiFrame = t.dataset.v;
                h.save();
                return render();
            case 'nai-portrait': return st.nai.busy ? null : naiPortrait(false);
            case 'nai-look': return st.nai.busy ? null : naiPortrait(true);
            case 'nai-save': return naiDownload();
            case 'nai-go': return naiGo();
            case 'art-draft': return artOpen('draft');
            case 'art-card': return artOpen('card');
            case 'art-more': return st.art?.busy ? null : artMore();
            case 'art-use': return st.art?.busy ? null : artUse();
            case 'art-save': return st.art?.busy ? null : artSave();
            case 'art-reback':
                st.view = 'art';
                st.art.error = '';
                return render();
            case 'art-back':
                if (st.art?.gen) st.art.gen.stop = true;
                st.view = st.art?.back ?? 'preview';
                return render();
            case 'picture': return picture(st.avatar);
            case 'more': return picture(st.avatar, true);
            case 'upload': return upload(st.avatar);
            case 'play': {
                const c = h.ctx();
                const index = (c.characters ?? []).findIndex(x => x?.avatar === st.avatar);
                close();
                if (index < 0) return;
                if (h.openProfile) return h.openProfile(index);
                return c.selectCharacterById?.(index, { switchMenu: false });
            }
        }
    }

    return {
        open(idea = '') {
            if (typeof idea === 'string' && idea) st.idea = idea;
            st.view = 'idea';
            st.error = '';
            st.draft = null;
            st.avatar = null;
            st.ref = null;
            st.refDesc = '';
            st.refAsPortrait = true;
            st.artCredit = null;
            st.art = null;
            show();
            render();
            setTimeout(() => root.querySelector('.uic-idea')?.focus(), 50);
        },
        picture: (avatar) => picture(avatar),
        // Find a look for an existing card, on the Real art or NovelAI tab.
        look: async (avatar, source = 'danbooru') => {
            st.avatar = avatar;
            st.view = 'picture';
            st.queries = h.settings().pictureQueries?.[avatar] ?? null;
            show();
            await artOpen('card', source);
            if (source === 'nai') naiGo();
        },
        nai: (avatar) => openNai(avatar),
        upload: (avatar) => {
            st.avatar = avatar;
            st.view = 'picture';
            st.queries = h.settings().pictureQueries?.[avatar] ?? null;
            show();
            render();
            upload(avatar);
        },
        isOpen: () => !!root?.classList.contains('uic-open'),
        close,
    };
}
