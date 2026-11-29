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
  active = true;
}

function deactivate(): void {
  forceGermanOff();
  unregisterHooks();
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

export {};
