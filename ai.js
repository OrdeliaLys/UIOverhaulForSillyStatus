// Small helpers shared by UI Overhaul's AI features.

export function cut(text, n) {
    const t = String(text ?? '').trim();
    return t.length > n ? `${t.slice(0, n)}…` : t;
}

export function stripThinking(raw) {
    return String(raw ?? '').replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trim();
}

// One request on the user's current connection, outside the chat. A thinking
// model (DeepSeek V4 Pro) can spend the whole length on thinking and send back
// nothing, which SillyTavern reports as "No message generated". When that
// happens, ask once more with much more room.
function isEmptyError(err) {
    return /no message generated|empty/i.test(String(err?.message ?? err));
}

// SillyTavern can fill in {{user}} and {{char}} in a raw request with the
// current persona's and character's names, so a prompt that says "call the
// player {{user}}" would reach the AI as "call the player Ordelia" and the
// name would end up in the card. Macros travel as {user} / {char} instead,
// and come back as {{user}} / {{char}}.
function guardMacros(text) {
    return String(text ?? '').replace(/\{\{\s*(user|char)\s*\}\}/gi, (_, m) => `{${m.toLowerCase()}}`);
}

export function unguardMacros(text) {
    return String(text ?? '').replace(/\{\{?\s*(user|char)\s*\}\}?/gi, (_, m) => `{{${m.toLowerCase()}}}`);
}

export async function askRaw(ctx, system, user, responseLength = 2500) {
    system = guardMacros(system);
    user = guardMacros(user);
    const chatCompletion = (ctx.mainApi ?? 'openai') === 'openai';
    const once = (len) => chatCompletion
        ? ctx.generateRaw({ prompt: [{ role: 'system', content: system }, { role: 'user', content: user }], responseLength: len })
        : ctx.generateRaw({ systemPrompt: system, prompt: user, responseLength: len });
    let raw = '';
    try {
        raw = await once(responseLength);
    } catch (err) {
        if (!isEmptyError(err)) throw err;
    }
    if (stripThinking(raw)) return unguardMacros(raw);
    const bigger = Math.min(Math.max(responseLength * 3, 8000), 16000);
    console.warn(`[UI Overhaul] empty answer at ${responseLength} tokens; retrying with ${bigger}`);
    try {
        raw = await once(bigger);
    } catch (err) {
        if (!isEmptyError(err)) throw err;
        raw = '';
    }
    if (!stripThinking(raw)) {
        throw new Error('The AI sent back nothing, twice. Usually that means it was refused or ran out of length while thinking. ' +
            'Try again, tone down the idea a little, or check the server window for an error.');
    }
    return unguardMacros(raw);
}

export async function ask(ctx, system, user, responseLength = 2500) {
    return stripThinking(await askRaw(ctx, system, user, responseLength));
}

// The persona in use: its avatar file, name and description. Names can
// repeat, so the avatar file is found first.
export function personaInfo(ctx) {
    const personas = ctx.powerUserSettings?.personas ?? {};
    const known = (a) => (a && Object.prototype.hasOwnProperty.call(personas, a) ? a : null);
    let avatar = known(document.querySelector('#user_avatar_block .avatar-container.selected')?.getAttribute('data-avatar-id'));
    if (!avatar) {
        for (const im of document.querySelectorAll('#chat .mes[is_user="true"]:not([force_avatar="true"]) .avatar img')) {
            const m = /[?&]type=persona&file=([^&]+)/.exec(im.getAttribute('src') ?? '');
            avatar = known(m ? decodeURIComponent(m[1]) : null);
            if (avatar) break;
        }
    }
    if (!avatar) avatar = Object.keys(personas).find(a => personas[a] === ctx.name1) ?? null;
    const name = ctx.name1 ?? 'User';
    const desc = avatar ? ctx.powerUserSettings?.persona_descriptions?.[avatar]?.description ?? '' : '';
    return { avatar, name, desc: String(desc).replace(/\{\{user\}\}/gi, name) };
}

// The "blunt" rule shared by every writing prompt.
export const BLUNT = 'Don\'t mince words: name sex, kinks, violence and dark themes plainly; vulgar and explicit words are fine.';
export const PRONOUNS = 'Use everyone\'s gender and pronouns exactly as the card and persona state them; never infer them from looks (a femboy keeps the pronouns he was given).';

// For writing cards: only the character's own pronouns matter.
export const CARD_PRONOUNS = 'Use {{char}}\'s gender and pronouns exactly as given (or state them plainly if you choose them); never infer them from looks (a femboy keeps the pronouns he was given).';

// Cards are written for anyone: the player is a blank slate, whoever they
// happen to be playing right now.
export const ANY_USER = 'The card must work for any player and in many different stories. {{user}} is a blank slate: never give {{user}} a name, gender, pronouns, body, species, age, job, past or a set relationship to {{char}} (unless the idea itself asks for one), never describe how {{user}} looks, and don\'t write anything that only fits one kind of {{user}}. Refer to the player only as {{user}} or "you".';

// A safety net: the player's current name, if it slipped into a card anyway,
// goes back to {{user}}.
export function scrubPersona(text, personaName, keep = '') {
    const n = String(personaName ?? '').trim();
    if (n.length < 2 || n.toLowerCase() === String(keep).trim().toLowerCase()) return text;
    const re = new RegExp(`(^|[^\\p{L}\\p{N}_])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^\\p{L}\\p{N}_])`, 'gu');
    return String(text ?? '').replace(re, '$1{{user}}');
}

// Every persona name you have, not just the one in use: a chat can mention
// any of them. Full names first, then their single words ("Ordelia Lys",
// then "Ordelia" and "Lys"), skipping words that are part of `keep`.
export function personaNames(ctx, keep = '') {
    const kept = new Set(String(keep).toLowerCase().split(/\s+/).filter(Boolean));
    const full = new Set([ctx.name1, ...Object.values(ctx.powerUserSettings?.personas ?? {})]
        .map(n => String(n ?? '').trim()).filter(n => n.length >= 2));
    const words = new Set();
    for (const n of full) {
        for (const w of n.split(/\s+/)) if (w.length >= 3 && !kept.has(w.toLowerCase())) words.add(w);
    }
    return [...new Set([...full, ...words])].filter(n => n.toLowerCase() !== String(keep).trim().toLowerCase())
        .sort((a, b) => b.length - a.length);
}

// scrubPersona for all of your personas at once.
export function scrubPersonas(text, ctx, keep = '') {
    let out = String(text ?? '');
    for (const n of personaNames(ctx, keep)) out = scrubPersona(out, n, keep);
    return out;
}

// A card's description and personality are about {{char}} alone. Any
// sentence there that brings in the player is dropped.
export function dropPlayer(text) {
    const mentions = /\{\{user\}\}|\bthe player\b/i;
    return String(text ?? '').split('\n').map(line => {
        if (!mentions.test(line)) return line;
        const kept = line.split(/(?<=[.!?…]["”*)]?)\s+/).filter(s => !mentions.test(s)).join(' ').trim();
        return kept;
    }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
