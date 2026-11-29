/**
 * Test for the PTR 2e Deutsch module's DOM translation:
 *   1. Compendium list items that already exist in the DOM when the module
 *      activates are translated by the initial sweep.
 *   2. Compendium list items added AFTER activation are translated by the
 *      MutationObserver (the PTR 2e compendium browser appends li elements
 *      asynchronously after rendering).
 *
 * Run: node scripts/test-observer.mjs
 */
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const dom = new JSDOM(`<!DOCTYPE html>
<html><body>
  <ul class="item-list result-list">
    <li class="item flexrow" data-entry-uuid="1">
      <div class="name"><a class="item-link">Absorb</a></div>
    </li>
    <li class="item flexrow" data-entry-uuid="2">
      <div class="name"><a class="item-link">Quick  Attack</a></div>
    </li>
  </ul>
</body></html>`, { url: "http://localhost/", pretendToBeVisual: true });

// Wire up the globals the module expects.
globalThis.document = dom.window.document;
globalThis.window = dom.window;
globalThis.MutationObserver = dom.window.MutationObserver;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.NodeFilter = dom.window.NodeFilter;
globalThis.Node = dom.window.Node;

// Minimal Foundry shim.
globalThis.game = {
  system: { id: "ptr2e" },
  modules: { get: () => ({ path: "." }) },
  settings: { get: () => true, register: () => {} },
  i18n: { localize: (k) => k, format: (k) => k, has: () => false },
  notifications: { notify: (m) => console.log("notify:", m) },
};
globalThis.Hooks = { once: () => {}, on: () => {}, off: () => {} };

// Mock fetch: resolve the module's data files from disk.
globalThis.fetch = async (url) => {
  let file;
  if (url.includes("names.de.json")) file = "data/names.de.json";
  else if (url.includes("de.json")) file = "lang/de.json";
  else throw new Error("unexpected fetch: " + url);
  const text = readFileSync(file, "utf8");
  return { ok: true, json: async () => JSON.parse(text) };
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const assert = (cond, msg) => {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
  console.log("PASS:", msg);
};

const names = () => Array.from(document.querySelectorAll("div.name a.item-link")).map((a) => a.textContent);

// Import the built module and activate it.
const mod = await import(pathToFileURL(process.cwd() + "/module.mjs").href);
await mod.apply();

// 1) Initial sweep: pre-existing compendium items must be translated.
assert(names()[0] === "Absorber", `pre-existing item translated (got: "${names()[0]}")`);
assert(names()[1] === "Ruckzuckhieb", `pre-existing item with whitespace variant translated (got: "${names()[1]}")`);

// 2) Observer: items appended after activation must be translated too.
const ul = document.querySelector("ul.item-list");
const li = document.createElement("li");
li.className = "item flexrow";
li.innerHTML = `<div class="name"><a class="item-link">Sky Attack</a></div>`;
ul.appendChild(li);
await sleep(200);
const names2 = names();
assert(names2[2] === "Himmelsfeger", `observer-translated new item (got: "${names2[2]}")`);

// 3) Character-data change on an existing element must also be caught.
li.querySelector("a").textContent = "Stored Power";
await sleep(200);
assert(names()[2] === "Kraftvorrat", `observer-translated characterData change (got: "${names()[2]}")`);

console.log("\nAll observer/sweep tests passed.");
