// Find new cards: searches Chub for cards that match what you like, plus a
// few wildcards from outside your usual tags, and downloads the ones you pick
// through SillyTavern's own link import. Chub's tags come along, matched to
// the spelling of tags you already have.

import { cut } from './ai.js';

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

export function createFinder(h) {
    // h: { ctx, settings, save, escapeHtml, likeCount, tagNamesOf, openProfile(index)? , refresh() }
    const esc = h.escapeHtml;
    let root = null;
    const st = {
        loaded: false, busy: false, error: '', results: [], page: 1,
        taste: [], wild: [], off: new Set(), query: '',
        getting: new Set(), open: null,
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
            nsfw: String(s().finderNsfw !== false), nsfl: 'false', nsfw_only: 'false', min_tokens: '200', ...params,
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
        const left = st.results.filter(x => !imported()[x.fullPath]).length;
        if (left > 5 && !window.confirm(`Download all ${left} cards into your library?`)) return;
        for (const r of st.results.filter(x => !imported()[x.fullPath])) {
            if (!root?.classList.contains('uil-open')) break;
            await get(r.fullPath);
        }
    }

    // ---------- view ----------

    function ensure() {
        if (root) return root;
        root = document.createElement('div');
        root.id = 'uif-root';
        root.addEventListener('click', onClick);
        root.addEventListener('input', (e) => {
            if (e.target.matches('[data-fq]')) st.query = e.target.value;
        });
        root.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && e.target.matches('[data-fq]')) {
                e.preventDefault();
                load();
            }
        });
        document.body.appendChild(root);
        return root;
    }

    function card(r) {
        const done = imported()[r.fullPath];
        const getting = st.getting.has(r.fullPath);
        const open = st.open === r.fullPath;
        const topics = (r.topics ?? []).filter(t => !NOISE.test(t));
        return `
            <div class="uif-card${open ? ' uif-open' : ''}">
                <button type="button" class="uif-pic" data-fopen="${esc(r.fullPath)}">
                    <img src="${esc(r.avatar_url || r.max_res_url || '')}" alt="" loading="lazy" referrerpolicy="no-referrer">
                    <span class="uif-badge uif-${r.kind}">${r.kind === 'wild' ? `<i class="fa-solid fa-dice"></i> ${esc(r.why || 'Wildcard')}` : r.kind === 'search' ? '<i class="fa-solid fa-magnifying-glass"></i> Search' : '<i class="fa-solid fa-heart"></i> Your taste'}</span>
                </button>
                <div class="uif-text">
                    <b>${esc(r.name ?? '')}</b>
                    ${r.tagline ? `<span>${esc(plain(r.tagline, open ? 400 : 90))}</span>` : ''}
                    ${open && r.description ? `<p>${esc(plain(r.description, 600))}</p>` : ''}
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
        const left = st.results.filter(r => !imported()[r.fullPath]).length;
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
                ${st.error ? `<p class="uic-err">${esc(st.error)}</p>` : ''}
                <div class="uif-grid">${st.results.map(card).join('')}</div>
                ${st.busy ? '<div class="uic-busy uif-busy"><i class="fa-solid fa-compass"></i><h2>Looking on Chub…</h2></div>' : ''}
                ${st.results.length && !st.busy ? '<button type="button" class="uic-ghost uif-more" data-f="more">More</button>' : ''}
                <small class="uif-foot">Cards come from chub.ai. Downloads use SillyTavern's own link import.</small>
            </div>`;
        root.querySelector('.uif-body').scrollTop = scroll;
    }

    function onClick(event) {
        const t = event.target.closest('[data-f], [data-ftag], [data-fget], [data-fopen], [data-fnsfw]');
        if (!t) return;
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
            return render();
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
            case 'reroll':
                pickTags();
                return load();
        }
    }

    function close() {
        root?.classList.remove('uil-open');
    }

    return {
        open() {
            ensure().classList.add('uil-open');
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
