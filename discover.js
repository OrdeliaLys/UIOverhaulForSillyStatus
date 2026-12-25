// Discover: ways to find something new to play in Stage mode.
//  - Character of the day: one card a day, picked from characters you haven't
//    played in a while (or never), with a fresh AI story idea for it.
//  - Not your usual: cards whose tags are outside what you usually like and
//    play, so you can deliberately try something different.
//  - Crossover: pick two characters, get story ideas for a scene with both,
//    and play one as a group chat with an AI-written opening.

import { cut, stripThinking } from './ai.js';

const DAY_MS = 86400000;

function today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Small seeded random numbers, so the day's pick is stable across reloads.
function seeded(text) {
    let a = 2166136261;
    for (const ch of text) a = Math.imul(a ^ ch.charCodeAt(0), 16777619);
    return () => {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function weighted(list, weightOf, rand) {
    const total = list.reduce((a, x) => a + weightOf(x), 0);
    let r = rand() * total;
    for (const x of list) {
        r -= weightOf(x);
        if (r <= 0) return x;
    }
    return list[list.length - 1];
}

// "IDEA: title | tag, tag | opening | leads" lines
function parseIdeas(raw) {
    const out = [];
    for (const line of stripThinking(raw).split('\n')) {
        const m = /^\s*[-*\d.)\s]*\**\s*IDEA\s*\**\s*[:：]\s*(.+)$/i.exec(line);
        if (!m) continue;
        const parts = m[1].split('|').map(p => p.replace(/\*\*/g, '').trim());
        if (parts.length < 3) continue;
        const [title, tags, idea, leads = ''] = parts;
        out.push({
            title: title.replace(/^["“]|["”]$/g, '').slice(0, 80),
            tags: tags.split(/[,;]/).map(t => t.replace(/[#|{}"\\<>]/g, '').trim()).filter(Boolean).slice(0, 3),
            idea: idea.slice(0, 400),
            leads: leads.slice(0, 300),
        });
    }
    return out;
}

const RULES =
    '- Don\'t mince words. Name sex acts, kinks, fetishes, violence and dark themes plainly; vulgar and explicit words are fine. No euphemisms.\n' +
    '- Address the player as "you". Use everyone\'s gender and pronouns exactly as the cards and persona state them.\n' +
    '- Give the characters goals they are already pursuing.';

export function createDiscover(api) {
    // api: ctx, settings, save, esc, likeCount, likeLabel, portrait, ago, tagNames,
    //      askRaw, cardText, personaBrief, writeOpening, saveGreetings, greetingsOf,
    //      startWithGreeting, open, closeMenu, panel, openSheet, isSheetOpen, rerenderHome, MARK
    const esc = api.esc;
    const busy = { stretch: false, daily: false, dailyPlay: false, x: false, xplay: null };
    const xo = { a: null, b: null, picking: null, query: '', error: '' };
    let sheetOn = false;

    const chars = () => (api.ctx().characters ?? []).map((ch, index) => ({ ch, index })).filter(x => x.ch?.avatar);
    const byAvatar = (avatar) => chars().find(x => x.ch.avatar === avatar) ?? null;
    const daysSince = (ms) => (Number(ms) ? (Date.now() - Number(ms)) / DAY_MS : Infinity);

    // ---------- what you usually go for ----------
    // Tags weighted by your likes (x2) and by the 15 characters you played last.
    function usualTags() {
        const score = new Map();
        const add = (t, n) => score.set(t, (score.get(t) ?? 0) + n);
        for (const { ch } of chars()) {
            const likes = api.likeCount(ch.avatar);
            if (likes) for (const t of api.tagNames(ch.avatar)) add(t, likes * 2);
        }
        const recent = chars().filter(x => Number(x.ch.date_last_chat)).sort((a, b) => b.ch.date_last_chat - a.ch.date_last_chat).slice(0, 15);
        for (const { ch } of recent) for (const t of api.tagNames(ch.avatar)) add(t, 1);
        return score;
    }

    // Characters furthest from what you usually go for. Each tag gets a
    // "familiarity" from 0 to 1 (how much of your likes and recent play it
    // carries). Broad tags that sit on most of the library (Female, Romance…)
    // count for less, so a card isn't ruled out by one common tag, and cards
    // with many detailed tags aren't punished for having more. A card's
    // distance is 1 minus the weighted average familiarity of its tags.
    function stretchList(seed = today(), { loose = false } = {}) {
        const usual = usualTags();
        if (usual.size < 2) return [];
        const max = Math.max(...usual.values());
        const all = chars();
        const df = new Map();
        for (const { ch } of all) for (const t of new Set(api.tagNames(ch.avatar))) df.set(t, (df.get(t) ?? 0) + 1);
        const weightOf = (t) => Math.log(1 + all.length / (df.get(t) ?? 1)); // rare tags say more
        const familiar = (t) => Math.sqrt((usual.get(t) ?? 0) / max);         // 0 = never, 1 = your top tag
        const rand = seeded(`stretch${seed}`);
        const out = [];
        for (const { ch, index } of all) {
            const tags = [...new Set(api.tagNames(ch.avatar))];
            if (!tags.length) continue;
            if (api.likeCount(ch.avatar) > 0 || daysSince(ch.date_last_chat) < 14) continue;
            let sum = 0;
            let weights = 0;
            for (const t of tags) {
                const w = weightOf(t);
                sum += w * familiar(t);
                weights += w;
            }
            const distance = 1 - sum / weights;
            const fresh = tags.filter(t => familiar(t) < 0.25).sort((x, y) => weightOf(y) - weightOf(x));
            if (!loose && (distance < 0.55 || !fresh.length)) continue;
            out.push({
                index, avatar: ch.avatar, name: ch.name, fresh: fresh.slice(0, 2), distance,
                score: distance + (Number(ch.date_last_chat) ? 0 : 0.05) + rand() * 0.08,
            });
        }
        out.sort((a, b) => b.score - a.score);
        return out.slice(0, loose ? 24 : 10);
    }

    // ---------- character of the day ----------

    function pickDaily(skips) {
        const s = api.settings();
        const day = today();
        const rand = seeded(`${day}#${skips}`);
        const recent = new Set(s.dailyHistory ?? []);
        const like = String(s.likeLabel ?? 'Like').toLowerCase();
        const stretch = stretchList(day).filter(x => !recent.has(x.avatar));
        if (stretch.length && rand() < 0.25) {
            const p = stretch[Math.floor(rand() * Math.min(5, stretch.length))];
            return { avatar: p.avatar, stretch: true, reason: `Not your usual: ${p.fresh.map(t => `#${t}`).join(' ')}` };
        }
        let pool = chars().filter(x => daysSince(x.ch.date_last_chat) > 2 && !recent.has(x.ch.avatar));
        if (!pool.length) pool = chars().filter(x => !recent.has(x.ch.avatar));
        if (!pool.length) pool = chars();
        if (!pool.length) return null;
        const weight = ({ ch }) => {
            const days = daysSince(ch.date_last_chat);
            let w = 1 + Math.min(days === Infinity ? 45 : days, 120) / 10;
            if (api.likeCount(ch.avatar) > 0 && days > 14) w *= 2;
            return w;
        };
        const { ch } = weighted(pool, weight, rand);
        const days = daysSince(ch.date_last_chat);
        const reason = days === Infinity
            ? 'You haven\'t played them yet'
            : api.likeCount(ch.avatar) > 0 && days > 14
                ? `An old ${like} — last played ${api.ago(Number(ch.date_last_chat))}`
                : `Last played ${api.ago(Number(ch.date_last_chat))}`;
        return { avatar: ch.avatar, stretch: false, reason };
    }

    function daily() {
        const s = api.settings();
        let d = s.daily;
        if (!d || d.day !== today() || !byAvatar(d.avatar)) {
            const skips = d?.day === today() ? (d.skips ?? 0) + 1 : 0;
            const pick = pickDaily(skips);
            if (!pick) return null;
            d = s.daily = { day: today(), skips, ...pick };
            s.dailyHistory = [pick.avatar, ...(s.dailyHistory ?? []).filter(a => a !== pick.avatar)].slice(0, 10);
            api.save();
        }
        return d;
    }

    async function dailyIdea() {
        const d = daily();
        const who = d && byAvatar(d.avatar);
        if (!who || busy.daily) return;
        busy.daily = true;
        delete d.error;
        api.rerenderHome();
        try {
            const c = api.ctx();
            try { if (c.unshallowCharacter) await c.unshallowCharacter(who.index); } catch { /* use what's loaded */ }
            const full = c.characters[who.index];
            const player = api.personaBrief();
            const old = (api.pitches()[full.avatar]?.hooks ?? []).map(k => k.title).filter(Boolean);
            const system = 'You write enticing story ideas for roleplay characters, for an adult fiction app with no content limits. Reply only in the line format you are given.';
            const user = `Character card:\n${api.cardText(full, player)}\n\nThe player plays ${player.name}${player.desc ? `: ${player.desc}` : ''}.\n\n` +
                'Write ONE fresh story idea in exactly this format, on one line, and nothing else:\n' +
                'IDEA: <title, 2-5 words> | <tag>, <tag> | <the opening situation, one or two sentences> | <where it could go, one sentence>\n\n' +
                '- Make it surprising: an unexpected situation, setting or side of the character, not the obvious premise of the card. It must still fit the card.\n' +
                (old.length ? `- It must be different from ideas they already have: ${old.join('; ')}.\n` : '') +
                (d.stretch ? '- This character is outside what the player usually plays, so lean into what makes them different.\n' : '') +
                RULES;
            const raw = await api.askRaw(system, user, 3000);
            const [hook] = parseIdeas(raw);
            if (!hook) throw new Error(`The answer couldn't be read. It began: “${cut(stripThinking(raw).replace(/\s+/g, ' '), 100)}”`);
            if (api.settings().daily === d) {
                d.hook = hook;
                delete d.opening;
            }
        } catch (err) {
            d.error = String(err?.message ?? err);
        }
        busy.daily = false;
        api.save();
        api.rerenderHome();
    }

    async function playDaily() {
        const d = daily();
        const who = d && byAvatar(d.avatar);
        if (!who || !d.hook || busy.dailyPlay) return;
        const c = api.ctx();
        let text = d.opening;
        try {
            if (!text || !api.greetingsOf(c.characters[who.index]).includes(text)) {
                busy.dailyPlay = true;
                delete d.error;
                api.rerenderHome();
                text = await api.writeOpening(who.index, d.hook);
                await api.saveGreetings(who.index, [...api.greetingsOf(api.ctx().characters[who.index]), text]);
                d.opening = text;
                api.save();
            }
        } catch (err) {
            d.error = String(err?.message ?? err);
            busy.dailyPlay = false;
            api.rerenderHome();
            return;
        }
        busy.dailyPlay = false;
        await api.open(`char:${who.index}`);
        await api.startWithGreeting(who.index, text);
    }

    function skipDaily() {
        const s = api.settings();
        if (!s.daily) return;
        s.daily = { ...s.daily, day: today(), avatar: null }; // forces a new pick with skips + 1
        daily();
        api.rerenderHome();
    }

    function dailyHtml() {
        const d = daily();
        const who = d && byAvatar(d.avatar);
        if (!who) return '';
        if (!d.hook && !d.error && !busy.daily) setTimeout(dailyIdea, 0);
        const k = d.hook;
        const idea = busy.daily
            ? '<div class="uix-pitch-wait"><i class="fa-solid fa-feather-pointed"></i> Writing a fresh idea…</div>'
            : k
                ? `<div class="uix-daily-idea">
                    <b>${esc(k.title)}</b>
                    ${k.tags?.length ? `<div class="uix-hook-tags">${k.tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
                    <p>${esc(k.idea)}</p>
                    ${k.leads ? `<p class="uix-leads"><i class="fa-solid fa-route"></i> ${esc(k.leads)}</p>` : ''}
                  </div>`
                : '';
        return `
            <div class="uix-daily-card${d.stretch ? ' uix-stretchy' : ''}">
                <div class="uix-daily-top">
                    ${api.portrait({ type: 'char', avatar: who.ch.avatar }, 'uix-daily-pic')}
                    <div class="uix-daily-who">
                        <small><i class="fa-solid fa-sun"></i> Character of the day</small>
                        <b>${esc(who.ch.name)}</b>
                        <span>${esc(d.reason ?? '')}</span>
                    </div>
                </div>
                ${idea}
                ${d.error ? `<p class="uix-pitch-err">${esc(d.error)}</p>` : ''}
                <div class="uix-daily-actions">
                    ${k ? `<button type="button" class="uix-play" data-dx="daily-play"${busy.dailyPlay ? ' disabled' : ''}>${busy.dailyPlay
                        ? '<i class="fa-solid fa-feather-pointed uix-writing"></i> Writing opening…'
                        : '<i class="fa-solid fa-play"></i> Play this'}</button>` : ''}
                    ${!k && d.error && !busy.daily ? '<button type="button" class="uix-play" data-dx="daily-idea"><i class="fa-solid fa-rotate"></i> Try again</button>' : ''}
                    <button type="button" class="uix-ghost" data-profile="${who.index}">Profile</button>
                    ${k && !busy.daily && !busy.dailyPlay ? '<button type="button" class="uix-ghost" data-dx="daily-idea" title="Another idea for them"><i class="fa-solid fa-lightbulb"></i></button>' : ''}
                    <button type="button" class="uix-ghost" data-dx="daily-skip" title="Someone else"${busy.daily || busy.dailyPlay ? ' disabled' : ''}><i class="fa-solid fa-shuffle"></i></button>
                </div>
            </div>
            <button type="button" class="uix-xbanner" data-dx="crossover">
                <span class="uix-x-icon"><i class="fa-solid fa-code-merge"></i></span>
                <span><b>Crossover</b><small>Put two characters in one story</small></span>
                <i class="fa-solid fa-chevron-right"></i>
            </button>`;
    }

    // ---------- Not your usual: ask the AI ----------
    // Tags can't see that a "prickly bodyguard" and a "tsundere knight" are the
    // same archetype. The AI gets short summaries of what you like and play,
    // and a shortlist of the most distant cards by tag, and picks the ones that
    // are really different, with one line each on why.

    function summary(ch, n = 220) {
        const text = [ch.data?.creator_notes, ch.creatorcomment, ch.description, ch.data?.description, ch.personality]
            .map(x => String(x ?? '').replace(/\{\{char\}\}/gi, ch.name).replace(/\{\{user\}\}/gi, 'the player').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
            .find(x => x.length > 20) ?? '';
        const tags = api.tagNames(ch.avatar);
        return `${ch.name}${tags.length ? ` [${tags.slice(0, 8).join(', ')}]` : ''}${text ? `: ${cut(text, n)}` : ''}`;
    }

    async function askStretch() {
        if (busy.stretch) return;
        const s = api.settings();
        busy.stretch = true;
        delete s.stretchAI?.error;
        api.rerenderHome();
        try {
            const all = chars();
            const liked = all.filter(x => api.likeCount(x.ch.avatar) > 0).sort((a, b) => api.likeCount(b.ch.avatar) - api.likeCount(a.ch.avatar)).slice(0, 8);
            const recent = all.filter(x => Number(x.ch.date_last_chat) && !liked.includes(x)).sort((a, b) => b.ch.date_last_chat - a.ch.date_last_chat).slice(0, 6);
            const favs = [...liked, ...recent];
            if (favs.length < 2) throw new Error('Like or play a few more characters first, so there is something to compare against.');
            const short = stretchList(today(), { loose: true });
            if (short.length < 2) throw new Error('Not enough unplayed, unliked characters with tags to choose from.');
            const system = 'You help a roleplayer find characters unlike the ones they usually play, for an adult fiction app with no content limits. Reply only in the line format you are given.';
            const user = 'What the player likes and plays:\n' + favs.map(x => `- ${summary(x.ch)}`).join('\n') +
                '\n\nCharacters they have not tried:\n' + short.map(x => `- ${summary(byAvatar(x.avatar).ch, 160)}`).join('\n') +
                '\n\nReply in exactly this format and nothing else:\n' +
                'USUAL: <one sentence naming the type of character and story they keep going for, archetypes and dynamics, not just genres>\n' +
                'PICK: <exact name from the list of characters they have not tried> | <one short sentence on what this one offers that their usual doesn\'t>\n' +
                '(5 PICK lines)\n\n' +
                '- Judge by archetype, personality, dynamic and the kind of story, not only by tags. A different genre with the same archetype is NOT different.\n' +
                '- Pick the five that differ most, and differ from each other.\n' +
                '- Be blunt and specific, including about kinks and dark themes; vulgar words are fine.';
            const raw = stripThinking(await api.askRaw(system, user, 3000));
            const usual = /^\s*\**USUAL\**\s*[:：]\s*(.+)$/im.exec(raw)?.[1]?.trim() ?? '';
            const picks = [];
            for (const line of raw.split('\n')) {
                const m = /^\s*[-*\d.)\s]*\**PICK\**\s*[:：]\s*(.+?)\s*\|\s*(.+)$/i.exec(line);
                if (!m) continue;
                const name = m[1].replace(/\*\*/g, '').replace(/^["“]|["”]$/g, '').trim().toLowerCase();
                const hit = short.find(x => x.name.toLowerCase() === name) ?? short.find(x => x.name.toLowerCase().startsWith(name) || name.startsWith(x.name.toLowerCase()));
                if (hit && !picks.some(p => p.avatar === hit.avatar)) picks.push({ avatar: hit.avatar, why: m[2].replace(/\*\*/g, '').trim().slice(0, 220) });
            }
            if (!picks.length) throw new Error(`The answer couldn't be read. It began: “${cut(raw.replace(/\s+/g, ' '), 100)}”`);
            s.stretchAI = { at: Date.now(), usual: cut(usual, 300), picks };
        } catch (err) {
            s.stretchAI = { ...(s.stretchAI ?? {}), error: String(err?.message ?? err) };
        }
        busy.stretch = false;
        api.save();
        api.rerenderHome();
    }

    function stretchHtml() {
        const list = stretchList();
        const ai = api.settings().stretchAI;
        const aiPicks = (ai?.picks ?? []).map(p => ({ ...p, who: byAvatar(p.avatar) })).filter(p => p.who);
        if (!list.length && !aiPicks.length) return '';
        const head = `<div class="uix-stretch-head">
            <h2><i class="fa-solid fa-compass"></i> Not your usual</h2>
            <button type="button" class="uix-ghost" data-dx="stretch-ai"${busy.stretch ? ' disabled' : ''}>${busy.stretch
                ? '<i class="fa-solid fa-feather-pointed uix-writing"></i> Thinking…'
                : `<i class="fa-solid fa-wand-magic-sparkles"></i> ${aiPicks.length ? 'Ask again' : 'Ask the AI'}`}</button>
        </div>`;
        const row = list.length ? `<div class="uix-row">${list.map(p => `
                <button type="button" class="uix-mini uix-stretch-mini" data-profile="${p.index}">
                    ${api.portrait({ type: 'char', avatar: p.avatar }, 'uix-mini-pic')}<span>${esc(p.name)}</span><small>${esc(p.fresh.map(t => `#${t}`).join(' '))}</small>
                </button>`).join('')}</div>` : '';
        const picked = aiPicks.length ? `<div class="uix-aipicks">
                ${ai.usual ? `<p class="uix-usual"><b>You usually go for</b> ${esc(ai.usual)}</p>` : ''}
                ${aiPicks.map(p => `
                <button type="button" class="uix-aipick" data-profile="${p.who.index}">
                    ${api.portrait({ type: 'char', avatar: p.avatar }, 'uix-aipick-pic')}
                    <span><b>${esc(p.who.ch.name)}</b><small>${esc(p.why)}</small></span>
                    <i class="fa-solid fa-chevron-right"></i>
                </button>`).join('')}
                <small class="uix-aipick-when">AI picks · ${esc(api.ago(ai.at))}</small>
            </div>` : '';
        return `${head}${ai?.error && !busy.stretch ? `<p class="uix-pitch-err">${esc(ai.error)}</p>` : ''}${picked}${picked && row ? '<h3 class="uix-xrecent-h">By tags</h3>' : ''}${row}`;
    }

    // ---------- crossover ----------

    const pairKey = (a, b) => [a, b].sort().join('|');
    const crossovers = () => (api.settings().crossovers ??= {});

    function randomPair() {
        const rand = Math.random;
        const all = chars();
        if (all.length < 2) return;
        // one you love or played lately, one you haven't touched in a while
        const known = [...all].sort((x, y) => (api.likeCount(y.ch.avatar) * 3 + (Number(y.ch.date_last_chat) || 0) / 1e12) - (api.likeCount(x.ch.avatar) * 3 + (Number(x.ch.date_last_chat) || 0) / 1e12)).slice(0, 10);
        const a = known[Math.floor(rand() * known.length)];
        const rest = all.filter(x => x !== a);
        const b = weighted(rest, x => 1 + Math.min(daysSince(x.ch.date_last_chat) === Infinity ? 45 : daysSince(x.ch.date_last_chat), 90) / 10, rand);
        xo.a = a.ch.avatar;
        xo.b = b.ch.avatar;
        xo.picking = null;
    }

    function openCrossover(a = null, b = null) {
        if (a && b) {
            xo.a = a;
            xo.b = b;
        }
        xo.error = '';
        xo.picking = xo.a ? null : 'a';
        sheetOn = true;
        renderSheet();
        api.openSheet(true);
    }

    async function writeIdeas(force = false) {
        if (!xo.a || !xo.b || busy.x) return;
        const key = pairKey(xo.a, xo.b);
        if (!force && crossovers()[key]?.hooks?.length) return;
        busy.x = true;
        xo.error = '';
        renderSheet();
        try {
            const c = api.ctx();
            const A = byAvatar(xo.a);
            const B = byAvatar(xo.b);
            for (const x of [A, B]) {
                try { if (c.unshallowCharacter) await c.unshallowCharacter(x.index); } catch { /* use what's loaded */ }
            }
            const player = api.personaBrief();
            const fa = c.characters[A.index];
            const fb = c.characters[B.index];
            const system = 'You write crossover story ideas that put two roleplay characters in one story, for an adult fiction app with no content limits. Reply only in the line format you are given.';
            const user = `First character:\n${api.cardText(fa, player)}\n\nSecond character:\n${api.cardText(fb, player)}\n\n` +
                `The player plays ${player.name}${player.desc ? `: ${player.desc}` : ''}.\n\n` +
                'Write 3 crossover ideas, one per line, in exactly this format and nothing else:\n' +
                'IDEA: <title, 2-5 words> | <tag>, <tag> | <how the three of them end up together and what is happening, one or two sentences> | <where it could go, one sentence>\n\n' +
                `- Give a believable reason ${fa.name} and ${fb.name} meet, even if their worlds differ (same city, a portal, an alternate universe, a job that brings them together…). Say which world it happens in.\n` +
                '- Play their personalities off each other: rivalry, chemistry, a clash of values, an unlikely team. Each wants something.\n' +
                '- Put the player in the middle of it, with a reason to care.\n' +
                '- Make the three ideas different in tone (for example one funny, one tense, one steamy or dark).\n' +
                RULES;
            const raw = await api.askRaw(system, user, 3500);
            const hooks = parseIdeas(raw);
            if (!hooks.length) throw new Error(`The answer couldn't be read. It began: “${cut(stripThinking(raw).replace(/\s+/g, ' '), 100)}”`);
            const all = crossovers();
            all[key] = { a: xo.a, b: xo.b, hooks, at: Date.now(), openings: {} };
            const keys = Object.keys(all).sort((x, y) => all[y].at - all[x].at);
            for (const old of keys.slice(30)) delete all[old];
            api.save();
        } catch (err) {
            xo.error = String(err?.message ?? err);
        }
        busy.x = false;
        renderSheet();
    }

    async function writeCrossOpening(entry, hook) {
        const c = api.ctx();
        const A = c.characters[byAvatar(entry.a).index];
        const B = c.characters[byAvatar(entry.b).index];
        const player = api.personaBrief();
        const system = 'You write the opening message of a group roleplay, for an adult fiction app with no content limits. Reply with the message only.';
        const user = `First character:\n${api.cardText(A, player)}\n\nSecond character:\n${api.cardText(B, player)}\n\n` +
            `The player plays ${player.name}${player.desc ? `: ${player.desc}` : ''}.\n\n` +
            `Write the opening message for this crossover idea:\n"${hook.title}": ${hook.idea}${hook.leads ? ` (It could lead to: ${hook.leads})` : ''}${hook.tags?.length ? ` Tags: ${hook.tags.join(', ')}.` : ''}\n\n` +
            `- Both ${A.name} and ${B.name} are in the scene and both act or speak, each true to their own card. ${A.name} leads.\n` +
            '- Set the scene fast and drop the player straight into it. Lead with action and dialogue; keep narration tight. About 150-280 words.\n' +
            '- Use *actions* in asterisks and "speech" in quotes.\n' +
            '- Write the player as {{user}} and never speak, act or decide for {{user}}. End on something {{user}} can respond to.\n' +
            RULES;
        let text = stripThinking(await api.askRaw(system, user, 3500));
        text = text.replace(/^```[a-z]*\s*|```$/gi, '').trim();
        if (player.name) text = text.split(new RegExp(`\\b${player.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g')).join('{{user}}');
        if (text.length < 20) throw new Error('The opening came back empty.');
        return `${text}${api.MARK}`;
    }

    // A group with exactly these two, or a new one.
    async function groupFor(a, b) {
        const c = api.ctx();
        const same = (g) => Array.isArray(g.members) && g.members.length === 2 && g.members.includes(a) && g.members.includes(b);
        let g = (c.groups ?? []).find(same);
        if (g) return { group: g, fresh: false };
        const A = byAvatar(a).ch;
        const B = byAvatar(b).ch;
        const res = await fetch('/api/groups/create', {
            method: 'POST',
            headers: c.getRequestHeaders ? c.getRequestHeaders() : { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: `${A.name} & ${B.name}`,
                members: [a, b],
                avatar_url: 'img/ai4.png',
                allow_self_responses: false,
                activation_strategy: 0,
                generation_mode: 0,
                disabled_members: [],
                fav: false,
            }),
        });
        if (!res.ok) throw new Error(`SillyTavern didn't create the group (${res.status}).`);
        const made = await res.json();
        if (c.getCharacters) await c.getCharacters();
        g = (api.ctx().groups ?? []).find(x => String(x.id) === String(made.id)) ?? (api.ctx().groups ?? []).find(same);
        if (!g) throw new Error('The group was made but SillyTavern didn\'t list it. Reload and try again.');
        return { group: g, fresh: true };
    }

    // Swap the group's automatic greetings for the crossover opening.
    async function useOpening(entry, text) {
        const c = api.ctx();
        const lead = byAvatar(entry.a).ch;
        const chat = c.chat;
        if (!Array.isArray(chat)) return;
        const base = chat.find(m => !m.is_user && m.original_avatar === lead.avatar) ?? chat.find(m => !m.is_user && !m.is_system);
        const msg = base ? JSON.parse(JSON.stringify(base)) : { is_user: false, is_system: false, send_date: new Date().toLocaleString(), extra: {} };
        msg.name = lead.name;
        msg.original_avatar = lead.avatar;
        msg.force_avatar = `/thumbnail?type=avatar&file=${encodeURIComponent(lead.avatar)}`;
        msg.mes = text;
        msg.swipes = [text];
        msg.swipe_id = 0;
        msg.swipe_info = [{ send_date: msg.send_date, extra: {} }];
        msg.extra = { ...(msg.extra ?? {}) };
        chat.splice(0, chat.length, msg);
        await c.saveChat();
        if (c.reloadCurrentChat) await c.reloadCurrentChat();
    }

    async function playCross(i) {
        const key = pairKey(xo.a, xo.b);
        const entry = crossovers()[key];
        const hook = entry?.hooks?.[i];
        if (!hook || busy.xplay !== null) return;
        busy.xplay = i;
        xo.error = '';
        renderSheet();
        try {
            entry.openings ??= {};
            const hk = `${hook.title}|${hook.idea}`.slice(0, 200);
            let text = entry.openings[hk];
            if (!text) {
                text = await writeCrossOpening(entry, hook);
                entry.openings[hk] = text;
                entry.at = Date.now();
                api.save();
            }
            const { group, fresh } = await groupFor(entry.a, entry.b);
            api.closeMenu();
            await api.open(`group:${group.id}`);
            const c = api.ctx();
            if (String(c.groupId) !== String(group.id)) throw new Error('Couldn\'t open the group chat.');
            if (!fresh || (c.chat ?? []).some(m => m.is_user)) await c.executeSlashCommandsWithOptions('/newchat');
            await useOpening(entry, text);
        } catch (err) {
            console.error('[UI Overhaul] crossover failed', err);
            xo.error = String(err?.message ?? err);
            busy.xplay = null;
            if (!sheetOn) window.toastr?.error(xo.error, 'Crossover didn\'t start');
            else renderSheet();
            return;
        }
        busy.xplay = null;
    }

    function slot(which) {
        const avatar = xo[which];
        const who = avatar && byAvatar(avatar);
        return `<button type="button" class="uix-xslot${xo.picking === which ? ' uix-on' : ''}" data-dx="pick-${which}">
            ${who ? api.portrait({ type: 'char', avatar }, 'uix-xslot-pic') : '<div class="uix-xslot-pic uix-xslot-empty"><i class="fa-solid fa-plus"></i></div>'}
            <b>${who ? esc(who.ch.name) : 'Choose'}</b>
        </button>`;
    }

    function renderSheet() {
        if (!sheetOn) return;
        const panel = api.panel();
        if (!panel) return;
        const key = xo.a && xo.b ? pairKey(xo.a, xo.b) : null;
        const entry = key ? crossovers()[key] : null;
        let body = '';
        if (xo.picking) {
            const other = xo[xo.picking === 'a' ? 'b' : 'a'];
            const q = xo.query.toLowerCase();
            const list = chars().filter(x => x.ch.avatar !== other && (!q || `${x.ch.name} ${api.tagNames(x.ch.avatar).join(' ')}`.toLowerCase().includes(q)))
                .sort((x, y) => (Number(y.ch.date_last_chat) || 0) - (Number(x.ch.date_last_chat) || 0));
            body = `
                <div class="uix-searchbar uix-xsearch"><i class="fa-solid fa-magnifying-glass"></i>
                    <input type="search" class="uix-search" data-dx-q placeholder="Find a character" value="${esc(xo.query)}" autocomplete="off"></div>
                <div class="uix-xgrid">${list.map(x => `
                    <button type="button" class="uix-mini" data-dx-char="${esc(x.ch.avatar)}">
                        ${api.portrait({ type: 'char', avatar: x.ch.avatar }, 'uix-mini-pic')}<span>${esc(x.ch.name)}</span>
                    </button>`).join('') || '<p class="uix-empty">Nobody matches that.</p>'}</div>`;
        } else if (key) {
            const ideas = busy.x
                ? '<div class="uix-pitch-wait"><i class="fa-solid fa-feather-pointed"></i> Writing crossover ideas…</div>'
                : (entry?.hooks ?? []).map((k, i) => `
                    <div class="uix-hook">
                        <b>${esc(k.title)}</b>
                        ${k.tags?.length ? `<div class="uix-hook-tags">${k.tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
                        <p>${esc(k.idea)}</p>
                        ${k.leads ? `<p class="uix-leads"><i class="fa-solid fa-route"></i> ${esc(k.leads)}</p>` : ''}
                        <div class="uix-hook-actions">
                            <button type="button" class="uix-play" data-dx-xplay="${i}"${busy.xplay !== null ? ' disabled' : ''}>${busy.xplay === i
                                ? '<i class="fa-solid fa-feather-pointed uix-writing"></i> Setting it up…'
                                : '<i class="fa-solid fa-play"></i> Play this'}</button>
                            ${entry.openings?.[`${k.title}|${k.idea}`.slice(0, 200)] && busy.xplay !== i ? '<span class="uix-ready"><i class="fa-solid fa-wand-magic-sparkles"></i> Opening saved</span>' : ''}
                        </div>
                    </div>`).join('');
            body = `
                <div class="uix-ideas-head">
                    <h3>Crossover ideas</h3>
                    ${entry?.at && !busy.x ? `<small>${esc(api.ago(entry.at))}</small>` : ''}
                    <button type="button" class="uix-retry" data-dx="x-retry"${busy.x || busy.xplay !== null ? ' disabled' : ''}><i class="fa-solid fa-rotate"></i> Retry</button>
                </div>
                ${ideas}`;
            if (!entry && !busy.x && !xo.error) setTimeout(() => writeIdeas(), 0);
        }
        const recent = Object.entries(crossovers()).filter(([k]) => k !== key).sort((x, y) => y[1].at - x[1].at)
            .filter(([, e]) => byAvatar(e.a) && byAvatar(e.b)).slice(0, 4);
        panel.innerHTML = `
            <div class="uix-grab"></div>
            <b class="uix-menu-title">Crossover</b>
            <div class="uix-xpair">${slot('a')}<span class="uix-xamp">&amp;</span>${slot('b')}</div>
            <div class="uix-xtools">
                <button type="button" class="uix-ghost" data-dx="x-random"${busy.x || busy.xplay !== null ? ' disabled' : ''}><i class="fa-solid fa-dice"></i> Surprise me</button>
                ${xo.a && xo.b ? '<button type="button" class="uix-ghost" data-dx="x-swap" title="Swap who leads"><i class="fa-solid fa-right-left"></i></button>' : ''}
            </div>
            ${xo.a && xo.b && !xo.picking ? `<small class="uix-xlead">${esc(byAvatar(xo.a)?.ch.name ?? '')} leads the opening</small>` : ''}
            ${xo.error ? `<p class="uix-pitch-err">${esc(xo.error)}</p>` : ''}
            ${body}
            ${!xo.picking && recent.length ? `<h3 class="uix-xrecent-h">Recent pairs</h3><div class="uix-row">${recent.map(([k, e]) => `
                <button type="button" class="uix-xrecent" data-dx-pair="${esc(k)}">
                    ${api.portrait({ type: 'char', avatar: e.a }, 'uix-xr-pic')}${api.portrait({ type: 'char', avatar: e.b }, 'uix-xr-pic')}
                    <small>${esc(byAvatar(e.a).ch.name)} &amp; ${esc(byAvatar(e.b).ch.name)}</small>
                </button>`).join('')}</div>` : ''}`;
        const q = panel.querySelector('[data-dx-q]');
        if (q && xo.focus) {
            q.focus();
            q.setSelectionRange(q.value.length, q.value.length);
        }
    }

    function onClick(event) {
        const t = event.target.closest('[data-dx], [data-dx-char], [data-dx-xplay], [data-dx-pair]');
        if (!t) return;
        event.stopPropagation();
        if (t.dataset.dxChar !== undefined) {
            xo[xo.picking ?? 'a'] = t.dataset.dxChar;
            xo.picking = !xo.a ? 'a' : !xo.b ? 'b' : null;
            xo.query = '';
            xo.error = '';
            return renderSheet();
        }
        if (t.dataset.dxXplay !== undefined) return playCross(Number(t.dataset.dxXplay));
        if (t.dataset.dxPair !== undefined) {
            const e = crossovers()[t.dataset.dxPair];
            if (e) {
                xo.a = e.a;
                xo.b = e.b;
                xo.picking = null;
                xo.error = '';
            }
            return renderSheet();
        }
        switch (t.dataset.dx) {
            case 'daily-play': return playDaily();
            case 'daily-idea': return dailyIdea();
            case 'daily-skip': return skipDaily();
            case 'crossover': return openCrossover();
            case 'pick-a':
            case 'pick-b': {
                const w = t.dataset.dx.slice(5);
                xo.picking = xo.picking === w ? null : w;
                xo.query = '';
                return renderSheet();
            }
            case 'x-random':
                randomPair();
                xo.error = '';
                return renderSheet();
            case 'x-swap':
                [xo.a, xo.b] = [xo.b, xo.a];
                return renderSheet();
            case 'x-retry': return writeIdeas(true);
            case 'stretch-ai': return askStretch();
        }
    }

    function onInput(event) {
        if (!event.target.matches('[data-dx-q]')) return;
        xo.query = event.target.value;
        xo.focus = true;
        renderSheet();
        xo.focus = false;
    }

    return {
        bind(home, menu) {
            home.addEventListener('click', onClick, true);
            menu.addEventListener('click', onClick, true);
            menu.addEventListener('input', onInput);
        },
        dailyHtml,
        stretchHtml,
        openCrossover,
        // the shared menu was closed or reused by something else
        sheetClosed() { sheetOn = false; },
        isOpen: () => sheetOn,
    };
}
