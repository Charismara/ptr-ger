#!/usr/bin/env python3
"""
Builds lang/de.json from tools/en-reference.json (a vendored copy of the
ptr2e system's static/lang/en.json) using the German translations in
tools/de_translations.py.

Keys missing from the translation table fall back to the English source
string and are reported, so the table can be completed incrementally.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from de_translations import TRANSLATIONS

ROOT = Path(__file__).resolve().parent.parent
EN_PATH = ROOT / "tools" / "en-reference.json"
OUT_PATH = ROOT / "lang" / "de.json"


def translate_value(key: str, value: str) -> str:
    if key in TRANSLATIONS:
        return TRANSLATIONS[key]
    return value


def main() -> int:
    with open(EN_PATH, encoding="utf-8") as f:
        en = json.load(f)

    de: dict = {}
    missing: list[str] = []

    def walk(src: dict, dst: dict, prefix: str):
        for k, v in src.items():
            key = f"{prefix}{k}"
            if isinstance(v, dict):
                walk(v, dst.setdefault(k, {}), f"{key}.")
            else:
                translated = translate_value(key, v)
                if key not in TRANSLATIONS:
                    missing.append(key)
                dst.setdefault(k, translated)

    walk(en, de, "")

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(de, f, ensure_ascii=False, indent=2)

    print(f"Wrote {OUT_PATH} ({OUT_PATH.stat().st_size} bytes)")
    print(f"Translated: {len(TRANSLATIONS)} keys; missing: {len(missing)}")
    if missing:
        print("Missing keys:")
        for key in missing:
            print("  -", key)
    return 0 if not missing else 1


if __name__ == "__main__":
    sys.exit(main())
