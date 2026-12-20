# UI Overhaul for SillyStatus

A SillyTavern extension that restyles the **character list**, the **persona list** and the **chat** with a choice of design philosophies, and adds a **Like** button with a per-card **Like Tracker**. Built for phones, and made to sit nicely alongside SillyStatus, Scene Backdrop (FunTimeDisplay) and Silly Optimizer.

## Install

In SillyTavern: **Extensions** (cubes icon) → **Install extension** → paste:

```
https://github.com/OrdeliaLys/UIOverhaulForSillyStatus
```

Then reload the page. Settings are under **Extensions → UI Overhaul**.

## Stage mode (complete overhaul)

Tick **Complete overhaul (Stage mode)** at the top of the settings to swap SillyTavern's interface for a different app built on top of it. SillyTavern still does all the work underneath; only the way you get around changes.

- **Home**: a portrait-first screen for your cast. *Continue* your current or latest story, recent chats and your most-liked cards in rows, then everyone (groups too) in a grid you can search, sort (Recent, Most liked, Favourites, A–Z, Newest) and filter by tag. Tap your persona at the top to switch who you play; **+** makes, imports or groups characters.
- **Profiles**: tapping a character on Home (or the name in the chat bar) opens their profile. The first time, the AI writes a short pitch and four story ideas, each with where it could lead. Each idea has a few tags, and the card gets 3–6 tags that are added to the character in SillyTavern (reusing your existing tags; the ones it added can be removed with ×). They're saved per card; **Retry** writes new ones, and **Play this** has the AI write a custom opening message for that idea, adds it to the card's alternate greetings (outlined and labelled *AI-written opening* in chat), and starts a new chat on it. Saved openings are reused; ↻ writes a new one in its place.
- **Chat**: full screen with a slim bar showing who you're with, their status effects as rings that fill with each stage (tap for the SillyStatus panel) and a like button. Dialogue reads bright and narration recedes. Above the message box: **Reroll**, **Swipe**, **Continue**, **Write mine**, **OOC** (starts an out-of-character note) and **Text** (starts a `**@you:**` text message). **⋮** holds new chat, history, the character card, author's note, delete and close.
- **Cast board** (⋮ → Cast board): everyone met in the chat who isn't a card yet — characters invented through OOC (with their intro card) and named speakers who keep coming back. **Make a card** has the AI write a full character card for them from the chat, with tags. Once they have a card, **Make a group** (or **Add to group**) brings them into the chat.
- **New characters in chat**: when someone new turns up (an intro card, or a named speaker who's spoken three times lately), a bar above the message box says they might be important. **Card + group** writes their card and turns the chat into a group with both characters, copying the story so far into it (the one-on-one chat stays as it was); in a group chat it's **Card + add**, which adds them to the group. **Card only** just writes the card, and × stops asking about them in that chat. You can also ask out of character, like “(OOC: make a card for Mira)”. Turn it off under Extensions → UI Overhaul.
- **Cards fit any persona**: generated cards (from the generator and from chats) never take your current persona into account. {{user}} stays a blank slate, with no name, gender, looks or set relationship, so a card works for whoever plays it and in many stories. Things the player did in a chat stay out of a card made from it.
- **Adapt to your persona**: a fresh chat's human-written greeting gets an *Adapt to (persona)* button. The AI rewrites it to fit your persona (pronouns, looks, how characters treat you) as an extra swipe in that chat only; the card is never changed. Works outside Stage too.
- **Like Wrapped**: a Spotify-Wrapped-style recap of the cards you like, as tap-through slides: total, your number one, top 5, top tags, an AI-written name for your taste, patterns and fun facts. Each recap is saved and the next one shows what changed. The colours and floating icon follow what likes are called (hearts, stars, fire, skulls… or colours made from any other name). Open it from the banner on Stage's Home or the Wrapped button in settings; past recaps can be replayed.
- **Generate a character**: Stage's **+** → *Generate with AI* (or the button in settings). Type a rough idea, pick tone and setting chips, and the AI drafts a full card for how this setup plays, written to work with any persona: explicit pronouns, looks, a goal, a voice and accent, a dialogue-led first message and tags from your library. Add a reference picture and the card's looks are based on it (read by the vision model set up in SillyTavern's Image Captioning extension, since DeepSeek V4 Pro can't see images); it can double as their portrait. Edit any field or reroll one part, then create it. The accent is set for you.
- **Generate a lorebook**: Stage's **+** → *Generate a lorebook* (or the button in settings). Start from an idea, a character (their profile's *Lorebook* row), the open chat (⋮ → *Lorebook from this chat*), or add new entries to a lorebook you already have. Pick genre, what to focus on (races and creatures, kingdoms, places, cultures…) and a size (about 10, 20 or 35 entries). The AI plans the entries first; untick, rename, add or pin the few that should always be in the prompt. It then writes them a few at a time as dense reference notes with trigger keywords; races get body, inhuman traits, abilities, tactics, culture and how they treat humans, kingdoms get rulers, armies, laws and rivals, and so on. Edit, *Rewrite* or ask for *More detail* on any entry, write extra ones by name, then save. It can be linked to a character, turned on for the chat, or turned on everywhere. The draft is kept if you close it mid-way.
- **Find a picture**: from a new card or any profile, the AI writes image-search queries from the card's looks and opens them in Google Images, Pinterest or DuckDuckGo. **Set picture** uploads an image from your phone as the portrait, cropped to portrait shape.
- **Accents**: give any character an accent you can actually hear. Pick from 15 profiles (French, Japanese, Mandarin, Singlish, Korean, Russian, German, Spanish, Italian, Irish, Scottish, Southern US, Cockney, Indian English, Arabic) or write a custom one, set Hint / Moderate / Thick, set how much English they know (Fluent, Conversational, Basic, Barely any — separate from the accent), add notes, read an AI sample, or let the AI suggest one from the card. Profiles carry the first language's grammar, rhythm, words and sounds, and a note near the end of the prompt keeps the accent on that character (and only them) for the whole chat. Each profile also knows which English sounds and words are hard for those speakers, so they stumble on them now and then. Words a character shows they don't know ("What is a smartphone?") are noted automatically, or add them yourself; they won't use them and won't understand them until you remove the word. Side characters get accents too, picked up automatically from the preset's intro card. Set them in a Stage profile, on the cast board, or under Accents in settings.
- **Character of the day**: a card on Home with one character a day, picked from those you haven't played in a while (old favourites get a boost, and some days it's one outside your usual tastes), with a fresh AI story idea for them. **Play this** writes an opening and starts the chat; 💡 gives them another idea; 🔀 picks someone else.
- **Not your usual**: a row on Home of the cards furthest from what you like and play most, labelled with the tags that make them different. Cards are ranked by distance rather than ruled out by any one tag: broad tags that sit on most of your library count for less, and cards with lots of detailed tags aren't penalised for it. **Ask the AI** goes further: it reads short summaries of what you like and play plus a shortlist of the most distant cards, names the type you usually go for, and picks five that are really different by archetype and dynamic (not just genre), with a line on what each offers. The picks are saved until you ask again.
- **Crossover**: from Home (or **+** → Crossover) pick two characters, or tap *Surprise me* for one you love and one you've neglected. The AI writes three crossover ideas for a story with both of them and you, each in a different tone. **Play this** writes an opening where both are in the scene, makes a group for the pair (or reuses it) and starts a fresh chat on it. Pairs and their ideas are saved under *Recent pairs*.
- **Find new cards**: from Home (or **+**, or the button in settings), searches chub.ai for cards that match the tags you like and play most (in pairs, so results fit more than one thing you like), mixed with wildcards from tags you never touch. Toggle any tag off, roll new wildcards with 🎲, or type your own search. Cards you already have are hidden. Tap a picture for the full blurb and a link to Chub; **Get** downloads it through SillyTavern's own link import and brings up to six of its Chub tags along (matched to your existing tag spelling); tap *Added* to open its profile. **Get all** downloads the whole page. **Excluded** hides anything you never want to see (Raceplay is excluded from the start): a card is dropped when one of its tags matches, or the word appears in its name, tagline or blurb, with any spacing or dashes (race play, race-play). Each card gets a **grade** (A–D) and an **AI-written** score. The quick grade (marked ?) comes from the search result: size, tagline, tags, how long people's chats with it run, favourites and rating. Opening a card fetches its full definition and grades the real thing (first message, alternate greetings, example dialogue, whether the opening acts for you, stock AI phrasing), and **Ask the AI to review it** gives a playability grade, an AI-written percentage, one strength, one flaw and who'd enjoy it. Filter by minimum grade or hide AI-written cards. If your browser can't reach Chub, it tries SillyTavern's CORS proxy (turn on `enableCorsProxy` in config.yaml).
- **Group chats**: a strip of the group's characters sits right above the message box. Tap someone and they reply now (whatever you've typed is sent first). Hold someone to mute or unmute them, open their profile, or get to group settings. Muted characters are greyed out and only speak when you tap them. The first chip switches between **Auto** (characters reply on their own) and **You pick** (nobody replies until you tap who should). One press of Back closes one thing, even if the phone sends Back twice.
- **Like insights**: the tags your likes lean towards, and unliked cards that share them, in the Like Tracker and as *You might like* on Home.
- **Backstage** (the gear): every SillyTavern menu as a labelled tile. Each opens full screen with a **Back** button.
- The phone's back button steps back through all of this instead of leaving the page.

Leave it with **Leave Stage mode** at the bottom of Backstage, or untick it under Extensions → UI Overhaul.

## Designs

Pick a preset to style everything at once, or set each area on its own:

| | Character & persona lists | Chat |
|---|---|---|
| **Gallery** (visual-first) | Portrait tiles in a grid, name and two lines over the art, like count in the corner | Soft cards with roomy avatars |
| **Reader** (text-first) | Compact rows, small avatars, three-line descriptions, tags as #hashtags | No boxes, a centred reading column, small-caps names, relaxed line spacing |
| **Messenger** (chat-app) | Contact-list rows with round avatars and one-line previews | Speech bubbles, your messages on the right in the accent colour |

Any area can also be set to **SillyTavern default**. The **Accent colour** tints highlights, names, your bubbles and liked buttons.

**Matching chrome** (on by default) gives everything around the chat one rounded look, with the accent marking whatever is active: the top bar tabs, every menu they open (buttons, fields, checkboxes, sliders and section headers), the character panel's header, the send bar with its ☰ and ✨ menus, SillyStatus's status button and Silly Optimizer's FPS meter.

**Sharp portraits** (on by default) swaps SillyTavern's small thumbnails for the full-size images as portraits scroll into view, in the lists and in chat. Turn it off if a very large library loads slowly.

## Like and the Like Tracker

A **Like** button appears on every character in the list and on character messages in chat. Each tap adds one like, so a card can be liked as many times as you want. The button's text and icon can be renamed in settings, and either location can be turned off.

Every change shows a small bar with **Undo** for a few seconds (quick repeated taps on one card undo together). The **Like Tracker** in settings lists every liked card by count, with **+**, **−** and a reset button per card, plus **Undo** and **Reset all** (asks first, and can be undone). The character list's sort menu gains **♥ Most liked**.

## Plays nicely with other extensions

- It only adds styles and small buttons; SillyTavern's own elements are never moved.
- Message backgrounds stay see-through, so the scene backdrop and SillyStatus screen effects show behind them.
- SillyStatus portrait badges and change chips keep their place in every style (in Bubbles, badges on your right-hand avatar move to its inner side).
- No transforms on messages, so SillyStatus's woozy sway and Silly Optimizer's off-screen skipping keep working.

For other extension authors: likes are available as `globalThis.UIOverhaul.getLikes(avatarFile?)` `UIOverhaul.like(avatarFile, by)`, `UIOverhaul.reset(avatarFile?)` and `UIOverhaul.undo()`, and a `uio:likes` event fires on `document` when a count changes. The active styles are body classes (`uio-chars-*`, `uio-personas-*`, `uio-chat-*`).
