/**
 * DOM translation engine for the PTR 2e Deutsch module.
 *
 * Translates rendered text by matching it against the German name
 * dictionary (data/names.de.json). Two strategies:
 *   1. Exact match of the whole (trimmed) text node — covers item headers,
 *      compendium rows, chat lines and other standalone names.
 *   2. Word-boundary substring replacement for names embedded in sentences
 *      ("Bulbasaur used Vine Whip") — only keys whose words all appear in
 *      the text are tested, so the cost stays low even with ~5000 entries.
 */

export interface NameDictionaryData {
  types?: Record<string, string>;
  species?: Record<string, string>;
  moves?: Record<string, string>;
  abilities?: Record<string, string>;
  [section: string]: Record<string, string> | undefined;
}

const WORD_SPLIT = /[^a-z0-9]+/;

export class NameDictionary {
  /** lowercase key -> German name */
  private map = new Map<string, string>();
  /** word -> set of keys containing that word */
  private wordIndex = new Map<string, Set<string>>();
  /** keys eligible for substring replacement, longest first */
  private distinctive: string[] = [];
  /** key -> compiled regex (word boundaries, case-insensitive) */
  private regexCache = new Map<string, RegExp>();
  /** key -> compiled regex with spaces instead of hyphens */
  private spaceRegexCache = new Map<string, RegExp>();

  constructor(data: NameDictionaryData) {
    for (const section of Object.values(data)) {
      if (!section) continue;
      for (const [key, value] of Object.entries(section)) {
        this.add(key, value);
      }
    }
    this.distinctive.sort((a, b) => b.length - a.length);
  }

  private add(key: string, value: string): void {
    if (!key || !value) return;
    const lk = key.toLowerCase();
    if (this.map.has(lk)) return;
    this.map.set(lk, value);

    const words = lk.split(WORD_SPLIT).filter(Boolean);
    if (words.length > 0) {
      for (const w of words) {
        let set = this.wordIndex.get(w);
        if (!set) this.wordIndex.set(w, (set = new Set()));
        set.add(lk);
      }
    }
    // Multi-word/hyphenated keys and longer keys are safe for substring
    // replacement; short lowercase slugs are only used for exact matches.
    if (words.length > 1 || key.length >= 6) {
      this.distinctive.push(lk);
    }
  }

  private escapeRegex(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  private regexFor(key: string, spaceVariant = false): RegExp {
    let cache = spaceVariant ? this.spaceRegexCache : this.regexCache;
    let re = cache.get(key);
    if (!re) {
      const base = spaceVariant ? key.replace(/-/g, " ") : key;
      // Join the key's words with flexible whitespace (\s+) so that variants
      // produced by Foundry's rendering (double spaces, tabs, non-breaking
      // spaces \u00a0) still match the canonical key.
      const pattern = base
        .split(/[\s\-]+/)
        .filter(Boolean)
        .map((w) => this.escapeRegex(w))
        .join("\\s+");
      re = new RegExp(`\\b${pattern}\\b`, "gi");
      cache.set(key, re);
    }
    return re;
  }

  /**
   * Translate a single piece of text. Returns the original text when no
   * mapping applies.
   */
  translate(text: string): string {
    if (!text || text.trim() === "") return text;

    // 1) exact whole-text match (normalize internal whitespace so that
    //    variants like "Quick  Attack" or "Quick\u00a0Attack" still resolve)
    const normalized = text.trim().toLowerCase().replace(/\s+/g, " ");
    const exact = this.map.get(normalized);
    if (exact !== undefined) return exact;

    // 2) substring replacement for embedded names
    const lower = text.toLowerCase();
    if (!/[a-z]/.test(lower) || text.length > 400) return text;

    const tokens = new Set(lower.split(WORD_SPLIT).filter(Boolean));
    if (tokens.size === 0) return text;

    // candidate keys: every word of the key must appear in the text
    const counts = new Map<string, number>();
    const wordCountCache = new Map<string, number>();
    for (const token of tokens) {
      const keys = this.wordIndex.get(token);
      if (!keys) continue;
      for (const key of keys) {
        let n = counts.get(key) ?? 0;
        counts.set(key, n + 1);
      }
    }
    const candidates: string[] = [];
    for (const key of counts.keys()) {
      const keyWords = this.keyWordCount(key, wordCountCache);
      if (counts.get(key)! >= keyWords) candidates.push(key);
    }
    if (candidates.length === 0) return text;

    // order longest first so "fire punch" wins over "fire"
    candidates.sort((a, b) => b.length - a.length);

    let result = text;
    for (const key of candidates) {
      const german = this.map.get(key)!;
      for (const spaceVariant of [false, true]) {
        const re = this.regexFor(key, spaceVariant);
        if (!re.test(result)) continue;
        re.lastIndex = 0;
        result = result.replace(re, (match) => {
          // preserve a leading capital letter of the matched source word
          const wasCapitalized = match[0] === match[0].toUpperCase() && match[0] !== match[0].toLowerCase();
          return wasCapitalized ? german[0].toUpperCase() + german.slice(1) : german;
        });
        break;
      }
    }
    return result;
  }

  private keyWordCount(key: string, cache: Map<string, number>): number {
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const n = key.split(WORD_SPLIT).filter(Boolean).length;
    cache.set(key, n);
    return n;
  }

  /**
   * Walk a rendered element and translate all matching text nodes as well as
   * title/placeholder/aria-label attributes.
   */
  translateElement(root: HTMLElement): void {
    if (!root || root.nodeType !== 1) return;

    const skipTags = new Set(["SCRIPT", "STYLE", "TEMPLATE", "TEXTAREA", "INPUT", "OPTION", "NOSCRIPT"]);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    let current: Node | null = walker.nextNode();
    while (current) {
      const parent = current.parentElement;
      if (parent && !skipTags.has(parent.tagName) && !parent.closest("[data-ptr-ger-no-translate]")) {
        nodes.push(current as Text);
      }
      current = walker.nextNode();
    }

    for (const node of nodes) {
      const original = node.textContent;
      if (!original) continue;
      const translated = this.translate(original);
      if (translated !== original) node.textContent = translated;
    }

    for (const el of Array.from(root.querySelectorAll<HTMLElement>("[title],[placeholder],[aria-label]"))) {
      for (const attr of ["title", "placeholder", "aria-label"] as const) {
        const value = el.getAttribute(attr);
        if (value) {
          const translated = this.translate(value);
          if (translated !== value) el.setAttribute(attr, translated);
        }
      }
    }
  }

  /** Normalize the various render-hook payloads into an HTMLElement. */
  static normalizeRoot(html: unknown): HTMLElement | null {
    if (!html) return null;
    if (html instanceof HTMLElement) return html;
    // jQuery object (Foundry V1 render hooks)
    const anyHtml = html as { find?: unknown; 0?: HTMLElement };
    if (typeof anyHtml.find === "function" && anyHtml[0] instanceof HTMLElement) {
      return anyHtml[0];
    }
    // plain array / NodeList
    if (Array.isArray(html) || typeof (html as { item?: unknown }).item === "function") {
      const list = Array.from(html as ArrayLike<unknown>);
      const el = list.find((e) => e instanceof HTMLElement);
      if (el instanceof HTMLElement) return el;
    }
    return null;
  }
}
