/**
 * Forces Foundry's i18n to resolve PTR 2e system strings to German,
 * regardless of the client's UI language setting.
 *
 * Foundry loads a module's lang/<lang>.json only when the client language
 * matches. Since the GM may want German without changing their Foundry UI
 * language (which affects all other systems), the module keeps its own copy
 * of the German catalog and intercepts game.i18n.localize / format / has.
 */

export type Catalog = Record<string, string>;

type I18nApi = {
  localize: (key: string, ...args: unknown[]) => string;
  format: (key: string, data?: Record<string, unknown>) => string;
  has: (key: string) => boolean;
};

let originalLocalize: I18nApi["localize"] | null = null;
let originalFormat: I18nApi["format"] | null = null;
let originalHas: I18nApi["has"] | null = null;

function interpolate(template: string, data?: Record<string, unknown>): string {
  if (!data) return template;
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = data[key];
    return value === undefined || value === null ? "" : String(value);
  });
}

/** Patch game.i18n so system keys resolve to German while enabled. */
export function forceGermanOn(catalog: Catalog): void {
  const i18n = game.i18n as unknown as I18nApi;
  if (originalLocalize) return; // already patched
  originalLocalize = i18n.localize.bind(i18n);
  originalFormat = i18n.format.bind(i18n);
  originalHas = i18n.has.bind(i18n);

  i18n.localize = (key: string, ..._args: unknown[]) => {
    if (Object.prototype.hasOwnProperty.call(catalog, key)) return catalog[key];
    return originalLocalize!(key);
  };

  i18n.format = (key: string, data?: Record<string, unknown>) => {
    if (Object.prototype.hasOwnProperty.call(catalog, key)) {
      return interpolate(catalog[key], data);
    }
    return originalFormat!(key, data);
  };

  i18n.has = (key: string) => {
    if (Object.prototype.hasOwnProperty.call(catalog, key)) return true;
    return originalHas!(key);
  };
}

/** Restore the original game.i18n behaviour. */
export function forceGermanOff(): void {
  const i18n = game.i18n as unknown as I18nApi;
  if (!originalLocalize) return;
  i18n.localize = originalLocalize;
  i18n.format = originalFormat!;
  i18n.has = originalHas!;
  originalLocalize = null;
  originalFormat = null;
  originalHas = null;
}
