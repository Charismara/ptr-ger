/**
 * PTR2e-DE — Deutsche Übersetzung für das PTR2e Foundry-System.
 *
 * Übersetzt Pokémon- und Attackennamen zur Laufzeit anhand offizieller
 * deutscher Namen (Quelle: PokéAPI / github.com/PokeAPI/api-data).
 * PTR2e-eigene Attacken und Pokémon (Fan-Kreationen, Fantasy-Rassen)
 * bleiben bewusst auf Englisch, da für sie kein offizieller deutscher
 * Name existiert.
 *
 * Phase 1: Namen (Pokémon-Species & Attacken).
 * Beschreibungen folgen in späteren Versionen.
 *
 * Technischer Ansatz: nicht-invasive Übersetzung zur Laufzeit.
 *
 * PRIMÄR: CompendiumCollection.prototype.getIndex wird interceptiert
 * und die `name`-Felder der Index-Einträge werden vor der Auslieferung
 * an jeden Renderer (Sidebar, Compendium-Browser, Drag-Drop) durch die
 * deutschen Namen ersetzt. Das ist der gleiche Mechanismus, den Babele
 * (der Foundry-Standard für Compendium-Übersetzung) nutzt. `_id`,
 * `uuid`, `img` und alle `system.*`-Felder (inkl. Slugs) bleiben
 * unangetastet, sodass alle mechanischen Referenzen intakt bleiben.
 *
 * SEKUNDÄR (Sicherheitsnetz): Foundry-Render-Hooks (renderSidebarTab,
 * renderItemSheet, renderChatMessage, renderActorSheet) patchen die
 * angezeigten Namen in Sheets und Chat.
 */
"use strict";

const MODULE_ID = "ptr2e-de";

/** Translation dictionaries, loaded once at setup. */
const DICT = {
  moves: null,        // slug -> German move name
  species: null,      // slug -> German species name
  revMoves: null,     // english name (lowercased) -> German move name  (for mixed-text token matching)
  revSpecies: null,   // english name (lowercased) -> German species name
  loaded: false
};

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/**
 * PTR2e's sluggify algorithm (src/util/misc.ts). Prefers the system's
 * own implementation at runtime so the result is always identical to
 * what PTR2e itself derives — this is what makes slug-based lookups
 * reliable across sheets, the compendium browser and chat.
 */
function sluggify(text) {
  if (typeof text !== "string") return "";
  const sys = globalThis.game?.ptr?.util?.sluggify;
  if (typeof sys === "function") {
    try {
      const s = sys(text);
      if (typeof s === "string") return s;
    } catch { /* fall through to local implementation */ }
  }
  if (text === "-") return text;
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\w]+/g, " ")
    .trim()
    .replace(/[\s-]+/g, "-");
}

/** Coerce a Foundry render-hook `html` argument (jQuery or Element) to a native Element. */
function asElement(html) {
  if (!html) return null;
  if (html.jquery) return html[0] ?? null;
  if (globalThis.HTMLElement && html instanceof HTMLElement) return html;
  if (Array.isArray(html)) return html[0] ?? null;
  return html;
}

/** Query all matching descendants of an element (jQuery or native). */
function queryAll(root, selector) {
  const el = asElement(root);
  if (!el) return [];
  if (!el.querySelectorAll) return [];
  return Array.from(el.querySelectorAll(selector));
}

const bySlug = (dict, slug) => (slug && dict) ? (dict[slug] ?? null) : null;
const trMoveBySlug = (slug) => bySlug(DICT.moves, slug);
const trSpeciesBySlug = (slug) => bySlug(DICT.species, slug);

/**
 * Move lookup by display name. Uses the reverse map first (exact,
 * case-insensitive English-name match) so that moves whose stored
 * `system.slug` differs from `sluggify(name)` — e.g. PTR2e's "Psychic"
 * move, whose slug is `psychic-attack` — still resolve correctly when
 * only the name text is available.
 */
const trMoveByName = (name) => {
  const de = trReverse(name);
  if (de) return de;
  return trMoveBySlug(sluggify(name));
};

/**
 * Species lookup by display name. ALWAYS uses `sluggify(name)` because
 * PTR2e stores the *base* species slug (e.g. "golem") on every regional
 * form too — only the item's `name`/filename (e.g. "golem-alolan")
 * uniquely identifies the form. The species dictionary is keyed by that
 * filename (= `sluggify(name)`).
 */
const trSpeciesByName = (name) => {
  const de = trReverse(name);
  if (de) return de;
  return trSpeciesBySlug(sluggify(name));
};

/** Translate an item by its document, using the most reliable key per type. */
function trItem(app, item) {
  if (!item) return null;
  if (item.type === "move") {
    // Prefer the stored slug (authoritative for moves), fall back to name.
    const slug = item.system?.slug || sluggify(item.name);
    return trMoveBySlug(slug) || trMoveByName(item.name);
  }
  if (item.type === "species") {
    // For species the name (not system.slug) identifies the form.
    return trSpeciesByName(item.name) || trSpeciesBySlug(item.system?.slug);
  }
  return null;
}

/** Reverse (case-insensitive) lookup for token replacement in mixed text. */
function trReverse(name) {
  if (!name) return null;
  const key = String(name).toLowerCase().trim();
  if (!key) return null;
  if (DICT.revMoves && DICT.revMoves[key]) return DICT.revMoves[key];
  if (DICT.revSpecies && DICT.revSpecies[key]) return DICT.revSpecies[key];
  return null;
}

/**
 * Translate a bare display-name text (no document context). Used for
 * compendium-browser rows, chat headers, inline links, etc. Tries an
 * exact reverse-map match first, then a sluggify-based lookup.
 */
function trName(text) {
  if (!text) return null;
  const t = String(text).trim();
  if (!t) return null;
  const de = trReverse(t);
  if (de) return de;
  return trMoveBySlug(sluggify(t)) || trSpeciesBySlug(sluggify(t));
}

const isMoveOrSpecies = (type) => type === "move" || type === "species";

/* ------------------------------------------------------------------ *
 * Dictionary loading
 * ------------------------------------------------------------------ */

async function loadDictionaries() {
  const base = `modules/${MODULE_ID}/lang/de/`;
  try {
    const [moves, species, revMoves, revSpecies] = await Promise.all([
      fetch(`${base}moves.json`).then((r) => r.json()),
      fetch(`${base}species.json`).then((r) => r.json()),
      fetch(`${base}reverse-moves.json`).then((r) => r.json()),
      fetch(`${base}reverse-species.json`).then((r) => r.json())
    ]);
    DICT.moves = Object.assign(Object.create(null), moves);
    DICT.species = Object.assign(Object.create(null), species);
    DICT.revMoves = revMoves;
    DICT.revSpecies = revSpecies;
    DICT.loaded = true;
    console.info(
      `[${MODULE_ID}] Wörterbücher geladen: ` +
      `${Object.keys(moves).length} Attacken, ` +
      `${Object.keys(species).length} Pokémon.`
    );
  } catch (err) {
    console.error(`[${MODULE_ID}] Wörterbücher konnten nicht geladen werden:`, err);
  }
}

/* ------------------------------------------------------------------ *
 * Mixed-text token replacement (chat headers, references, …)
 *
 * Conservative whole-token replacement: only exact, case-insensitive
 * matches of known English names that are delimited by non-word,
 * non-hyphen boundaries. This prevents "acid" (a move) from matching
 * inside "acid-rain" (a different, untranslated move).
 * ------------------------------------------------------------------ */

let _sortedKeys = null;
function sortedReverseKeys() {
  if (_sortedKeys) return _sortedKeys;
  const keys = new Set();
  for (const m of [DICT.revMoves, DICT.revSpecies]) {
    if (m) for (const k of Object.keys(m)) if (k) keys.add(k);
  }
  _sortedKeys = Array.from(keys).sort((a, b) => b.length - a.length);
  return _sortedKeys;
}

function replaceTokensInString(str) {
  if (typeof str !== "string" || !str || !DICT.loaded) return str;
  const keys = sortedReverseKeys();
  if (!keys.length) return str;
  let result = str;
  for (const en of keys) {
    if (!result.toLowerCase().includes(en)) continue; // fast skip
    const de = DICT.revMoves[en] || DICT.revSpecies[en];
    if (!de) continue;
    const esc = en.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const re = new RegExp(`(?<![\\w-])${esc}(?![\\w-])`, "gi");
    result = result.replace(re, de);
  }
  return result;
}

/* ------------------------------------------------------------------ *
 * Compendium Browser (PTR2e)
 * ------------------------------------------------------------------ */

function translateCompendiumBrowser(html) {
  // Move/Species list rows: <li class="item" data-entry-uuid=...>
  //   <div class="name"><a class="item-link">English Name</a></div>
  // Plus data-tooltip attributes holding the same name.
  const root = asElement(html);
  if (!root) return;

  // Translate the visible name links.
  for (const el of queryAll(root, ".compendium-browser .item .name, .item[data-entry-uuid] .name, .item[data-entry-uuid] .name a")) {
    const text = el.textContent?.trim();
    if (!text) continue;
    const de = trName(text);
    if (de && de !== text) el.textContent = de;
  }

  // Translate tooltips that simply echo the entry name.
  for (const el of root.querySelectorAll?.("[data-tooltip]") ?? []) {
    const tip = el.getAttribute("data-tooltip");
    if (!tip) continue;
    const de = trName(tip);
    if (de && de !== tip) el.setAttribute("data-tooltip", de);
  }
}

/* ------------------------------------------------------------------ *
 * Item sheets (moves & species)
 * ------------------------------------------------------------------ */

function translateItemSheet(app, html) {
  const item = app?.item;
  if (!item) return;
  if (!isMoveOrSpecies(item.type)) return;

  const de = trItem(app, item);
  if (!de) return;

  const root = asElement(html);
  if (!root) return;

  // 1) The name input in the sheet header
  //    Template: {{formInput item.schema.fields.name value=source.name class="title"}}
  //    -> <input class="title" name="name">
  const nameInput = root.querySelector?.('input.title[name="name"], input[name="name"]');
  if (nameInput && nameInput.value !== de) {
    nameInput.value = de;
    nameInput.setAttribute("value", de);
  }

  // 2) Window title (lives in the outer .window-app, sibling of .window-content)
  const winApp = root.closest?.(".window-app") || root.ownerDocument?.querySelector?.(`[data-app-id="${app.appId}"]`);
  if (winApp) {
    const titleEl = winApp.querySelector?.(".window-title");
    if (titleEl && titleEl.textContent?.trim() === item.name) {
      titleEl.textContent = de;
    }
  }

  // 3) Action names within the move sheet (e.g. "Acrobatics (Unburdened)")
  //    These are rendered as part of action lists; translate the base name
  //    where the action name starts with the move name.
  if (item.type === "move") {
    for (const el of queryAll(root, ".action-name, .move-action .name, [data-action-slug] .name")) {
      const text = el.textContent?.trim();
      if (!text) continue;
      // Only replace a leading exact move-name token, keep variant suffix.
      if (text.startsWith(item.name)) {
        el.textContent = text.replace(item.name, de);
      } else {
        const direct = trMoveByName(text);
        if (direct) el.textContent = direct;
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 * Chat messages (attack rolls)
 *   Template: <h3>{{origin.name}}'s {{attack.name}}</h3>
 * ------------------------------------------------------------------ */

function translateChatMessage(message, html) {
  const root = asElement(html);
  if (!root) return;

  // The attack header: "Bulbasaur's Absorb" -> "Bisasams Absorber"
  for (const h3 of queryAll(root, "header h3, .chat-message h3, h3")) {
    const text = h3.textContent;
    if (!text || !text.includes("'s ")) continue;
    // Split once on the first "'s " (3 chars: apostrophe, s, space).
    const idx = text.indexOf("'s ");
    const origin = text.slice(0, idx).trim();
    const attack = text.slice(idx + 3).trim();
    // origin = Pokémon (species), attack = move.
    const originDe = trSpeciesByName(origin);
    const attackDe = trMoveByName(attack);
    if (originDe || attackDe) {
      // German genitive: append 's' to names not ending in s/x/z
      let genitive = "";
      if (originDe) {
        const last = originDe.slice(-1).toLowerCase();
        genitive = (last === "s" || last === "x" || last === "z") ? "'" : "s";
      }
      h3.textContent = `${originDe || origin}${originDe ? genitive : "'s"} ${attackDe || attack}`;
    }
  }

  // Item links & inline references rendered elsewhere in the message.
  for (const el of root.querySelectorAll?.(".item-link, a.content-link, [data-uuid]") ?? []) {
    const text = el.textContent?.trim();
    if (!text) continue;
    const de = trName(text);
    if (de && de !== text) el.textContent = de;
  }
}

/* ------------------------------------------------------------------ *
 * Actor sheets — move lists, species display, token names
 * ------------------------------------------------------------------ */

function translateActorSheet(app, html) {
  const root = asElement(html);
  if (!root) return;
  const actor = app?.actor;

  // Move list entries (owned move items): their name is shown in lists.
  for (const el of queryAll(root, ".item[data-item-id] .name, .moves-list .item .name, .inventory .item .name, .item-name")) {
    const text = el.textContent?.trim();
    if (!text) continue;
    // Try to read the move slug from the enclosing item row for reliability.
    const row = el.closest?.("[data-item-id], [data-item-uuid]");
    let de = null;
    if (row) {
      const slug = row.getAttribute?.("data-item-slug")
        || row.dataset?.itemSlug
        || row.getAttribute?.("data-slug");
      if (slug) de = trMoveBySlug(slug) || trSpeciesBySlug(slug);
    }
    de ??= trName(text);
    if (de && de !== text) el.textContent = de;
  }

  // Species name shown on the sheet header / overview (where it equals
  // the species name rather than a custom nickname).
  if (actor?.system?.species?.slug) {
    const spSlug = actor.system.species.slug;
    const de = trSpeciesBySlug(spSlug);
    if (de) {
      for (const el of queryAll(root, ".species-name, [data-species-slug]")) {
        const t = el.textContent?.trim();
        if (t && (t === actor.name || trSpeciesByName(t))) el.textContent = de;
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 * Standard Foundry v14 compendium sidebar (CompendiumDirectory)
 *
 * In Foundry v14 the compendium sidebar is a SidebarTab rendered via
 * the "renderSidebarTab" hook (NOT "renderCompendium"). Entries use the
 * markup:  <li class="directory-item entry document" data-entry-id="ID">
 *            <a class="entry-name ..."><span>Name</span></a>
 *
 * The render `context` carries a `tree` whose `.entries` (and the
 * entries of `.children` folders) are either full Documents or
 * CompendiumIndexData objects — both expose `.name` and `.type` and
 * a stable `.id`/`._id` matching `data-entry-id`. We use those to
 * resolve the German name reliably and patch the matching DOM node.
 * This mirrors PTR2e's own gear-color.ts hook.
 * ------------------------------------------------------------------ */

/**
 * Resolve the German display name for a sidebar directory entry.
 * @param {object} entry  a Document or CompendiumIndexData
 */
function trDirectoryEntry(entry) {
  if (!entry) return null;
  const type = entry.type;
  const name = entry.name;
  if (type === "move") {
    const slug = entry.system?.slug || sluggify(name);
    return trMoveBySlug(slug) || trMoveByName(name);
  }
  if (type === "species") {
    return trSpeciesByName(name) || trSpeciesBySlug(entry.system?.slug);
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * PRIMARY MECHANISM — CompendiumCollection.getIndex interception
 *
 * Instead of patching the DOM after render (fragile, timing-sensitive,
 * depends on exact selectors), we intercept the data source itself:
 * CompendiumCollection.prototype.getIndex. Every part of Foundry that
 * lists compendium contents — the sidebar directory, the compendium
 * browser, drag-drop previews — reads from the index returned by this
 * method. By replacing the `name` field in the index entries BEFORE
 * they reach any renderer, the German names appear everywhere
 * automatically.
 *
 * This is the same approach Babele (the standard Foundry translation
 * module) uses, and it does NOT modify the system or any persistent
 * data — only the in-memory index cache. The `_id`, `uuid`, `img` and
 * all `system.*` fields (including slugs) are untouched, so every
 * mechanical reference stays intact.
 * ------------------------------------------------------------------ */

/**
 * Translate the `name` field of every move/species entry in a
 * CompendiumIndex (a Collection/Map of CompendiumIndexData).
 * @param {Iterable} index  the index collection (or array)
 */
function translateIndexEntries(index) {
  if (!index) return 0;
  // Collection (Map subclass) → iterate values; plain array → iterate items
  const iterable = (typeof index[Symbol.iterator] === "function")
    ? index
    : (Array.isArray(index?.contents) ? index.contents : null);
  if (!iterable) return 0;
  let count = 0;
  for (const entry of iterable) {
    if (!entry || !entry.type || !entry.name) continue;
    const de = trDirectoryEntry(entry);
    if (de && de !== entry.name) {
      entry.name = de;
      count++;
    }
  }
  return count;
}

/** Has the prototype patch already been applied? */
let _indexPatched = false;

/**
 * Monkey-patch CompendiumCollection.prototype.getIndex so that every
 * future index load returns entries with translated names. Must run
 * before any compendium is opened (i.e. at init/setup).
 * @returns {boolean} true if the patch was applied
 */
function patchCompendiumIndex() {
  if (_indexPatched) return true;
  const CC = globalThis.CompendiumCollection
    ?? globalThis.foundry?.collections?.CompendiumCollection;
  if (!CC?.prototype?.getIndex) {
    console.warn(`[${MODULE_ID}] CompendiumCollection.getIndex nicht gefunden — Index-Interception übersprungen.`);
    return false;
  }
  const original = CC.prototype.getIndex;
  CC.prototype.getIndex = async function patchedGetIndex(options) {
    const index = await original.call(this, options);
    // Ensure dictionaries are loaded before translating — getIndex is
    // async anyway, so this extra await is transparent to callers.
    if (!DICT.loaded) await ensureDictionaries();
    try {
      translateIndexEntries(index);
    } catch (err) {
      console.warn(`[${MODULE_ID}] Fehler beim Übersetzen des Compendium-Index für ${this?.metadata?.id ?? "?"}:`, err);
    }
    return index;
  };
  _indexPatched = true;
  console.info(`[${MODULE_ID}] CompendiumCollection.getIndex interceptiert — Index-Namen werden übersetzt.`);
  return true;
}

/**
 * Patch already-loaded compendium indexes (in case some were indexed
 * before our override was in place). Iterates every pack in game.packs.
 */
function patchExistingIndexes() {
  const packs = globalThis.game?.packs;
  if (!packs) return;
  let total = 0;
  for (const pack of packs) {
    if (!pack?.index) continue;
    const n = translateIndexEntries(pack.index);
    total += n;
  }
  if (total > 0) {
    console.info(`[${MODULE_ID}] ${total} bereits geladene Index-Einträge nachträglich übersetzt.`);
  }
}

function translateSidebarTab(app, html, context) {
  const root = asElement(html);
  if (!root) return;

  // Only the compendium / item directories contain moves & species.
  // Guard via the tree data so we don't churn unrelated sidebar tabs.
  const tree = context?.tree;
  if (!tree || !Array.isArray(tree.entries) && !Array.isArray(tree.children)) {
    // Fallback: patch any entry-name whose text we can translate directly.
    for (const el of queryAll(root, ".directory-item[data-entry-id] .entry-name, li.directory-item .entry-name")) {
      patchEntryName(el, null);
    }
    return;
  }

  const entries = [];
  if (Array.isArray(tree.entries)) entries.push(...tree.entries);
  if (Array.isArray(tree.children)) {
    for (const child of tree.children) {
      if (child && Array.isArray(child.entries)) entries.push(...child.entries);
    }
  }

  // Build id -> german-name for every translatable entry.
  const idMap = new Map();
  for (const entry of entries) {
    if (!entry) continue;
    const de = trDirectoryEntry(entry);
    if (de) {
      const id = entry.id || entry._id;
      if (id) idMap.set(String(id), de);
    }
  }

  if (!idMap.size) return;

  // Patch each matching DOM node. Use jQuery if available (v14 passes
  // a JQuery object), otherwise native querySelector.
  const patchNode = (el) => {
    const li = el.closest?.(".directory-item[data-entry-id]") || el;
    const id = li.getAttribute?.("data-entry-id") || li.dataset?.entryId;
    const de = id ? idMap.get(String(id)) : null;
    if (de) patchText(el, de);
  };
  for (const el of queryAll(root, ".directory-item[data-entry-id] .entry-name")) {
    patchNode(el);
  }
}

/** Replace the visible text of an entry-name node, preserving any inner
 *  child elements (e.g. level badges, icons) by editing only the first
 *  text-bearing child. Falls back to textContent if structure differs. */
function patchEntryName(el, de) {
  if (!el || !de) {
    const text = el?.textContent?.trim();
    if (!text) return;
    const d = trName(text);
    if (!d || d === text) return;
    patchText(el, d);
    return;
  }
  patchText(el, de);
}

function patchText(el, de) {
  // v14 entry-name nodes look like: <a class="entry-name"><span>Name</span>…</a>
  // or <h4 class="entry-name"><a>Name</a></h4>. Edit the deepest first text node.
  const span = el.querySelector?.("span, a");
  const target = span || el;
  if (target.textContent?.trim() && target.textContent.trim() !== de) {
    target.textContent = de;
  }
}

/* ------------------------------------------------------------------ *
 * Hook registration & bootstrap — see below (registerHooks / init).
 * ------------------------------------------------------------------ */

/**
 * Best-effort re-render of the compendium sidebar and open item/actor
 * sheets once dictionaries are ready. Foundry does not await the async
 * "setup" hook, so the first render pass can happen before the dicts
 * load; this re-paints them after we're ready.
 */
function rerenderAfterReady() {
  if (!globalThis.game?.ready) return;
  try {
    // The compendium sidebar (where the user reported missing names).
    const sidebar = globalThis.ui?.sidebar?.tabs?.compendium
      ?? globalThis.ui?.sidebar?.tabs?.items
      ?? globalThis.game?.ptr?.compendiumBrowser;
    if (sidebar?.render) sidebar.render(false);

    // Open windows: item sheets (moves/species) and actor sheets.
    const windows = globalThis.ui?.windows;
    if (windows) {
      for (const app of Object.values(windows)) {
        if (!app?.render) continue;
        if (app?.item?.type === "move" || app?.item?.type === "species" || app?.actor) {
          app.render(false);
        }
      }
    }
  } catch (err) {
    console.warn(`[${MODULE_ID}] Re-Render nach Ready fehlgeschlagen:`, err);
  }
}

function safe(fn, label) {
  try { fn(); }
  catch (err) { console.warn(`[${MODULE_ID}] Fehler in ${label}:`, err); }
}

/* ------------------------------------------------------------------ *
 * Bootstrap
 *
 * IMPORTANT: the "setup" hook is async but Foundry does NOT await it.
 * If we registered hooks only after `await loadDictionaries()`, the
 * very first render pass (including the compendium sidebar the user
 * opens first) would fire before our hooks exist and we'd miss it.
 *
 * So: register hooks synchronously inside setup, and have each hook
 * guard on DICT.loaded — triggering a load if needed and then
 * re-rendering the originating app once ready.
 * ------------------------------------------------------------------ */

// Tracks the in-flight dictionary load so concurrent renders share it.
let _loadingPromise = null;
function ensureDictionaries() {
  if (DICT.loaded) return Promise.resolve(true);
  if (_loadingPromise) return _loadingPromise;
  _loadingPromise = loadDictionaries().then(() => DICT.loaded);
  return _loadingPromise;
}

function registerHooks() {
  // Translate the PTR2e compendium browser whenever it (re)renders.
  Hooks.on("renderCompendiumBrowser", (app, html) => {
    if (!DICT.loaded) { ensureDictionaries().then(() => app?.render?.(false)); return; }
    safe(() => translateCompendiumBrowser(html), "renderCompendiumBrowser");
  });

  // Item sheets: moves & species.
  Hooks.on("renderItemSheet", (app, html) => {
    if (!DICT.loaded) { ensureDictionaries().then(() => app?.render?.(false)); return; }
    safe(() => translateItemSheet(app, html), "renderItemSheet");
  });

  // Chat messages: attack headers & inline move references.
  Hooks.on("renderChatMessage", (message, html) => {
    if (!DICT.loaded) { ensureDictionaries().then(() => message?.sheet?.render?.(false)); return; }
    safe(() => translateChatMessage(message, html), "renderChatMessage");
  });

  // Actor sheets: move lists & species display.
  Hooks.on("renderActorSheet", (app, html) => {
    if (!DICT.loaded) { ensureDictionaries().then(() => app?.render?.(false)); return; }
    safe(() => translateActorSheet(app, html), "renderActorSheet");
  });

  // Standard Foundry v14 compendium sidebar (CompendiumDirectory is a
  // SidebarTab). This is the hook that actually fires for the
  // "PTR 2e Species" / "PTR 2e Moves" compendium listings.
  Hooks.on("renderSidebarTab", (app, html, context) => {
    if (!DICT.loaded) { ensureDictionaries().then(() => app?.render?.(false)); return; }
    safe(() => translateSidebarTab(app, html, context), "renderSidebarTab");
  });
}

Hooks.once("init", () => {
  const systemId = globalThis.game?.system?.id;
  if (!systemId || !systemId.startsWith("ptr2e")) {
    // Not running PTR2e — nothing to do.
    return;
  }
  // 1) Register DOM hooks early (secondary safety net).
  registerHooks();
  // 2) PRIMARY: intercept CompendiumCollection.getIndex so every
  //    compendium listing (sidebar, browser, drag-drop) shows German
  //    names. The patched method awaits dictionaries internally, so
  //    it works even if called before loading finishes.
  patchCompendiumIndex();
  // 3) Kick off dictionary loading in the background.
  ensureDictionaries();
  console.info(`[${MODULE_ID}] init: Hooks & getIndex-Interception registriert.`);
});

Hooks.once("setup", () => {
  const systemId = globalThis.game?.system?.id;
  if (!systemId || !systemId.startsWith("ptr2e")) return;

  // Expose a tiny API for debugging / other modules.
  const api = {
    id: MODULE_ID,
    sluggify,
    translateMove: (nameOrSlug) => trMoveBySlug(nameOrSlug) || trMoveByName(nameOrSlug),
    translateSpecies: (nameOrSlug) => trSpeciesBySlug(nameOrSlug) || trSpeciesByName(nameOrSlug),
    dictionaries: DICT
  };
  globalThis.game = globalThis.game || {};
  globalThis.game.ptr2eDE = api;

  // Make sure loading has started; once ready, patch existing indexes.
  ensureDictionaries().then((ok) => {
    if (ok) {
      console.info(`[${MODULE_ID}] setup: Wörterbücher geladen. Patche bestehende Indexes.`);
      patchExistingIndexes();
    }
  });
});

// Final safety net: once the world is fully ready, patch existing
// indexes and re-render the compendium sidebar so German names appear.
Hooks.once("ready", () => {
  if (!globalThis.game?.system?.id?.startsWith("ptr2e")) return;
  ensureDictionaries().then(() => {
    patchExistingIndexes();
    rerenderAfterReady();
  });
});
