/**
 * PTR 2e Deutsch — Foundry VTT module for Pokemon Tabletop Reunited:
 * Evolved (2e).
 *
 * Lets the Gamemaster switch the game language to German:
 *   - UI strings of the PTR 2e system are forced to German (game.i18n patch).
 *   - Pokémon, moves, abilities and types are displayed with their official
 *     German names by translating rendered HTML (sheets, chat, sidebar,
 *     compendium) via a name dictionary.
 *
 * The GM toggles the feature in Module Settings ("PTR 2e Deutsch"). The
 * setting is world-scoped, so all clients in the world render German once
 * the GM activates it.
 */

import { NameDictionary, type NameDictionaryData } from "./translate";
import { forceGermanOff, forceGermanOn, type Catalog } from "./i18n";

const MODULE_ID = "ptr2e-german";
const SETTING_KEY = "forceGerman";

declare global {
  // Minimal Foundry global shims (esbuild does not type-check, this is for
  // editor support only).
  // eslint-disable-next-line no-var
  var game: any;
  // eslint-disable-next-line no-var
  var Hooks: any;
}

let dictionary: NameDictionary | null = null;
let catalog: Catalog | null = null;
let active = false;
let warnedNoSystem = false;

// MutationObserver that catches content added to the DOM *after* the render
// hooks fired — e.g. move lists in sheets, compendium item cards, tabs and
// dynamically injected rows. The render hooks only see the HTML at render
// time; anything inserted later (via JS, tab switching, sortable lists) is
// missed. The observer watches the whole body and translates any newly added
// element/text so it works regardless of the rendering mechanism.
// (Declarations and start/stop helpers live further below.)

const RENDER_HOOKS = [
  "renderActorSheet",
  "renderActorSheetV2",
  "renderItemSheet",
  "renderItemSheetV2",
  "renderDocumentSheet",
  "renderActorDirectory",
  "renderItemDirectory",
  "renderCompendium",
  "renderChatMessage",
  "renderChatMessageHTML",
  "renderItemSummary",
];

const hookHandlers = new Map<string, (event: unknown, html: unknown) => void>();

function notify(message: string, type: "info" | "warn" | "error" = "info"): void {
  try {
    game.notifications.notify(message, type);
  } catch {
    // notifications may be unavailable during early init
  }
}

function getModulePath(): string | null {
  const mod = game.modules?.get(MODULE_ID);
  return mod?.path ?? null;
}

async function loadAssets(): Promise<boolean> {
  const path = getModulePath();
  if (!path) return false;
  try {
    const [namesData, langData] = await Promise.all([
      fetch(`${path}/data/names.de.json`).then((r) => r.json() as Promise<NameDictionaryData>),
      fetch(`${path}/lang/de.json`).then((r) => r.json() as Promise<Catalog>),
    ]);
    dictionary = new NameDictionary(namesData);
    catalog = langData;
    return true;
  } catch (err) {
    notify(
      `PTR 2e Deutsch: Daten konnten nicht geladen werden (${String(err)}). Bitte Foundry neu starten.`,
      "error"
    );
    return false;
  }
}

function makeHookHandler() {
  return (_event: unknown, html: unknown) => {
    if (!active || !dictionary) return;
    const root = NameDictionary.normalizeRoot(html);
    if (root) dictionary.translateElement(root);
  };
}

function registerHooks(): void {
  for (const hook of RENDER_HOOKS) {
    const handler = makeHookHandler();
    hookHandlers.set(hook, handler);
    Hooks.on(hook, handler);
  }
}

function unregisterHooks(): void {
  for (const [hook, handler] of hookHandlers) {
    Hooks.off(hook, handler);
  }
  hookHandlers.clear();
}

// Queue of DOM nodes to translate, filled by the observer and flushed on a
// short debounce so a burst of mutations is handled in one pass.
const mutationRoots: Element[] = [];
let mutationScheduled = false;

function handleMutations(): void {
  mutationScheduled = false;
  if (!active || !dictionary) return;
  // Copy the queue before clearing it — `roots` and `mutationRoots` would
  // otherwise reference the same array, so clearing it would leave `roots`
  // empty and the loop would translate nothing.
  const roots = mutationRoots.slice();
  mutationRoots.length = 0;
  for (const root of roots) {
    if (root && root.nodeType === 1) {
      dictionary.translateElement(root as HTMLElement);
    }
  }
}

let mutationObserver: MutationObserver | null = null;

/**
 * Translate content that is already in the DOM when the module activates —
 * e.g. a compendium window that was opened before the setting was enabled.
 * The observer only sees mutations that happen after it starts, so without
 * this sweep already-rendered windows stay in English.
 */
function sweepExistingContent(): void {
  if (!active || !dictionary) return;
  try {
    dictionary.translateElement(document.body);
  } catch {
    // body may be unavailable in rare early-init edge cases
  }
}

function startObserver(): void {
  if (mutationObserver) return;
  mutationObserver = new MutationObserver((mutations: MutationRecord[]) => {
    if (!active || !dictionary) return;
    for (const m of mutations) {
      // Newly added nodes: translate them and their subtrees.
      for (const node of m.addedNodes) {
        if (node.nodeType === 1) {
          mutationRoots.push(node as Element);
        } else if (node.nodeType === 3 && m.target?.parentElement?.nodeType === 1) {
          // A newly inserted text node (e.g. set via textContent/innerHTML)
          // is not an element — translate its parent instead.
          mutationRoots.push(m.target.parentElement);
        }
      }
      // Text content changes inside existing elements: translate the parent.
      if (m.type === "characterData" && m.target?.parentElement?.nodeType === 1) {
        mutationRoots.push(m.target.parentElement);
      }
    }
    if (!mutationScheduled) {
      mutationScheduled = true;
      setTimeout(handleMutations, 60);
    }
  });
  mutationObserver.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
}

function stopObserver(): void {
  if (mutationObserver) {
    mutationObserver.disconnect();
    mutationObserver = null;
  }
  mutationScheduled = false;
  mutationRoots.length = 0;
}

async function apply(): Promise<void> {
  if (active) {
    deactivate();
  }
  const enabled = game.settings?.get(MODULE_ID, SETTING_KEY) === true;
  if (!enabled) return;

  if (game.system?.id !== "ptr2e") {
    if (!warnedNoSystem) {
      warnedNoSystem = true;
      notify("PTR 2e Deutsch: Das PTR 2e-System ist nicht aktiviert.", "warn");
    }
    return;
  }

  if (!dictionary || !catalog) {
    if (!(await loadAssets())) return;
  }

  forceGermanOn(catalog);
  registerHooks();
  startObserver();
  active = true;
  sweepExistingContent();
}

function deactivate(): void {
  forceGermanOff();
  unregisterHooks();
  stopObserver();
  active = false;
}

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, SETTING_KEY, {
    name: "Deutsch als Spielsprache erzwingen",
    hint: "Wechselt die gesamte PTR 2e-Oberfläche und alle Spieldaten (Pokémon, Attacken, Fähigkeiten, Typen) ins Deutsche — unabhängig von der Foundry-Sprache. Nur für Gamemaster sichtbar; gilt für alle Clients der Welt.",
    scope: "world",
    type: Boolean,
    default: false,
    config: true,
    requireGM: true,
  });
});

Hooks.once("ready", () => {
  void apply();
});

Hooks.on("settingsChanged", (settings: Record<string, unknown>) => {
  if (MODULE_ID in settings && SETTING_KEY in settings) {
    void apply();
  }
});

export { apply, deactivate };
