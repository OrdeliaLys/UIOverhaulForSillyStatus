// Lorebook generator: writes a SillyTavern lorebook (World Info) with the AI.
//
// 1. Source: a new world from an idea, a character's world, what has come up
//    in the current chat, or new entries for a lorebook you already have.
// 2. Outline: the AI plans the entries (category, title, one line each, and
//    whether it's always on). You tick, rename, cut or add before anything is
//    written.
// 3. Writing: the entries are written a few at a time, as dense reference
//    notes with trigger keywords, so a thinking model never runs out of room.
// 4. Review: edit or reroll any entry, then save. The lorebook can be linked
//    to a character, turned on for this chat, or turned on everywhere.
//
// The draft is kept in settings, so closing the sheet or reloading mid-way
// doesn't lose the work.

import { askRaw, stripThinking, cut, personaInfo, BLUNT } from './ai.js';

const GENRES = ['Fantasy', 'Dark fantasy', 'Sci-fi', 'Modern', 'Supernatural', 'Post-apocalyptic', 'Historical', 'Cyberpunk'];
const FOCUS = ['Races & creatures', 'Kingdoms & factions', 'Places', 'Cultures & customs', 'History', 'Magic & tech', 'People', 'Items', 'Slang'];
const SIZES = [['Small', 10], ['Medium', 20], ['Large', 35]];
const BATCH = 4;

// What a good entry covers, by category.
const GUIDES = [
    [/race|species|creature|monster|beast|girl|folk|kin|people of/i,
        'appearance and body (size, build, colouring, inhuman features), anatomy and inhuman properties (senses, biology, diet, needs, how they mate and reproduce), abilities, how they hunt, fight or survive with concrete tactics, temperament and typical behaviour, society and culture, weaknesses, and how they see and treat humans'],
    [/kingdom|nation|empire|faction|guild|clan|order|realm|state|tribe|house/i,
        'territory, who rules and how power works, its people and culture, army and fighting style, economy, laws and taboos, allies and enemies, and what an outsider notices first'],
    [/place|location|city|town|region|land|dungeon|landmark|area/i,
        'what it looks, sounds and smells like, who lives or rules there, dangers, notable spots, and what goes on there'],
    [/culture|custom|religion|faith|tradition|belief|festival|law/i,
        'customs, beliefs, rituals, etiquette, taboos, attitudes to sex and outsiders, and how it shows in daily life'],
    [/history|event|war|era|age|legend/i,
        'what happened, who was involved, and what it changed that still matters now'],
    [/magic|tech|power|spell|science|system|craft/i,
        'how it works, who can use it, costs and limits, what it looks and feels like in use, and how common it is'],
    [/person|people|character|figure|npc|ruler|hero|villain/i,
        'appearance, role, personality, goals, relationships, how they talk, and what they want from strangers'],
    [/item|artifact|artefact|weapon|object|relic|drug|food/i,
        'what it looks like, what it does, where it comes from, and who wants it'],
    [/slang|term|word|language|phrase/i,
        'what each term means, who uses it, and an example line of use'],
];
const guideFor = (cat) => (GUIDES.find(([re]) => re.test(cat))?.[1]) ?? 'the concrete facts a narrator needs to portray it consistently';

// SillyTavern's default World Info entry fields.
const TEMPLATE = {
    key: [], keysecondary: [], comment: '', content: '', constant: false, vectorized: false, selective: true, selectiveLogic: 0,
    addMemo: true, order: 100, position: 0, disable: false, ignoreBudget: false, excludeRecursion: false, preventRecursion: false,
    matchPersonaDescription: false, matchCharacterDescription: false, matchCharacterPersonality: false, matchCharacterDepthPrompt: false,
    matchScenario: false, matchCreatorNotes: false, delayUntilRecursion: 0, probability: 100, useProbability: true, depth: 4,
    outletName: '', group: '', groupOverride: false, groupWeight: 100, scanDepth: null, caseSensitive: null, matchWholeWords: null,
    useGroupScoring: null, automationId: '', role: 0, sticky: null, cooldown: null, delay: null,
    characterFilterNames: [], characterFilterTags: [], characterFilterExclude: false, triggers: [],
};

const fresh = () => ({
    view: 'idea',
    source: 'idea',      // idea | char | chat | expand
    charAvatar: '',
    expandName: '',
    idea: '',
    genres: [],
    focus: [],
    size: 20,
    title: '',
    premise: '',
    outline: [],         // { cat, title, summary, always, on }
    entries: [],         // { cat, title, summary, keys: [], content, always, open }
    saved: null,         // { name, count, links: [] }
    link: { char: false, chat: false, global: false },
});

export function createLore(h) {
    // h: { ctx, settings, save, escapeHtml, openWorldInfo? }
    const esc = h.escapeHtml;
    let root = null;
    let st = null;
    const run = { busy: '', error: '', stop: false, rerolling: null, adding: false, addTitle: '', addCat: '' };

    function state() {
        if (!st) {
            const saved = h.settings().loreDraft;
            st = saved && typeof saved === 'object' ? { ...fresh(), ...saved } : fresh();
        }
        return st;
    }

    function keep() {
        const s = h.settings();
        s.loreDraft = st;
        h.save();
    }

    // ---------- shell ----------

    function ensure() {
        if (root) return root;
        root = document.createElement('div');
        root.id = 'uil-root';
        root.addEventListener('click', onClick);
        root.addEventListener('input', onInput);
        root.addEventListener('change', onInput);
        document.body.appendChild(root);
        return root;
    }

    function close() {
        root?.classList.remove('uil-open');
    }

    function render() {
        ensure();
        const s = state();
        const views = { idea: viewIdea, outline: viewOutline, review: viewReview, done: viewDone };
        const titles = { idea: 'New lorebook', outline: 'Plan', review: 'Entries', done: 'Saved' };
        const scroll = root.querySelector('.uic-body')?.scrollTop ?? 0;
        root.innerHTML = `
            <header class="uic-top">
                <button type="button" class="uic-icon" data-l="close" title="Close"><i class="fa-solid fa-xmark"></i></button>
                <b>${titles[s.view]}</b>
                ${s.view !== 'idea' && s.view !== 'done' && !run.busy ? '<button type="button" class="uic-icon" data-l="back" title="Back"><i class="fa-solid fa-arrow-left"></i></button>' : '<span></span>'}
            </header>
            <div class="uic-body">${run.busy && !['review'].includes(s.view) ? viewBusy() : views[s.view]()}</div>`;
        const body = root.querySelector('.uic-body');
        if (body && !run.resetScroll) body.scrollTop = scroll;
        run.resetScroll = false;
    }

    function go(view) {
        state().view = view;
        run.error = '';
        run.resetScroll = true;
        keep();
        render();
    }

    // ---------- views ----------

    const chip = (kind, value, on, label = value) =>
        `<button type="button" class="uic-chip${on ? ' uic-on' : ''}" data-chip="${kind}" data-v="${esc(String(value))}">${esc(label)}</button>`;

    function sourceBox() {
        const s = state();
        const c = h.ctx();
        if (s.source === 'char') {
            const list = (c.characters ?? []).filter(ch => ch?.avatar);
            return `<select class="uic-in" data-f="charAvatar">
                <option value="">Choose a character…</option>
                ${list.map(ch => `<option value="${esc(ch.avatar)}"${ch.avatar === s.charAvatar ? ' selected' : ''}>${esc(ch.name)}</option>`).join('')}
            </select>`;
        }
        if (s.source === 'chat') {
            const n = (c.chat ?? []).filter(m => !m.is_system).length;
            return `<p class="uic-dim">${n ? `Uses the last ${Math.min(n, 60)} messages of the chat that's open now.` : 'Open a chat first.'}</p>`;
        }
        if (s.source === 'expand') {
            const names = c.getWorldInfoNames?.() ?? [];
            return `<select class="uic-in" data-f="expandName">
                <option value="">Choose a lorebook…</option>
                ${names.map(n => `<option value="${esc(n)}"${n === s.expandName ? ' selected' : ''}>${esc(n)}</option>`).join('')}
            </select>`;
        }
        return '';
    }

    function ready() {
        const s = state();
        if (s.source === 'idea') return !!s.idea.trim();
        if (s.source === 'char') return !!s.charAvatar;
        if (s.source === 'chat') return (h.ctx().chat ?? []).some(m => !m.is_system && m.mes);
        if (s.source === 'expand') return !!s.expandName;
        return false;
    }

    function viewIdea() {
        const s = state();
        const placeholder = {
            idea: 'e.g. a continent overrun by monster girl races, each with their own kingdom, culture and way of hunting humans',
            char: 'Optional: what to focus on, e.g. "her clan, their enemies and the city she grew up in"',
            chat: 'Optional: anything to add or focus on',
            expand: 'Optional: what\'s missing, e.g. "more races from the northern wastes"',
        }[s.source];
        return `
            <h1>What world is this?</h1>
            <p class="uic-dim">A lorebook holds facts about a world. SillyTavern slips each entry into the prompt when its keywords come up, so the AI stays consistent without everything taking up room all the time.</p>
            <h3>Start from</h3>
            <div class="uic-chips">
                ${chip('source', 'idea', s.source === 'idea', 'An idea')}
                ${chip('source', 'char', s.source === 'char', 'A character')}
                ${chip('source', 'chat', s.source === 'chat', 'This chat')}
                ${chip('source', 'expand', s.source === 'expand', 'Add to a lorebook')}
            </div>
            ${sourceBox()}
            <textarea class="uic-idea" data-f="idea" rows="4" placeholder="${esc(placeholder)}">${esc(s.idea)}</textarea>
            ${s.source !== 'chat' ? `<h3>Genre</h3><div class="uic-chips">${GENRES.map(g => chip('genre', g, s.genres.includes(g))).join('')}</div>` : ''}
            <h3>Focus on <small>(optional)</small></h3>
            <div class="uic-chips">${FOCUS.map(f => chip('focus', f, s.focus.includes(f))).join('')}</div>
            <h3>Size</h3>
            <div class="uic-chips">${SIZES.map(([label, n]) => chip('size', n, s.size === n, `${label} · ~${n}`)).join('')}</div>
            ${run.error ? `<p class="uic-err">${esc(run.error)}</p>` : ''}
            <button type="button" class="uic-primary" data-l="plan"${ready() ? '' : ' disabled'}><i class="fa-solid fa-list-check"></i> Plan the entries</button>
            ${s.outline.length || s.entries.length ? `<button type="button" class="uic-ghost" data-l="resume"><i class="fa-solid fa-arrow-right"></i> Back to your draft${s.title ? ` (${esc(s.title)})` : ''}</button>` : ''}`;
    }

    function viewBusy() {
        const p = run.progress;
        return `<div class="uic-busy"><i class="fa-solid fa-feather-pointed"></i><h2>${esc(run.busy || 'Working…')}</h2>
            ${p ? `<div class="uil-bar"><i style="width:${Math.round(100 * p.done / Math.max(1, p.total))}%"></i></div><p class="uic-dim">${p.done} of ${p.total} written</p>` : '<p class="uic-dim">This takes a little while with a thinking model.</p>'}
            ${p ? `<button type="button" class="uic-ghost" data-l="stop"${run.stop ? ' disabled' : ''}>${run.stop ? 'Stopping after this batch…' : 'Stop after this batch'}</button>` : ''}
        </div>`;
    }

    function groups(list) {
        const map = new Map();
        list.forEach((e, i) => {
            const k = e.cat || 'Other';
            if (!map.has(k)) map.set(k, []);
            map.get(k).push([e, i]);
        });
        return [...map.entries()];
    }

    function viewOutline() {
        const s = state();
        const on = s.outline.filter(e => e.on).length;
        const cats = [...new Set(s.outline.map(e => e.cat))];
        return `
            <div class="uic-field">
                <div class="uic-label"><span>Lorebook name</span></div>
                <input class="uic-in" data-f="title" value="${esc(s.title)}">
            </div>
            <div class="uic-field">
                <div class="uic-label"><span>The world in brief</span></div>
                <textarea class="uic-in" data-f="premise" rows="3">${esc(s.premise)}</textarea>
            </div>
            <p class="uic-dim">Untick what you don't want, rename anything, and pin (<i class="fa-solid fa-thumbtack"></i>) the few entries that should always be in the prompt. Everything else comes up when its keywords are mentioned.</p>
            ${groups(s.outline).map(([cat, items]) => `
                <h3 class="uil-cat">${esc(cat)} <small>${items.filter(([e]) => e.on).length}</small></h3>
                ${items.map(([e, i]) => `
                    <div class="uil-plan${e.on ? '' : ' uil-off'}">
                        <button type="button" class="uil-tick" data-otick="${i}" title="Include">${e.on ? '<i class="fa-solid fa-square-check"></i>' : '<i class="fa-regular fa-square"></i>'}</button>
                        <div class="uil-plan-text">
                            <input class="uil-plan-title" data-otitle="${i}" value="${esc(e.title)}">
                            <small>${esc(e.summary)}</small>
                        </div>
                        <button type="button" class="uil-pin${e.always ? ' uil-on' : ''}" data-opin="${i}" title="Always in the prompt"><i class="fa-solid fa-thumbtack"></i></button>
                    </div>`).join('')}`).join('')}
            <div class="uil-add">
                <input class="uic-in" data-f="addTitle" placeholder="Add an entry, e.g. Harpy Aeries" value="${esc(run.addTitle)}">
                <input class="uic-in uil-add-cat" data-f="addCat" list="uil-cats" placeholder="Category" value="${esc(run.addCat)}">
                <datalist id="uil-cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
                <button type="button" class="uic-ghost" data-l="oadd"${run.addTitle.trim() ? '' : ' disabled'}><i class="fa-solid fa-plus"></i></button>
            </div>
            ${run.error ? `<p class="uic-err">${esc(run.error)}</p>` : ''}
            <div class="uic-actions">
                <button type="button" class="uic-ghost" data-l="plan"><i class="fa-solid fa-rotate"></i> New plan</button>
                <button type="button" class="uic-primary" data-l="write"${on ? '' : ' disabled'}><i class="fa-solid fa-feather-pointed"></i> Write ${on} entr${on === 1 ? 'y' : 'ies'}</button>
            </div>
            ${s.entries.length ? `<button type="button" class="uic-ghost uil-wide" data-l="toreview">See the ${s.entries.length} written so far</button>` : ''}`;
    }

    function viewReview() {
        const s = state();
        const left = s.outline.filter(o => o.on && !s.entries.some(e => same(e.title, o.title))).length;
        const tokens = Math.round(s.entries.reduce((a, e) => a + e.content.length, 0) / 4);
        const always = s.entries.filter(e => e.always);
        const alwaysTokens = Math.round(always.reduce((a, e) => a + e.content.length, 0) / 4);
        const target = s.source === 'expand' ? s.expandName : null;
        return `
            ${run.busy ? viewBusy() : ''}
            <p class="uic-dim">${s.entries.length} entries, about ${tokens.toLocaleString()} tokens in total. ${always.length
                ? `${always.length} always on (about ${alwaysTokens} tokens every reply); the rest only when mentioned.`
                : 'Each one only goes in when its keywords are mentioned.'} Tap one to edit it.</p>
            ${left && !run.busy ? `<button type="button" class="uic-ghost uil-wide" data-l="write"><i class="fa-solid fa-feather-pointed"></i> Write the ${left} still planned</button>` : ''}
            ${groups(s.entries).map(([cat, items]) => `
                <h3 class="uil-cat">${esc(cat)} <small>${items.length}</small></h3>
                ${items.map(([e, i]) => `
                    <div class="uil-entry${e.open ? ' uil-expanded' : ''}">
                        <button type="button" class="uil-entry-head" data-eopen="${i}">
                            <span><b>${esc(e.title)}</b><small>${esc(e.keys.join(', '))}</small></span>
                            ${e.always ? '<i class="fa-solid fa-thumbtack uil-pinned"></i>' : ''}
                            <i class="fa-solid fa-chevron-down uil-chev"></i>
                        </button>
                        ${e.open ? `
                            <div class="uil-entry-body">
                                <label class="uic-label"><span>Title</span></label>
                                <input class="uic-in" data-etitle="${i}" value="${esc(e.title)}">
                                <label class="uic-label"><span>Keywords (comma separated)</span></label>
                                <input class="uic-in" data-ekeys="${i}" value="${esc(e.keys.join(', '))}">
                                <label class="uic-label"><span>Entry</span></label>
                                <textarea class="uic-in" data-econtent="${i}" rows="9">${esc(e.content)}</textarea>
                                <label class="uic-check"><input type="checkbox" data-ealways="${i}"${e.always ? ' checked' : ''}> Always in the prompt</label>
                                <div class="uil-entry-actions">
                                    <button type="button" class="uic-ghost uic-small" data-ereroll="${i}"${run.rerolling !== null || run.busy ? ' disabled' : ''}>${run.rerolling === i ? '<i class="fa-solid fa-feather-pointed uic-writing"></i> Rewriting…' : '<i class="fa-solid fa-rotate"></i> Rewrite'}</button>
                                    <button type="button" class="uic-ghost uic-small" data-eexpand="${i}"${run.rerolling !== null || run.busy ? ' disabled' : ''}><i class="fa-solid fa-up-right-and-down-left-from-center"></i> More detail</button>
                                    <button type="button" class="uic-ghost uic-small uil-danger" data-edel="${i}"><i class="fa-solid fa-trash-can"></i></button>
                                </div>
                            </div>` : ''}
                    </div>`).join('')}`).join('')}
            ${!run.busy ? `<div class="uil-add">
                <input class="uic-in" data-f="addTitle" placeholder="Write another, e.g. Lamia Trade Roads" value="${esc(run.addTitle)}">
                <input class="uic-in uil-add-cat" data-f="addCat" list="uil-cats2" placeholder="Category" value="${esc(run.addCat)}">
                <datalist id="uil-cats2">${[...new Set(s.entries.map(e => e.cat))].map(c => `<option value="${esc(c)}">`).join('')}</datalist>
                <button type="button" class="uic-ghost" data-l="eadd"${run.addTitle.trim() && !run.adding ? '' : ' disabled'}>${run.adding ? '<i class="fa-solid fa-feather-pointed uic-writing"></i>' : '<i class="fa-solid fa-plus"></i>'}</button>
            </div>` : ''}
            ${run.error ? `<p class="uic-err">${esc(run.error)}</p>` : ''}
            ${!run.busy && s.entries.length ? `
                <div class="uil-save">
                    ${target ? `<p>Adds ${s.entries.length} entries to <b>${esc(target)}</b>.</p>` : `
                        <div class="uic-field"><div class="uic-label"><span>Save as</span></div>
                        <input class="uic-in" data-f="title" value="${esc(s.title)}"></div>`}
                    ${linkOptions()}
                    <button type="button" class="uic-primary" data-l="save"><i class="fa-solid fa-book"></i> ${target ? 'Add to lorebook' : 'Save lorebook'}</button>
                </div>` : ''}`;
    }

    function chatIsOpen() {
        const c = h.ctx();
        return !!(c.groupId || (c.characterId !== undefined && c.characterId !== null && c.characterId !== ''));
    }

    function linkOptions() {
        const s = state();
        const ch = linkChar();
        const chatOpen = chatIsOpen();
        return `<div class="uil-links">
            ${ch ? `<label class="uic-check"><input type="checkbox" data-link="char"${s.link.char ? ' checked' : ''}> Link to ${esc(ch.name)} (their lorebook, used in all their chats)</label>` : ''}
            ${chatOpen ? `<label class="uic-check"><input type="checkbox" data-link="chat"${s.link.chat ? ' checked' : ''}> Turn on for this chat</label>` : ''}
            <label class="uic-check"><input type="checkbox" data-link="global"${s.link.global ? ' checked' : ''}> Turn on everywhere</label>
        </div>`;
    }

    // The character a lorebook would be linked to: the source character, or
    // the one in the current one-on-one chat.
    function linkChar() {
        const s = state();
        const c = h.ctx();
        if (s.source === 'char' && s.charAvatar) return c.characters?.find(x => x?.avatar === s.charAvatar) ?? null;
        if (!c.groupId && c.characterId !== undefined && c.characterId !== null && c.characterId !== '') return c.characters?.[c.characterId] ?? null;
        return null;
    }

    function viewDone() {
        const s = state();
        const r = s.saved ?? {};
        return `
            <div class="uic-done">
                <div class="uil-book"><i class="fa-solid fa-book-atlas"></i></div>
                <h1>${esc(r.name ?? '')}</h1>
                <p class="uic-dim">${r.added ? `Added ${r.count} entries.` : `Saved with ${r.count} entries.`}</p>
                ${(r.links ?? []).length ? `<ul class="uil-done-list">${r.links.map(l => `<li><i class="fa-solid fa-check"></i> ${esc(l)}</li>`).join('')}</ul>` : '<p class="uic-dim">It isn\'t turned on anywhere yet. Turn it on in World Info, or link it to a character there.</p>'}
                ${(r.problems ?? []).length ? `<p class="uic-err">${r.problems.map(esc).join('<br>')}</p>` : ''}
                ${h.openWorldInfo ? '<button type="button" class="uic-ghost" data-l="openwi"><i class="fa-solid fa-book-open"></i> Open World Info</button>' : ''}
                <button type="button" class="uic-primary" data-l="another"><i class="fa-solid fa-plus"></i> Make another</button>
                <button type="button" class="uic-ghost" data-l="close">Done</button>
            </div>`;
    }

    // ---------- context for the AI ----------

    function plain(text, n) {
        return cut(String(text ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), n);
    }

    async function sourceContext() {
        const s = state();
        const c = h.ctx();
        if (s.source === 'char') {
            const index = (c.characters ?? []).findIndex(x => x?.avatar === s.charAvatar);
            if (index < 0) throw new Error('That character is gone.');
            try { if (c.unshallowCharacter) await c.unshallowCharacter(index); } catch { /* use what's loaded */ }
            const ch = h.ctx().characters[index];
            const fill = (t) => String(t ?? '').replace(/\{\{char\}\}/gi, ch.name).replace(/\{\{user\}\}/gi, 'the player');
            return `This lorebook is for the world of this character:\nName: ${ch.name}\n` +
                `Description: ${plain(fill(ch.description || ch.data?.description), 2500)}\n` +
                (ch.personality ? `Personality: ${plain(fill(ch.personality), 500)}\n` : '') +
                (ch.scenario ? `Scenario: ${plain(fill(ch.scenario), 600)}\n` : '') +
                (ch.first_mes ? `Opening: ${plain(fill(ch.first_mes), 800)}\n` : '') +
                'Cover what the card mentions or implies but doesn\'t explain: their people or kind, where they come from, the powers, groups, places and customs around them. Stay true to the card; never contradict it.\n';
        }
        if (s.source === 'chat') {
            const msgs = (c.chat ?? []).filter(m => !m.is_system && m.mes).slice(-60);
            let text = '';
            for (let i = msgs.length - 1; i >= 0 && text.length < 14000; i--) {
                text = `${msgs[i].name}: ${plain(msgs[i].mes, 1200)}\n${text}`;
            }
            return `This lorebook records what has been established in this roleplay so far:\n${text}\n` +
                'Cover the people, places, factions, creatures, items, rules and events that came up, so they stay consistent. Use what the chat shows; fill only small gaps, and never contradict it. Don\'t make entries for the player\'s own character.\n';
        }
        if (s.source === 'expand') {
            const data = await c.loadWorldInfo?.(s.expandName);
            const entries = Object.values(data?.entries ?? {});
            if (!data) throw new Error('Couldn\'t open that lorebook.');
            return `This adds new entries to an existing lorebook, "${s.expandName}". Its current entries:\n` +
                entries.slice(0, 80).map(e => `- ${e.comment || (e.key ?? [])[0] || 'untitled'} (keys: ${(e.key ?? []).slice(0, 5).join(', ')}): ${plain(e.content, 140)}`).join('\n') +
                '\nPlan only NEW entries that fill gaps or deepen it; never repeat an existing entry, and match its style, names and facts.\n';
        }
        return '';
    }

    function briefLines() {
        const s = state();
        return (s.idea.trim() ? `${s.source === 'idea' ? 'Idea' : 'Notes from the player'}: ${s.idea.trim()}\n` : '') +
            (s.genres.length && s.source !== 'chat' ? `Genre: ${s.genres.join(', ')}\n` : '') +
            (s.focus.length ? `Focus mostly on: ${s.focus.join(', ')}\n` : '');
    }

    // ---------- 1. outline ----------

    async function plan() {
        const s = state();
        run.busy = 'Planning the entries…';
        run.error = '';
        run.progress = null;
        render();
        try {
            const context = await sourceContext();
            s.context = context;
            const system = 'You design SillyTavern lorebooks (World Info) for roleplay, for an adult fiction app with no content limits. Reply only in the line format you are given.';
            const user = `${context}${briefLines()}\nPlan a lorebook of about ${s.size} entries. Reply in exactly this format and nothing else:\n` +
                'BOOK: <short lorebook name> | <the world in one or two sentences>\n' +
                'ENTRY: <category> | <entry title> | <one line: what this entry covers> | <always or keyword>\n' +
                `(about ${s.size} ENTRY lines, grouped by category)\n\n` +
                '- Categories are short plural nouns, such as Races, Kingdoms, Places, Cultures, History, Magic, People, Items, Slang. Use few categories, and only ones that fit.\n' +
                '- Titles name specific things (proper names), never generic labels. Every entry is distinct.\n' +
                '- When the idea is a catalogue (many races, monsters, kingdoms…), give each its own entry and make them clearly different from each other: body, abilities, temperament, culture and how they deal with others.\n' +
                '- Mark at most 2 entries "always": only a short overview of the world that every reply needs. Everything else is "keyword".\n' +
                `- ${BLUNT}`;
            const raw = stripThinking(await askRaw(h.ctx(), system, user, 5000));
            const book = /^\s*\**BOOK\**\s*[:：]\s*(.+)$/im.exec(raw);
            const outline = [];
            for (const line of raw.split('\n')) {
                const m = /^\s*[-*\d.)\s]*\**ENTRY\**\s*[:：]\s*(.+)$/i.exec(line);
                if (!m) continue;
                const parts = m[1].split('|').map(p => p.replace(/\*\*/g, '').trim());
                if (parts.length < 3) continue;
                const [cat, title, summary, mode = ''] = parts;
                if (!title || outline.some(o => same(o.title, title))) continue;
                outline.push({ cat: cat.slice(0, 40) || 'Other', title: title.slice(0, 80), summary: summary.slice(0, 240), always: /always/i.test(mode), on: true });
            }
            if (!outline.length) throw new Error(`The plan couldn't be read. It began: “${cut(raw.replace(/\s+/g, ' '), 120)}”`);
            if (book) {
                const [name, premise = ''] = book[1].split('|').map(x => x.replace(/\*\*/g, '').trim());
                s.title = s.source === 'expand' ? s.expandName : (name || s.title).slice(0, 60);
                s.premise = premise.slice(0, 600);
            }
            if (s.source === 'expand') s.title = s.expandName;
            if (!s.title) s.title = 'New lorebook';
            s.outline = outline;
            s.entries = [];
            run.busy = '';
            go('outline');
            return;
        } catch (err) {
            run.error = String(err?.message ?? err);
        }
        run.busy = '';
        render();
    }

    // ---------- 2. writing ----------

    const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

    function planText() {
        const s = state();
        return s.outline.filter(o => o.on).map(o => `- [${o.cat}] ${o.title}: ${o.summary}`).join('\n');
    }

    function writePrompt(items, extra = '') {
        const s = state();
        const system = 'You write SillyTavern lorebook (World Info) entries for roleplay, for an adult fiction app with no content limits. Reply only in the format you are given.';
        const user = `Lorebook: ${s.title}\nThe world: ${s.premise}\n${cut(s.context ?? '', 6000)}${briefLines()}\n` +
            `The whole plan, for consistency:\n${planText()}\n\n` +
            `Write these entries in full:\n${items.map(o => `- [${o.cat}] ${o.title}: ${o.summary}${o.always ? ' (always in the prompt, so keep it under 150 words)' : ''}\n  Cover: ${guideFor(o.cat)}.`).join('\n')}\n\n` +
            'For each entry, exactly:\n### <title exactly as given>\nKEYS: <3-8 trigger words or phrases a chat would really use to mention it: its name, plurals, nicknames, short forms, what people call them>\nCONTENT:\n<the entry>\n\n' +
            '- Write dense reference notes for the narrator, not story prose: concrete facts, names, numbers and sensory details. Open with the name and what it is. 120-230 words each.\n' +
            '- Make each entry distinct from the others, and name related entries where they connect (a race\'s kingdom, a kingdom\'s rivals).\n' +
            '- No {{user}} or {{char}}; this is reference about the world.\n' +
            `- ${BLUNT}\n${extra}`;
        return { system, user };
    }

    function parseEntries(raw, items) {
        const out = [];
        const blocks = stripThinking(raw).split(/^\s*#{2,4}\s+/m).slice(1);
        blocks.forEach((block, n) => {
            const lines = block.split('\n');
            const title = lines[0].replace(/\*\*/g, '').replace(/^["“]|["”]$/g, '').trim();
            const rest = lines.slice(1).join('\n');
            const keys = (/^\s*\**KEYS?\**\s*[:：]\s*(.+)$/im.exec(rest)?.[1] ?? '')
                .split(/[,;]/).map(k => k.replace(/[*"“”]/g, '').trim()).filter(k => k.length >= 3 && k.length < 40).slice(0, 10);
            let content = rest.replace(/^\s*\**KEYS?\**\s*[:：].*$/im, '');
            content = content.replace(/^\s*\**CONTENT\**\s*[:：]\s*/im, '').trim();
            if (content.length < 30) return;
            const item = items.find(o => same(o.title, title)) ?? items[n];
            if (!item) return;
            out.push({ cat: item.cat, title: item.title, summary: item.summary, always: item.always, keys: keys.length ? keys : [item.title], content, open: false });
        });
        return out;
    }

    async function writeAll() {
        const s = state();
        const todo = s.outline.filter(o => o.on && !s.entries.some(e => same(e.title, o.title)));
        if (!todo.length) return go('review');
        s.view = 'review';
        run.stop = false;
        run.error = '';
        run.progress = { done: 0, total: todo.length };
        run.busy = 'Writing entries…';
        run.resetScroll = true;
        keep();
        render();
        for (let i = 0; i < todo.length; i += BATCH) {
            if (run.stop) break;
            const items = todo.slice(i, i + BATCH);
            run.busy = `Writing ${items.map(o => o.title).join(', ')}…`;
            render();
            try {
                const { system, user } = writePrompt(items);
                const raw = await askRaw(h.ctx(), system, user, 7000);
                const got = parseEntries(raw, items);
                if (!got.length) throw new Error(`A batch couldn't be read. It began: “${cut(stripThinking(raw).replace(/\s+/g, ' '), 100)}”`);
                for (const e of got) if (!s.entries.some(x => same(x.title, e.title))) s.entries.push(e);
                const missed = items.filter(o => !got.some(e => same(e.title, o.title)));
                if (missed.length) run.error = `Skipped ${missed.map(o => o.title).join(', ')}; tap "Write the … still planned" to try again.`;
            } catch (err) {
                run.error = `Stopped: ${String(err?.message ?? err)} Tap "Write the … still planned" to carry on.`;
                break;
            }
            run.progress.done = Math.min(todo.length, i + items.length);
            keep();
            render();
        }
        run.busy = '';
        run.progress = null;
        run.stop = false;
        keep();
        render();
    }

    async function rewrite(i, more = false) {
        const s = state();
        const e = s.entries[i];
        if (!e || run.rerolling !== null) return;
        run.rerolling = i;
        run.error = '';
        render();
        try {
            const extra = more
                ? `- Expand on this current version: keep every fact in it and add more depth and specifics, up to about 320 words:\n${e.content}\n`
                : `- Write a fresh take, different from this current version:\n${cut(e.content, 1200)}\n`;
            const { system, user } = writePrompt([e], extra);
            const [got] = parseEntries(await askRaw(h.ctx(), system, user, 5000), [e]);
            if (!got) throw new Error('The rewrite couldn\'t be read.');
            s.entries[i] = { ...got, keys: (more ? [...e.keys, ...got.keys.filter(k => !e.keys.some(x => x.toLowerCase() === k.toLowerCase()))] : got.keys).slice(0, 12), title: e.title, cat: e.cat, always: e.always, open: true };
            keep();
        } catch (err) {
            run.error = String(err?.message ?? err);
        }
        run.rerolling = null;
        render();
    }

    async function addEntry() {
        const s = state();
        const title = run.addTitle.trim();
        if (!title || run.adding) return;
        const cat = run.addCat.trim() || 'Other';
        if (s.view === 'outline') {
            s.outline.push({ cat, title, summary: 'Added by you', always: false, on: true });
            run.addTitle = '';
            keep();
            return render();
        }
        run.adding = true;
        run.error = '';
        render();
        try {
            const item = { cat, title, summary: 'Added by the player; work out what it is from its name and the world.', always: false };
            const { system, user } = writePrompt([item]);
            const [got] = parseEntries(await askRaw(h.ctx(), system, user, 5000), [item]);
            if (!got) throw new Error('The entry couldn\'t be read.');
            s.entries.push({ ...got, open: true });
            run.addTitle = '';
            keep();
        } catch (err) {
            run.error = String(err?.message ?? err);
        }
        run.adding = false;
        render();
    }

    // ---------- 3. saving ----------

    function uniqueName(name, names) {
        let n = name.trim().replace(/[\\/:*?"<>|]/g, '').slice(0, 60) || 'New lorebook';
        if (!names.includes(n)) return n;
        for (let i = 2; ; i++) if (!names.includes(`${n} (${i})`)) return `${n} (${i})`;
    }

    async function saveBook() {
        const s = state();
        const c = h.ctx();
        if (!c.saveWorldInfo) {
            run.error = 'This version of SillyTavern can\'t save lorebooks from extensions. Update SillyTavern and try again.';
            return render();
        }
        run.busy = 'Saving…';
        render();
        const links = [];
        const problems = [];
        try {
            const names = c.getWorldInfoNames?.() ?? [];
            const adding = s.source === 'expand' && names.includes(s.expandName);
            const name = adding ? s.expandName : uniqueName(s.title, names);
            const data = adding ? structuredClone(await c.loadWorldInfo(name)) : { entries: {} };
            data.entries ??= {};
            let uid = Math.max(-1, ...Object.keys(data.entries).map(Number).filter(Number.isFinite)) + 1;
            for (const e of s.entries) {
                data.entries[uid] = {
                    ...structuredClone(TEMPLATE),
                    uid,
                    displayIndex: uid,
                    key: e.keys.length ? e.keys : [e.title],
                    comment: e.title,
                    content: e.content,
                    constant: !!e.always,
                    order: e.always ? 90 : 100,
                };
                uid++;
            }
            await c.saveWorldInfo(name, data, true);
            try { await c.updateWorldInfoList?.(); } catch { /* list refreshes on reload */ }

            const ch = linkChar();
            if (ch && s.link.char) {
                try {
                    const res = await fetch('/api/characters/merge-attributes', {
                        method: 'POST',
                        headers: c.getRequestHeaders ? c.getRequestHeaders() : { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ avatar: ch.avatar, data: { extensions: { world: name } } }),
                    });
                    if (!res.ok) throw new Error(String(res.status));
                    if (c.getOneCharacter) await c.getOneCharacter(ch.avatar);
                    links.push(`Linked to ${ch.name}`);
                } catch (err) {
                    problems.push(`Couldn't link it to ${ch.name} (${err?.message ?? err}).`);
                }
            }
            if (s.link.chat && chatIsOpen()) {
                try {
                    const meta = h.ctx().chatMetadata;
                    meta.world_info = name;
                    await (c.saveMetadata ? c.saveMetadata() : c.saveMetadataDebounced?.());
                    links.push('On for this chat');
                } catch (err) {
                    problems.push(`Couldn't turn it on for this chat (${err?.message ?? err}).`);
                }
            }
            if (s.link.global) {
                try {
                    await c.executeSlashCommandsWithOptions(`/world silent=true ${JSON.stringify(name)}`);
                    links.push('On everywhere');
                } catch (err) {
                    problems.push(`Couldn't turn it on everywhere (${err?.message ?? err}).`);
                }
            }
            s.saved = { name, count: s.entries.length, added: adding, links, problems };
            run.busy = '';
            go('done');
            return;
        } catch (err) {
            run.error = `Couldn't save: ${String(err?.message ?? err)}`;
        }
        run.busy = '';
        render();
    }

    // ---------- events ----------

    function onClick(event) {
        const t = event.target.closest('[data-l], [data-chip], [data-otick], [data-opin], [data-eopen], [data-ereroll], [data-eexpand], [data-edel]');
        if (!t) return;
        const s = state();
        if (t.dataset.chip) {
            const v = t.dataset.v;
            if (t.dataset.chip === 'source') {
                s.source = v;
                s.link = { char: v === 'char', chat: v === 'chat', global: false };
            }
            if (t.dataset.chip === 'size') s.size = Number(v);
            if (t.dataset.chip === 'genre') s.genres = s.genres.includes(v) ? s.genres.filter(x => x !== v) : [...s.genres, v];
            if (t.dataset.chip === 'focus') s.focus = s.focus.includes(v) ? s.focus.filter(x => x !== v) : [...s.focus, v];
            keep();
            return render();
        }
        if (t.dataset.otick !== undefined) {
            const o = s.outline[Number(t.dataset.otick)];
            o.on = !o.on;
            keep();
            return render();
        }
        if (t.dataset.opin !== undefined) {
            const o = s.outline[Number(t.dataset.opin)];
            o.always = !o.always;
            keep();
            return render();
        }
        if (t.dataset.eopen !== undefined) {
            const e = s.entries[Number(t.dataset.eopen)];
            e.open = !e.open;
            return render();
        }
        if (t.dataset.ereroll !== undefined) return rewrite(Number(t.dataset.ereroll));
        if (t.dataset.eexpand !== undefined) return rewrite(Number(t.dataset.eexpand), true);
        if (t.dataset.edel !== undefined) {
            s.entries.splice(Number(t.dataset.edel), 1);
            keep();
            return render();
        }
        switch (t.dataset.l) {
            case 'close': return close();
            case 'back': return go(s.view === 'review' ? 'outline' : 'idea');
            case 'plan': return plan();
            case 'resume': return go(s.entries.length ? 'review' : 'outline');
            case 'write': return writeAll();
            case 'toreview': return go('review');
            case 'stop':
                run.stop = true;
                return render();
            case 'oadd':
            case 'eadd': return addEntry();
            case 'save': return saveBook();
            case 'another': {
                const keepSource = { source: s.source, charAvatar: s.charAvatar };
                st = { ...fresh(), ...keepSource };
                keep();
                return go('idea');
            }
            case 'openwi':
                close();
                return h.openWorldInfo?.();
        }
    }

    function onInput(event) {
        const t = event.target;
        const s = state();
        if (t.dataset.f) {
            if (t.dataset.f === 'addTitle' || t.dataset.f === 'addCat') {
                run[t.dataset.f] = t.value;
                const btn = root.querySelector('[data-l=oadd], [data-l=eadd]');
                if (btn) btn.disabled = !run.addTitle.trim() || run.adding;
                return;
            }
            s[t.dataset.f] = t.value;
            if (event.type === 'change' && (t.dataset.f === 'charAvatar' || t.dataset.f === 'expandName')) {
                keep();
                return render();
            }
            const btn = root.querySelector('[data-l=plan].uic-primary');
            if (btn) btn.disabled = !ready();
            keep();
            return;
        }
        if (t.dataset.link) {
            s.link[t.dataset.link] = t.checked;
            return keep();
        }
        if (t.dataset.otitle !== undefined) {
            s.outline[Number(t.dataset.otitle)].title = t.value;
            return keep();
        }
        const i = Number(t.dataset.etitle ?? t.dataset.ekeys ?? t.dataset.econtent ?? t.dataset.ealways);
        const e = s.entries[i];
        if (!e) return;
        if (t.dataset.etitle !== undefined) e.title = t.value;
        if (t.dataset.ekeys !== undefined) e.keys = t.value.split(',').map(k => k.trim()).filter(Boolean);
        if (t.dataset.econtent !== undefined) e.content = t.value;
        if (t.dataset.ealways !== undefined) {
            e.always = t.checked;
            keep();
            return render();
        }
        keep();
    }

    // ---------- public ----------

    return {
        // spec: { source: 'idea'|'char'|'chat'|'expand', avatar? }
        open(spec = {}) {
            const s = state();
            if (!run.busy) {
                const differs = !!spec.source && (spec.source !== s.source || (!!spec.avatar && spec.avatar !== s.charAvatar));
                const hasWork = s.view !== 'done' && (s.outline.length > 0 || s.entries.length > 0);
                if (s.view === 'done' || (differs && (!hasWork || window.confirm(`Start a new lorebook? Your draft "${s.title || 'untitled'}" will be discarded.`)))) {
                    st = fresh();
                    if (spec.source) st.source = spec.source;
                    if (spec.avatar) st.charAvatar = spec.avatar;
                    if (spec.source === 'chat') st.link = { char: false, chat: true, global: false };
                    if (spec.source === 'char') st.link = { char: true, chat: false, global: false };
                }
            }
            ensure().classList.add('uil-open');
            run.resetScroll = true;
            keep();
            render();
        },
        isOpen: () => !!root?.classList.contains('uil-open'),
        close,
    };
}
