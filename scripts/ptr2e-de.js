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
  moves: null,               // slug -> German move name
  species: null,             // slug -> German species name
  abilities: null,           // slug -> German ability name
  revMoves: null,            // english name (lowercased) -> German move name  (for mixed-text token matching)
  revSpecies: null,          // english name (lowercased) -> German species name
  revAbilities: null,        // english name (lowercased) -> German ability name
  descriptions: null,        // "moveSlug__actionSlug" -> German description HTML
  abilityDescriptions: null, // "abilitySlug" -> German ability description HTML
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
const trAbilityBySlug = (slug) => bySlug(DICT.abilities, slug);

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
  if (item.type === "ability") {
    const slug = item.system?.slug || sluggify(item.name);
    return trAbilityBySlug(slug);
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
  if (DICT.revAbilities && DICT.revAbilities[key]) return DICT.revAbilities[key];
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
  return trMoveBySlug(sluggify(t)) || trSpeciesBySlug(sluggify(t)) || trAbilityBySlug(sluggify(t));
}

const isMoveOrSpecies = (type) => type === "move" || type === "species" || type === "ability";

/* ------------------------------------------------------------------ *
 * Dictionary loading
 * ------------------------------------------------------------------ */

async function loadDictionaries() {
  const base = `modules/${MODULE_ID}/lang/de/`;
  try {
    const [moves, species, revMoves, revSpecies, descriptions,
           abilities, abilityDescriptions] = await Promise.all([
      fetch(`${base}moves.json`).then((r) => r.json()),
      fetch(`${base}species.json`).then((r) => r.json()),
      fetch(`${base}reverse-moves.json`).then((r) => r.json()),
      fetch(`${base}reverse-species.json`).then((r) => r.json()),
      fetch(`${base}move-descriptions.json`).then((r) => r.json()),
      fetch(`${base}abilities.json`).then((r) => r.json()),
      fetch(`${base}ability-descriptions.json`).then((r) => r.json())
    ]);
    DICT.moves = Object.assign(Object.create(null), moves);
    DICT.species = Object.assign(Object.create(null), species);
    DICT.abilities = Object.assign(Object.create(null), abilities);
    DICT.revMoves = revMoves;
    DICT.revSpecies = revSpecies;
    // Build reverse ability map at runtime: english name (lowercased) -> German name
    // Also include slug -> German name for token replacement in descriptions.
    const revAb = Object.create(null);
    for (const [slug, deName] of Object.entries(abilities)) {
      revAb[slug] = deName;
      revAb[slug.replace(/-/g, " ")] = deName;
      // Reconstruct the English name from the slug and add it as a key.
      // The slug is derived from the English name, so this is reliable.
      const enName = slug.replace(/-/g, " ");
      revAb[enName.toLowerCase()] = deName;
    }
    DICT.revAbilities = revAb;
    DICT.descriptions = descriptions;
    DICT.abilityDescriptions = abilityDescriptions;
    DICT.loaded = true;
    console.info(
      `[${MODULE_ID}] Wörterbücher geladen: ` +
      `${Object.keys(moves).length} Attacken, ` +
      `${Object.keys(species).length} Pokémon, ` +
      `${Object.keys(abilities).length} Fähigkeiten, ` +
      `${Object.keys(descriptions).length} Move-Beschreibungen, ` +
      `${Object.keys(abilityDescriptions).length} Ability-Beschreibungen.`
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
  for (const m of [DICT.revMoves, DICT.revSpecies, DICT.revAbilities]) {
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
    const de = DICT.revMoves[en] || DICT.revSpecies[en] || DICT.revAbilities[en];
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

function translateItemSheetContent(app, item, root) {
  if (!item || !isMoveOrSpecies(item.type)) return;

  const de = trItem(app, item);
  // For custom PTR2e items with no German name, we still want to
  // translate the description (if available) and legend labels.
  const hasName = !!de;

  if (!root) return;

  // 1) The name input in the sheet header
  //    Template: {{formInput item.schema.fields.name value=source.name class="title"}}
  //    -> <input class="title" name="name">
  //    In read-only / compendium mode the input is still rendered (disabled).
  if (hasName) {
    const nameInput = root.querySelector?.('input.title[name="name"], input[name="name"]');
    if (nameInput && nameInput.value !== de) {
      nameInput.value = de;
      nameInput.setAttribute("value", de);
    }
  }

  // 2) Window title — lives in the outer .window-app frame.
  //    In V2 the element may not be in the DOM yet during the render hook,
  //    so we try .closest() first, then defer via microtask as a fallback.
  if (hasName) {
    const updateWindowTitle = () => {
      const winApp = root.closest?.(".window-app")
        || root.ownerDocument?.querySelector?.(`[data-application-id="${app.id ?? app.appId}"]`)
        || root.ownerDocument?.querySelector?.(`[data-app-id="${app.appId}"]`);
      if (winApp) {
        const titleEl = winApp.querySelector?.(".window-title");
        if (titleEl && titleEl.textContent?.trim() === item.name) {
          titleEl.textContent = de;
        }
      }
    };
    updateWindowTitle();
    if (!root.closest?.(".window-app")) {
      Promise.resolve().then(updateWindowTitle);
    }
  }

  // 3) Action names within the move sheet (e.g. "Acrobatics (Unburdened)")
  if (item.type === "move" && hasName) {
    for (const el of queryAll(root, ".action-name, .move-action .name, [data-action-slug] .name")) {
      const text = el.textContent?.trim();
      if (!text) continue;
      if (text.startsWith(item.name)) {
        el.textContent = text.replace(item.name, de);
      } else {
        const direct = trMoveByName(text);
        if (direct) el.textContent = direct;
      }
    }
  }

  // 4) Translate the effect description(s).
  if (item.type === "move") {
    translateMoveDescriptions(app, item, root);
  }

  // 5) For abilities, translate the description.
  if (item.type === "ability") {
    translateAbilityDescriptions(app, item, root);
  }

  // 6) Translate hardcoded English <legend> labels.
  translateLegendLabels(root);
}

/** V1 compatibility wrapper — V1 ItemSheet passes (app, html) with jQuery html. */
function translateItemSheet(app, html) {
  const item = app?.item;
  if (!item) return;
  const root = asElement(html);
  if (!root) return;
  translateItemSheetContent(app, item, root);
}

/**
 * Find the DOM element displaying a given English description and replace
 * its innerHTML with a (pre-enriched) German translation.
 *
 * PTR2e renders descriptions in two layouts:
 *  • Moves:  <section class="attack-description"><fieldset><legend>…</legend>
 *            <article>{{{enrichedDescription}}}</article></fieldset></section>
 *  • Abilities: <fieldset><legend>…</legend>{{{enrichedDescription}}}</fieldset>
 *               (no <article> wrapper — enriched HTML is a direct fieldset child)
 *
 * We match candidates by comparing their text content against the original
 * English description's text (stripped of HTML / enrichers).
 *
 * @returns true if a replacement was made.
 */
function findAndReplaceDescription(root, origDesc, enrichedDesc) {
  if (!origDesc || !enrichedDesc) return false;
  const origText = origDesc
    .replace(/<[^>]+>/g, " ")
    .replace(/@\w+\[[^\]]+\](\{[^}]*\})?/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!origText || origText.length < 5) return false;
  const snippet = origText.slice(0, 50);

  // 1) Moves: <article> inside .attack-description or any fieldset.
  for (const article of queryAll(root, ".attack-description article, fieldset article")) {
    const txt = (article.textContent || "").replace(/\s+/g, " ").trim();
    if (txt.includes(snippet)) {
      article.innerHTML = enrichedDesc;
      return true;
    }
  }

  // 2) Abilities: enriched HTML sits directly inside a <fieldset> as
  //    non-legend children. Find the matching fieldset, remove its
  //    non-legend children, and inject the German HTML after the legend.
  for (const fs of queryAll(root, "fieldset")) {
    const children = Array.from(fs.children || []);
    const contentEls = children.filter(c => c.tagName !== "LEGEND");
    if (!contentEls.length) continue;
    const contentText = contentEls
      .map(c => c.textContent || "")
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (contentText.includes(snippet)) {
      for (const c of contentEls) c.remove();
      const legend = children.find(c => c.tagName === "LEGEND");
      if (legend) {
        legend.insertAdjacentHTML("afterend", enrichedDesc);
      } else {
        fs.insertAdjacentHTML("afterbegin", enrichedDesc);
      }
      return true;
    }
  }

  // 3) Fallback: generic description containers.
  for (const el of queryAll(root, ".description, .enriched-content, .editor-content, .form-group .form-fields")) {
    const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
    if (txt.includes(snippet)) {
      el.innerHTML = enrichedDesc;
      return true;
    }
  }

  return false;
}

/**
 * Translate hardcoded English <legend> labels in PTR2e item-sheet
 * templates (e.g. "Effect Description", "Move Overview").
 */
function translateLegendLabels(root) {
  const MAP = {
    "Effect Description": "Effekt-Beschreibung",
    "Move Overview": "Attacken-Übersicht",
    "Ability Overview": "Fähigkeiten-Übersicht",
    "Species Overview": "Spezies-Übersicht",
  };
  for (const legend of queryAll(root, "legend")) {
    const text = (legend.textContent || "").trim();
    if (MAP[text]) legend.textContent = MAP[text];
  }
}

/**
 * Replace rendered move-description HTML with the German translation,
 * re-enriching it so @Affliction/@Trait/@UUID links stay functional.
 */
function translateMoveDescriptions(app, item, root) {
  if (!DICT.descriptions) return;
  const moveSlug = item.system?.slug || sluggify(item.name);
  const actions = item.system?.actions;
  if (!actions) return;

  // The enriched description is rendered inside the sheet. We find
  // description containers and replace their innerHTML. The PTR2e move
  // sheet uses formField with enriched=enrichedDescription, which renders
  // as a .form-group > .form-fields > div (or similar) containing the
  // enriched HTML.
  //
  // Strategy: for each action, look up the German description, enrich it,
  // and inject it. We match description containers by their content —
  // find elements whose text contains English rule-text markers.
  const enrich = globalThis.TextEditor?.enrichHTML ?? (async (s) => s);

  (async () => {
    let replaced = 0;
    let actionIdx = 0;
    for (const action of (Array.isArray(actions) ? actions : Array.from(actions))) {
      const actionSlug = action.slug || sluggify(action.name || "");
      // Include action index in the key — some moves (Shore Up, Purifying
      // Wave) have multiple actions with the same slug but different
      // descriptions. The index disambiguates them.
      const key = `${moveSlug}__${actionSlug}__${actionIdx}`;
      // Fall back to the non-indexed key for backwards compatibility.
      const deDesc = DICT.descriptions[key] ?? DICT.descriptions[`${moveSlug}__${actionSlug}`];
      actionIdx++;
      if (!deDesc) continue;

      // Enrich the German description (resolves @Enricher into links).
      let enriched;
      try {
        enriched = typeof enrich === "function"
          ? await enrich(deDesc, { secrets: false, documents: true, links: true })
          : deDesc;
      } catch {
        enriched = deDesc;
      }

      // Find the description container for this action and replace its
      // content with the enriched German translation.
      const origDesc = action.description || "";
      if (!origDesc) continue;
      if (findAndReplaceDescription(root, origDesc, enriched)) {
        replaced++;
      }
    }
    if (replaced > 0) {
      console.debug(`[${MODULE_ID}] translateMoveDescriptions: ${replaced} Beschreibung(en) übersetzt für ${item.name}.`);
    }
  })();
}

/**
 * Replace rendered ability-description HTML with the German translation,
 * re-enriching it so @Affliction/@Trait/@UUID links stay functional.
 * Abilities have a single description (system.description), keyed by slug.
 */
function translateAbilityDescriptions(app, item, root) {
  if (!DICT.abilityDescriptions) return;
  const abilitySlug = item.system?.slug || sluggify(item.name);
  const deDesc = DICT.abilityDescriptions[abilitySlug];
  if (!deDesc) return;

  const origDesc = item.system?.description || "";
  if (!origDesc) return;

  const enrich = globalThis.TextEditor?.enrichHTML ?? (async (s) => s);

  (async () => {
    let enriched;
    try {
      enriched = typeof enrich === "function"
        ? await enrich(deDesc, { secrets: false, documents: true, links: true })
        : deDesc;
    } catch {
      enriched = deDesc;
    }
    if (findAndReplaceDescription(root, origDesc, enriched)) {
      console.debug(`[${MODULE_ID}] translateAbilityDescriptions: Beschreibung übersetzt für ${item.name}.`);
    }
  })();
}

/* ------------------------------------------------------------------ *
 * PTR2e custom tooltip system (TooltipsPTR2e)
 *
 * PTR2e renders rich action/attack tooltips into the global #tooltip
 * element via its own TooltipsPTR2e class (a MutationObserver on
 * #tooltip). The tooltip content uses the action.hbs / move.hbs
 * templates with the ORIGINAL English action name and enriched
 * description — our sheet-level translations don't apply because the
 * tooltip HTML is generated dynamically from the document data.
 *
 * We set up our own MutationObserver on #tooltip to translate the
 * rendered content: the <h2> action name, the <article> description,
 * and legend labels. The action slug is read from
 * game.tooltip.element.dataset.slug (the hovered element).
 * ------------------------------------------------------------------ */

let _tooltipObserver = null;
let _tooltipTranslating = false;

/**
 * Translate the content of the #tooltip element after PTR2e renders an
 * action/attack/ability tooltip into it.
 */
function translateTooltipContent() {
  if (_tooltipTranslating) return;
  const tooltip = globalThis.document?.getElementById?.("tooltip");
  if (!tooltip) return;
  // Skip if the tooltip is empty or not active.
  if (!tooltip.classList?.contains("active")) return;
  if (!tooltip.children?.length) return;

  // Determine the hovered element.
  const hoveredEl = globalThis.game?.tooltip?.element;

  // Try to get slug from the hovered element. The token panel uses
  // data-action="<slug>"; the hotbar uses data-action="execute" (a UI
  // action, not a slug). So filter out known UI actions.
  let slug = null;
  let isAttack = false;
  if (hoveredEl) {
    slug = hoveredEl.dataset?.slug;
    if (!slug) {
      const da = hoveredEl.dataset?.action;
      if (da && !_UI_ACTIONS.has(da)) slug = da;
    }
    const hoverCls = hoveredEl.classList ? Array.from(hoveredEl.classList) : [];
    isAttack = hoverCls.includes("attack");
  }
  // Also check tooltip classes (PTR2e adds "attack" for attack tooltips).
  const tooltipCls = tooltip.classList ? Array.from(tooltip.classList) : [];
  if (tooltipCls.includes("attack")) isAttack = true;

  // Look up German name + description by slug.
  let deName = null;
  let deDesc = null;
  if (slug) {
    if (isAttack) {
      deName = trMoveBySlug(slug);
      deDesc = DICT.descriptions?.[`${slug}__${slug}__0`]
        ?? DICT.descriptions?.[`${slug}__${slug}`];
    } else {
      deName = trAbilityBySlug(slug) || trMoveBySlug(slug);
      deDesc = DICT.abilityDescriptions?.[slug]
        ?? DICT.descriptions?.[`${slug}__${slug}__0`];
    }
  }

  // Fallback: read the <h2> text from the tooltip and look up by name.
  // This handles the hotbar case where data-action="execute" (not a slug)
  // and the real identifier is only in the rendered tooltip content.
  if (!deName) {
    const h2 = tooltip.querySelector("h2");
    if (h2) {
      const h2Text = h2.textContent?.trim();
      if (h2Text) {
        deName = trName(h2Text);
        if (deName) {
          // Derive slug from the name for description lookup.
          const derivedSlug = sluggify(h2Text);
          deDesc = DICT.descriptions?.[`${derivedSlug}__${derivedSlug}__0`]
            ?? DICT.descriptions?.[`${derivedSlug}__${derivedSlug}`]
            ?? DICT.abilityDescriptions?.[derivedSlug];
        }
      }
    }
  }

  const hasName = !!deName;
  const hasDesc = !!deDesc;
  if (!hasName && !hasDesc) {
    // Still translate labels even if name/desc lookup failed.
    _tooltipTranslating = true;
    try {
      translateLegendLabels(tooltip);
      for (const el of queryAll(tooltip, "legend, p, small, button, span")) {
        const text = (el.textContent || "").trim();
        if (ACTOR_LABELS[text]) el.textContent = ACTOR_LABELS[text];
        if (HUD_EXTRA_LABELS[text]) el.textContent = HUD_EXTRA_LABELS[text];
      }
    } finally { _tooltipTranslating = false; }
    return;
  }

  _tooltipTranslating = true;
  try {
    // 1) Translate the action name in <h2>.
    if (hasName) {
      for (const h2 of queryAll(tooltip, "h2")) {
        h2.textContent = deName;
        break;
      }
    }

    // 2) Translate legend labels (synchronous).
    translateLegendLabels(tooltip);
    for (const el of queryAll(tooltip, "legend, p, small, button, span")) {
      const text = (el.textContent || "").trim();
      if (ACTOR_LABELS[text]) { el.textContent = ACTOR_LABELS[text]; continue; }
      if (HUD_EXTRA_LABELS[text]) el.textContent = HUD_EXTRA_LABELS[text];
    }

    // 3) Translate the description in <article> (async — needs enrichment).
    if (hasDesc) {
      const enrich = globalThis.TextEditor?.enrichHTML ?? (async (s) => s);
      (async () => {
        try {
          const enriched = typeof enrich === "function"
            ? await enrich(deDesc, { secrets: false, documents: true, links: true })
            : deDesc;
          for (const article of queryAll(tooltip, "article")) {
            const txt = (article.textContent || "").trim();
            if (txt.length > 5) {
              article.innerHTML = enriched;
              break;
            }
          }
        } catch { /* enrichment failed — leave original */ }
        finally { _tooltipTranslating = false; }
      })();
    } else {
      _tooltipTranslating = false;
    }

    // 4) Translate content-links inside the tooltip (species refs etc.).
    for (const el of queryAll(tooltip, "a.content-link, a.item-link")) {
      const text = el.textContent?.trim();
      if (!text) continue;
      const de = trName(text);
      if (de && de !== text) {
        const icon = el.querySelector?.("i");
        el.textContent = de;
        if (icon) el.prepend(icon);
      }
    }
  } catch (err) {
    _tooltipTranslating = false;
  }
}

/**
 * Set up a MutationObserver on the #tooltip element so that whenever
 * PTR2e renders tooltip content, we translate it. Called at setup.
 * Retries a few times in case #tooltip isn't in the DOM yet.
 */
function setupTooltipObserver(retries = 5) {
  const tooltip = globalThis.document?.getElementById?.("tooltip");
  if (!tooltip) {
    if (retries > 0) {
      globalThis.setTimeout?.(() => setupTooltipObserver(retries - 1), 500);
    }
    return false;
  }
  if (_tooltipObserver) return true;

  const MO = globalThis.MutationObserver ?? globalThis.window?.MutationObserver;
  if (typeof MO !== "function") {
    console.warn(`[${MODULE_ID}] MutationObserver nicht verfügbar — Tooltip-Übersetzung deaktiviert.`);
    return false;
  }
  _tooltipObserver = new MO(() => {
    // PTR2e renders tooltip content asynchronously (template render +
    // TextEditor.enrichHTML). We try twice: once on the next animation
    // frame (catches synchronous mutations) and once after a short delay
    // (catches the async content that arrives slightly later).
    const raf = globalThis.requestAnimationFrame ?? globalThis.window?.requestAnimationFrame;
    const tryTranslate = () => { try { translateTooltipContent(); } catch {} };
    if (typeof raf === "function") { raf(tryTranslate); }
    else { globalThis.setTimeout?.(tryTranslate, 0); }
    // Retry after 150ms for async-enriched content.
    globalThis.setTimeout?.(tryTranslate, 150);
  });
  _tooltipObserver.observe(tooltip, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  return true;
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
 * Actor sheets — move lists, species display, nature, token names
 * ------------------------------------------------------------------ */

/**
 * Official German Pokémon nature names (25 of 36 PTR2e natures have
 * official equivalents). The 11 PTR2e-custom natures (cuddly, distracted,
 * proud, etc.) stay in English per the user's decision.
 */
const NATURES_DE = {
  hardy: "Robust", lonely: "Solo", brave: "Mutig", adamant: "Hart",
  naughty: "Frech", bold: "Kühn", docile: "Sanft", relaxed: "Locker",
  impish: "Pfiffig", lax: "Hitzig", timid: "Zaghaft", hasty: "Hastig",
  serious: "Ernst", jolly: "Froh", naive: "Naiv", modest: "Mäßig",
  mild: "Mild", quiet: "Ruhig", bashful: "Schüchtern", rash: "Hitzköpfig",
  calm: "Ruhe", gentle: "Zart", sassy: "Eigen", careful: "Sorgsam",
  quirky: "Kauzig",
};

/**
 * Translate the nature <select> dropdown options. PTR2e renders natures
 * as "Nature (+stat -stat)" text. We replace the nature name portion
 * with the German equivalent where available.
 */
function translateNatureSelect(root) {
  const sel = root.querySelector?.('select[name="system.nature"]');
  if (!sel) return;
  for (const opt of Array.from(sel.options || [])) {
    const val = opt.value;
    if (!val) continue;
    const deName = NATURES_DE[val];
    if (!deName) continue;
    // The option text is "Adamant (+atk -spa)" — replace the leading
    // capitalized nature name with the German one.
    opt.textContent = opt.textContent.replace(/^[A-Za-z]+/, deName);
  }
}

/**
 * Translate action names (moves, abilities, generic actions) on the actor
 * sheet. PTR2e renders each action as a <div class="action" data-slug="..."
 * data-item-id="..."> with a <span class="action-name"> child.
 */
// Known UI button actions (data-action values that are NOT slugs).
const _UI_ACTIONS = new Set([
  "execute", "tab", "roll-attack", "action-to-chat", "action-edit",
  "edit-movelist", "edit-abilitylist", "open-actor", "open-entry",
  "luck-roll", "rest", "open-perk-web", "edit-skills",
]);

function translateActionNames(root) {
  // Actor sheet: .action[data-slug] elements
  // Token panel: .action[data-action="<slug>"] elements (data-action IS the slug)
  for (const actionDiv of queryAll(root, ".action[data-slug], .action[data-item-id], .action[data-action], .attack-item, .action-item")) {
    const cls = actionDiv.className || "";
    // Read slug from data-slug (actor sheet) or data-action (token panel).
    // For data-action, skip known UI button actions.
    let slug = actionDiv.getAttribute?.("data-slug")
      || actionDiv.dataset?.slug;
    if (!slug) {
      const da = actionDiv.getAttribute?.("data-action") || actionDiv.dataset?.action;
      if (da && !_UI_ACTIONS.has(da)) slug = da;
    }
    if (!slug) continue;

    let de = null;
    if (cls.includes("attack")) {
      de = trMoveBySlug(slug);
    } else {
      de = trAbilityBySlug(slug) || trMoveBySlug(slug);
    }
    if (!de) continue;

    // Replace the name text. Different templates use different containers:
    //  • Actor sheet: <span class="action-name">
    //  • Token panel: <div class="name">
    //  • Hotbar: <span class="label">
    const nameEl = actionDiv.querySelector?.(".action-name")
      || actionDiv.querySelector?.(".name")
      || actionDiv.querySelector?.(".label");
    if (nameEl) {
      const inner = nameEl.querySelector?.("span");
      if (inner) {
        inner.textContent = de;
      } else {
        // Only replace if the text is the English name (not a label like
        // "Available Attack Slot").
        const text = nameEl.textContent?.trim();
        if (text && text !== "Available Attack Slot" && text !== "Available Ability Slot") {
          nameEl.textContent = de;
        }
      }
    }
    // Also update the data-tooltip which echoes the action name.
    const tip = actionDiv.getAttribute?.("data-tooltip") || "";
    if (tip && tip === slug) {
      actionDiv.setAttribute("data-tooltip", de);
    } else if (tip) {
      // The tooltip might be the English name — translate if it matches.
      const tipDe = trName(tip);
      if (tipDe) actionDiv.setAttribute("data-tooltip", tipDe);
    }
    // The dice tooltip: "Roll {{action.name}}"
    const dice = actionDiv.querySelector?.('.dice[data-tooltip]');
    if (dice) {
      const dt = dice.getAttribute?.("data-tooltip") || "";
      if (dt.startsWith("Roll ")) {
        dice.setAttribute("data-tooltip", "Würfeln: " + de);
      }
    }
    // alt text on images
    for (const img of queryAll(actionDiv, "img[alt]")) {
      const alt = img.getAttribute?.("alt") || "";
      if (alt && trName(alt)) img.setAttribute("alt", trName(alt));
    }
  }

  // Hotbar slots: <li class="slot" data-uuid="..."> with <span class="label">
  // The label text is the attack/action name. Translate by matching text.
  for (const slot of queryAll(root, ".slot[data-uuid] .label, li.slot .label")) {
    const text = slot.textContent?.trim();
    if (!text) continue;
    const de = trName(text);
    if (de && de !== text) slot.textContent = de;
  }
}

/**
 * Translate token-panel / hotbar specific labels not covered by
 * ACTOR_LABELS.
 */
const HUD_EXTRA_LABELS = {
  "Available Attack Slot": "Freier Attacken-Slot",
  "No Attacks Found": "Keine Attacken gefunden",
  "No Actions Found": "Keine Aktionen gefunden",
  "No Passives Found": "Keine Passives gefunden",
  "No Effect Description Provided": "Keine Effekt-Beschreibung vorhanden",
};

/**
 * General HUD/panel translation pass. Called for ANY ApplicationV2 render
 * that contains action elements (token panel, hotbar, etc.).
 */
function translateHudContent(root) {
  if (!root) return;
  // 1) Action names (moves, abilities, generic actions).
  translateActionNames(root);
  // 2) Labels (<p>, <small>, <span>, <legend>, <label>, buttons).
  for (const el of queryAll(root, "p, small, legend, span, label, button")) {
    const text = (el.textContent || "").trim();
    if (ACTOR_LABELS[text]) { el.textContent = ACTOR_LABELS[text]; continue; }
    if (HUD_EXTRA_LABELS[text]) el.textContent = HUD_EXTRA_LABELS[text];
  }
  // 3) data-tooltip attributes with label text.
  for (const el of root.querySelectorAll?.("[data-tooltip]") ?? []) {
    const tip = el.getAttribute?.("data-tooltip") || "";
    if (ACTOR_LABELS[tip]) { el.setAttribute("data-tooltip", ACTOR_LABELS[tip]); continue; }
    if (HUD_EXTRA_LABELS[tip]) el.setAttribute("data-tooltip", HUD_EXTRA_LABELS[tip]);
  }
  // 4) Content/item links.
  for (const el of queryAll(root, "a.content-link, a.item-link")) {
    const text = el.textContent?.trim();
    if (!text) continue;
    const de = trName(text);
    if (de && de !== text) {
      const icon = el.querySelector?.("i");
      el.textContent = de;
      if (icon) el.prepend(icon);
    }
  }

  // 5) data-tooltip-text attributes (hotbar slots use this for the
  //    attack/action name shown in Foundry's plain tooltip).
  for (const el of root.querySelectorAll?.("[data-tooltip-text]") ?? []) {
    const tip = el.getAttribute?.("data-tooltip-text") || "";
    if (!tip) continue;
    const de = trName(tip);
    if (de && de !== tip) el.setAttribute("data-tooltip-text", de);
  }

  // 6) aria-label attributes (also contain the action name).
  for (const el of root.querySelectorAll?.("[aria-label]") ?? []) {
    const label = el.getAttribute?.("aria-label") || "";
    if (!label) continue;
    const de = trName(label);
    if (de && de !== label) el.setAttribute("aria-label", de);
  }

  // 7) alt attributes on action images.
  for (const img of queryAll(root, "img[alt]")) {
    const alt = img.getAttribute?.("alt") || "";
    if (!alt) continue;
    const de = trName(alt);
    if (de && de !== alt) img.setAttribute("alt", de);
  }
}

/**
 * Translate the species name displayed in the actor sidebar. PTR2e renders
 * it as a content-link: <a class="content-link" ...>{{species.name}}</a>.
 */
function translateSpeciesLink(root, actor) {
  // The species link in the sidebar has data-id="actorspeciesitem".
  for (const el of queryAll(root, '.species a.content-link, .species-link a.content-link, a[data-id="actorspeciesitem"]')) {
    const text = el.textContent?.trim();
    if (!text) continue;
    const spSlug = actor?.system?.species?.slug;
    let de = null;
    if (spSlug) de = trSpeciesBySlug(spSlug);
    de ??= trSpeciesByName(text);
    if (de && de !== text) {
      // Preserve the <i> icon, replace only the text node.
      const icon = el.querySelector?.("i");
      el.textContent = de;
      if (icon) el.prepend(icon);
    }
  }
}

/**
 * Translate hardcoded English labels on the actor sheet (section headers,
 * legends, button tooltips, etc.).
 */
const ACTOR_LABELS = {
  // Action tab
  "Attack Slots": "Attacken-Slots",
  "Known Attacks": "Bekannte Attacken",
  "Available Move Slot": "Freier Attacken-Slot",
  "Other Attacks": "Andere Attacken",
  "Generic Actions": "Allgemeine Aktionen",
  "Passives": "Passives",
  // Abilities
  "Ability Slots": "Fähigkeiten-Slots",
  "Available Abilities": "Verfügbare Fähigkeiten",
  "Other Abilities": "Andere Fähigkeiten",
  "Available Ability Slot": "Freier Fähigkeiten-Slot",
  // Overview / Effectiveness
  "Effectiveness": "Effektivität",
  "Super Effective": "Sehr effektiv",
  "Immunities": "Immunitäten",
  "Not Very Effective": "Nicht sehr effektiv",
  "No weaknesses": "Keine Schwächen",
  "No immunities": "Keine Immunitäten",
  // Tooltips / buttons
  "Edit Action": "Aktion bearbeiten",
  "Edit Ability": "Fähigkeit bearbeiten",
  "Species Item": "Spezies-Item",
  "Consume Power Points": "AP verbrauchen",
  "Consume PP": "AP verbrauchen",
  "Delay Attack": "Attacke verzögern",
  "Add Summon to Combat": "Beschwörung zum Kampf hinzufügen",
  "Create Summon": "Beschwörung erstellen",
  "No Effect Description Provided": "Keine Effekt-Beschreibung vorhanden",
  "Range": "Reichweite",
  "Cost": "Kosten",
};

function translateActorLabels(root) {
  // <p>, <legend>, <small>, <span> with direct text content.
  for (const el of queryAll(root, "p, legend, small, span")) {
    const text = (el.textContent || "").trim();
    if (ACTOR_LABELS[text]) el.textContent = ACTOR_LABELS[text];
  }
  // data-tooltip attributes that are exact label matches.
  for (const el of root.querySelectorAll?.("[data-tooltip]") ?? []) {
    const tip = el.getAttribute?.("data-tooltip") || "";
    if (ACTOR_LABELS[tip]) el.setAttribute("data-tooltip", ACTOR_LABELS[tip]);
  }
  // Button text.
  for (const btn of queryAll(root, "button")) {
    const text = (btn.textContent || "").trim();
    if (ACTOR_LABELS[text]) btn.textContent = ACTOR_LABELS[text];
  }
}

function translateActorSheetContent(app, actor, root) {
  if (!actor || !root) return;

  // 1) Move & ability action names (data-slug on .action divs).
  translateActionNames(root);

  // 2) Species name in the sidebar content-link.
  translateSpeciesLink(root, actor);

  // 3) Nature dropdown.
  translateNatureSelect(root);

  // 4) Hardcoded English labels.
  translateActorLabels(root);

  // 5) Also translate any item-links / content-links that reference
  //    known moves/species/abilities by name.
  for (const el of queryAll(root, "a.content-link, a.item-link")) {
    const text = el.textContent?.trim();
    if (!text) continue;
    const de = trName(text);
    if (de && de !== text) {
      const icon = el.querySelector?.("i");
      el.textContent = de;
      if (icon) el.prepend(icon);
    }
  }
}

/** V1 compatibility wrapper. */
function translateActorSheet(app, html) {
  const root = asElement(html);
  if (!root) return;
  translateActorSheetContent(app, app?.actor, root);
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
  if (type === "ability") {
    const slug = entry.system?.slug || sluggify(name);
    return trAbilityBySlug(slug);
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
 * Normalize any compendium-index-like object into an array of entry
 * objects. Handles: Foundry Collection (Map subclass that may iterate
 * values OR [key,value] pairs), plain arrays, and objects exposing a
 * `.contents` array. Each yielded item that is a [key, value] pair is
 * unwrapped to its value.
 */
function indexToArray(index) {
  if (!index) return [];
  // .contents array (DocumentCollection)
  if (Array.isArray(index.contents)) return index.contents.slice();
  // plain array
  if (Array.isArray(index)) return index.slice();
  // iterable (Map / Collection)
  if (typeof index[Symbol.iterator] === "function") {
    const out = [];
    for (const item of index) {
      // Foundry Collection iterates values; a raw Map iterates
      // [key, value] pairs. Unwrap pairs whose value is an object
      // with the expected index shape.
      if (Array.isArray(item) && item.length === 2 && item[1] && typeof item[1] === "object") {
        out.push(item[1]);
      } else {
        out.push(item);
      }
    }
    return out;
  }
  return [];
}

/**
 * Translate the `name` field of every move/species entry in a
 * CompendiumIndex (a Collection/Map of CompendiumIndexData).
 * @param {object} index  the index collection (or array)
 */
function translateIndexEntries(index) {
  const entries = indexToArray(index);
  let count = 0;
  for (const entry of entries) {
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

/**
 * Comprehensive diagnostic — run `game.ptr2eDE.diagnose()` in the browser
 * console to see exactly what the module is doing in this environment.
 * Returns and logs a structured report.
 */
function diagnose() {
  const g = globalThis.game || {};
  const report = {
    module: MODULE_ID,
    foundryVersion: g.version,
    systemId: g.system?.id,
    dictsLoaded: DICT.loaded,
    moveCount: DICT.moves ? Object.keys(DICT.moves).length : 0,
    speciesCount: DICT.species ? Object.keys(DICT.species).length : 0,
    abilityCount: DICT.abilities ? Object.keys(DICT.abilities).length : 0,
    abilityDescCount: DICT.abilityDescriptions ? Object.keys(DICT.abilityDescriptions).length : 0,
    indexPatched: _indexPatched,
    CompendiumCollectionExists: !!(globalThis.CompendiumCollection ?? g.foundry?.collections?.CompendiumCollection),
    packs: [],
    sampleLookups: {}
  };

  // Sample translations
  report.sampleLookups = {
    "move:absorb": trMoveBySlug("absorb"),
    "move:tackle": trMoveBySlug("tackle"),
    "move:Psychic(name)": trMoveByName("Psychic"),
    "species:bulbasaur": trSpeciesByName("bulbasaur"),
    "species:golem-alolan": trSpeciesByName("golem-alolan"),
    "trName:Absorb": trName("Absorb"),
    "trName:bulbasaur": trName("bulbasaur")
  };

  // Inspect every PTR2e compendium pack
  const packs = g.packs;
  if (packs) {
    for (const pack of packs) {
      const md = pack?.metadata || {};
      const isPtr2e = md.system === "ptr2e" || md.packageName === "ptr2e" || (md.id || "").includes("core-");
      if (!isPtr2e && !["core-species", "core-moves"].includes(md.id)) continue;
      const idx = pack?.index;
      let size = 0, sampleEntry = null;
      try {
        const entries = indexToArray(idx);
        size = entries.length;
        const first = entries[0];
        if (first) {
          sampleEntry = {
            _id: first._id, type: first.type, name: first.name,
            hasSystem: !!first.system, systemSlug: first.system?.slug,
            keys: Object.keys(first)
          };
        }
      } catch (err) { sampleEntry = { error: String(err) }; }
      report.packs.push({
        id: md.id,
        type: md.type,
        indexed: pack?.indexed,
        indexSize: size,
        sampleEntry
      });
    }
  }

  console.group(`[${MODULE_ID}] Diagnose`);
  console.log("Report:", report);
  console.log("Dictionaries loaded:", report.dictsLoaded);
  console.log("getIndex patched:", report.indexPatched);
  console.log("CompendiumCollection exists:", report.CompendiumCollectionExists);
  console.log("Sample lookups:", report.sampleLookups);
  console.log("PTR2e packs:", report.packs);
  console.groupEnd();
  return report;
}

function translateSidebarTab(app, html, context) {
  const root = asElement(html);
  if (!root) return;

  // APPROACH 1 (most robust): directly translate any .entry-name whose
  // visible text matches a known English move/species name. This does
  // NOT rely on data-entry-id, system.slug, or context.tree structure —
  // it works purely on the rendered text, so it is immune to index
  // field availability, lazy-loading order, and jQuery/native quirks.
  // trName() only returns a translation for EXACT matches, so unrelated
  // entries (perks, folders) are never touched.
  let domCount = 0;
  for (const el of queryAll(root, ".entry-name, .directory-item .name, .document-name")) {
    // v14 entry-name nodes: <a class="entry-name"><span>Name</span></a>
    // or <h4 class="entry-name document-name"><a>Name</a></h4>.
    // Translate the deepest text-bearing child.
    const target = el.querySelector?.("span, a") || el;
    const text = target?.textContent?.trim();
    if (!text) continue;
    const de = trName(text);
    if (de && de !== text) {
      target.textContent = de;
      domCount++;
    }
  }

  // APPROACH 2 (data-layer): also patch the context.tree entry objects
  // in-place, so any downstream consumer (and future re-renders that
  // reuse the cached tree) sees translated names.
  const tree = context?.tree;
  if (tree) {
    const treeEntries = [];
    if (Array.isArray(tree.entries)) treeEntries.push(...tree.entries);
    if (Array.isArray(tree.children)) {
      for (const child of tree.children) {
        if (child && Array.isArray(child.entries)) treeEntries.push(...child.entries);
      }
    }
    for (const entry of treeEntries) {
      if (!entry || !entry.type || !entry.name) continue;
      const de = trDirectoryEntry(entry);
      if (de && de !== entry.name) entry.name = de;
    }
  }

  if (domCount > 0) {
    console.debug(`[${MODULE_ID}] renderSidebarTab: ${domCount} Namen im DOM übersetzt.`);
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

  // Item sheets (V1 compat — PTR2e uses V2, but keep this for safety).
  Hooks.on("renderItemSheet", (app, html) => {
    if (!DICT.loaded) { ensureDictionaries().then(() => app?.render?.(false)); return; }
    safe(() => translateItemSheet(app, html), "renderItemSheet");
  });

  // ApplicationV2 sheets — PTR2e extends ItemSheetV2, ActorSheetV2,
  // TokenPanel, and HotbarPTR2e (all ApplicationV2). The V1
  // "renderItemSheet"/"renderActorSheet" hooks do NOT fire for V2
  // sheets; instead Foundry fires "renderApplicationV2" with
  // (app, element, context, options) where element is a native HTMLElement.
  Hooks.on("renderApplicationV2", (app, element) => {
    const root = element instanceof globalThis.HTMLElement ? element : asElement(element);
    if (!root) return;

    // Item sheets (moves, species, abilities).
    const item = app?.item;
    if (item) {
      const dn = item.documentName;
      if ((!dn || dn === "Item") && isMoveOrSpecies(item.type)) {
        if (!DICT.loaded) { ensureDictionaries().then(() => app?.render?.(false)); return; }
        safe(() => translateItemSheetContent(app, item, root), "renderApplicationV2:item");
      }
      return;
    }

    // Actor sheets (Pokémon actors with moves, species, nature).
    const actor = app?.actor;
    if (actor) {
      const dn = actor.documentName;
      if (!dn || dn === "Actor") {
        if (!DICT.loaded) { ensureDictionaries().then(() => app?.render?.(false)); return; }
        safe(() => translateActorSheetContent(app, actor, root), "renderApplicationV2:actor");
      }
      return;
    }

    // Token panel & hotbar: these have app.token (not app.item/actor).
    // Detect by checking if the rendered HTML contains action elements.
    const hasActions = root.querySelector?.(".action[data-slug], .action[data-action], .attack-item, .action-item, .slot[data-uuid]");
    if (hasActions) {
      if (!DICT.loaded) { ensureDictionaries().then(() => app?.render?.(false)); return; }
      safe(() => translateHudContent(root), "renderApplicationV2:hud");
    }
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
    translateAbility: (nameOrSlug) => trAbilityBySlug(nameOrSlug) || trReverse(nameOrSlug),
    translateName: trName,
    diagnose,
    /** Re-translate every loaded compendium index and re-render the
     *  sidebar. Useful after a manual dictionary update. */
    retranslate: () => {
      patchExistingIndexes();
      rerenderAfterReady();
    },
    dictionaries: DICT
  };
  globalThis.game = globalThis.game || {};
  globalThis.game.ptr2eDE = api;

  // Set up the tooltip observer to translate PTR2e's custom action
  // tooltips (move/ability name + description shown on hover).
  setupTooltipObserver();
  // Retry once on "ready" in case #tooltip wasn't in the DOM at setup.
  Hooks.once("ready", () => { if (!setupTooltipObserver()) {} });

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
