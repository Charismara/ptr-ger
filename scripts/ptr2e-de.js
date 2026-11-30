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
 * Technischer Ansatz: nicht-invasive Übersetzung zur Render-Zeit über
 * Foundry-Hooks. Persistente Compendium-/Dokumentdaten werden NICHT
 * verändert — nur die angezeigten Namen. Der Slug (`system.slug`)
 * bleibt unangetastet, sodass alle Move-/Species-Referenzen intakt
 * bleiben.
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
    // Split once on the first "'s ": left = origin, right = attack
    const idx = text.indexOf("'s ");
    const origin = text.slice(0, idx).trim();
    const attack = text.slice(idx + 4).trim();
    // origin = Pokémon (species), attack = move.
    const originDe = trSpeciesByName(origin);
    const attackDe = trMoveByName(attack);
    if (originDe || attackDe) {
      const trail = text.slice(idx + 4 + attack.length); // preserve trailing punctuation/whitespace
      // German genitive: append 's' to names not ending in s/x/z
      let genitive = "";
      if (originDe) {
        const last = originDe.slice(-1).toLowerCase();
        genitive = (last === "s" || last === "x" || last === "z") ? "'" : "s";
      }
      h3.textContent = `${originDe || origin}${originDe ? genitive : "'s"} ${attackDe || attack}${trail}`;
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
 * Standard Foundry compendium sidebar
 * ------------------------------------------------------------------ */

function translateCompendiumSidebar(app, html) {
  const root = asElement(html);
  if (!root) return;
  // The sidebar lists compendium *documents* (items) with their names.
  for (const el of queryAll(root, ".directory-item .document-name, .compendium .entry-name, .directory-list .name")) {
    const text = el.textContent?.trim();
    if (!text) continue;
    const de = trName(text);
    if (de && de !== text) el.textContent = de;
  }
}

/* ------------------------------------------------------------------ *
 * Hook registration
 * ------------------------------------------------------------------ */

function registerHooks() {
  // Translate the PTR2e compendium browser whenever it (re)renders.
  Hooks.on("renderCompendiumBrowser", (app, html) => {
    safe(() => translateCompendiumBrowser(html), "renderCompendiumBrowser");
  });

  // Item sheets: moves & species.
  Hooks.on("renderItemSheet", (app, html) => {
    safe(() => translateItemSheet(app, html), "renderItemSheet");
  });

  // Chat messages: attack headers & inline move references.
  Hooks.on("renderChatMessage", (message, html) => {
    safe(() => translateChatMessage(message, html), "renderChatMessage");
  });

  // Actor sheets: move lists & species display.
  Hooks.on("renderActorSheet", (app, html) => {
    safe(() => translateActorSheet(app, html), "renderActorSheet");
  });

  // Standard Foundry compendium directory sidebar.
  Hooks.on("renderCompendium", (app, html) => {
    safe(() => translateCompendiumSidebar(html), "renderCompendium");
  });
}

/**
 * Best-effort re-render of applications that may have been drawn before
 * the dictionaries finished loading (setup is async; Foundry does not
 * await it). Only triggered when the game is already `ready`, i.e. when
 * we were too late for the initial render pass.
 */
function rerenderOpenApps() {
  if (!globalThis.game?.ready) return;
  try {
    const windows = globalThis.ui?.windows;
    if (windows) {
      for (const app of Object.values(windows)) {
        if (app?.render && (app instanceof CONFIG?.Item?.sheetClass || app instanceof CONFIG?.Item?.documentClass?.prototype?.constructor?.sheetClass)) {
          app.render(false);
        } else if (app?.item?.type === "move" || app?.item?.type === "species" || app?.actor) {
          app.render(false);
        }
      }
    }
    if (globalThis.game.ptr?.compendiumBrowser?.rendered) {
      globalThis.game.ptr.compendiumBrowser.render(false);
    }
  } catch (err) {
    console.warn(`[${MODULE_ID}] Re-Render offener Fenster fehlgeschlagen:`, err);
  }
}

function safe(fn, label) {
  try { fn(); }
  catch (err) { console.warn(`[${MODULE_ID}] Fehler in ${label}:`, err); }
}

/* ------------------------------------------------------------------ *
 * Bootstrap
 * ------------------------------------------------------------------ */

Hooks.once("setup", async () => {
  const systemId = globalThis.game?.system?.id;
  if (!systemId || !systemId.startsWith("ptr2e")) {
    // Not running PTR2e — nothing to do.
    return;
  }
  await loadDictionaries();
  if (!DICT.loaded) return;
  registerHooks();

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
  console.info(`[${MODULE_ID}] Aktiv. API verfügbar unter game.ptr2eDE.`);

  // If we were too late for the initial render pass, refresh open windows.
  rerenderOpenApps();
});
