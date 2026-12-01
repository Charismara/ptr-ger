#!/usr/bin/env python3
"""
Translate PTR2e move descriptions EN -> DE (clause-pattern based).

Strategy:
  1. Protect HTML tags, @Enricher[...], dice, numbers, %-values, and
     "[Type]" / "Type-Type" tokens by replacing them with placeholders
     so text patterns can be matched cleanly.
  2. Apply regex-based CLAUSE rewrites that capture whole recurring
     sentence skeletons and emit grammatically correct German, keeping
     the placeholders in the right German positions.
  3. Apply a TERM table for any remaining standalone rule vocabulary.
  4. Restore all placeholders.

This yields proper German sentence structure (e.g. "Bei Treffer hat das
Ziel eine 30 %-Chance, @Affliction[poison 5] zu erhalten.") instead of
word-salad. References, values, dice and enrichers are preserved verbatim.
"""
import json, re, sys

GLOSSARY = json.load(open(sys.argv[1]))

# ---------- placeholder system ----------
# Placeholders use the format \x00P<digits>\x00. The "P" prefix is a word
# character, which means the digits after it have NO leading word boundary
# (\b) — so NUM_RE (\b\d+\b) will NOT eat them. It also means LEFTOVER
# word-boundary patterns like \ba\b or \bis\b will NOT match inside
# placeholders, since "P0", "P1" etc. are not standalone words.
_PH = []  # list of original protected strings
def _stash(s):
    _PH.append(s)
    return f"\x00P{len(_PH) - 1}\x00"
def _restore(s):
    return re.sub(r"\x00P(\d+)\x00", lambda m: _PH[int(m.group(1))], s)

# protect, in order: enrichers(+label), html tags, dice, percents, [Bracketed], Type-Type
ENRICHER_RE = re.compile(r"@(?:Affliction|Trait|UUID|Tick)\[[^\[\]]+\](?:\{[^}]*\})?")
HTML_RE     = re.compile(r"<[^>]+>")
DICE_RE     = re.compile(r"\d+d\d+(?:[+\-]\d+)?(?:\s*\+\s*\d+d\d+)?")
PCT_RE      = re.compile(r"\d+%")
NUM_RE      = re.compile(r"\b\d+(?:[.,]\d+)?\b")
BRACKET_RE  = re.compile(r"\[[^\[\]]+\]")
TYPETYPE_RE = re.compile(r"[A-Z][a-z]+-[Tt]ype")

# Official German Pokémon type names (used in "X-Type" tokens)
TYPE_NAMES = {
    "Normal": "Normal", "Fire": "Feuer", "Water": "Wasser", "Electric": "Elektro",
    "Grass": "Pflanze", "Ice": "Eis", "Fighting": "Kampf", "Poison": "Gift",
    "Ground": "Boden", "Flying": "Flug", "Psychic": "Psycho", "Bug": "Käfer",
    "Rock": "Gestein", "Ghost": "Geist", "Dragon": "Drache", "Dark": "Unlicht",
    "Steel": "Stahl", "Fairy": "Fee", "Crystal": "Kristall",
    "Light": "Licht", "Wind": "Wind", "Sound": "Klang",
}

def _translate_type_token(m):
    """Translate 'Poison-Type' or 'Dragon-type' -> 'Gift-Typ'."""
    token = m.group(0)
    # Split on '-Type' or '-type' (case-insensitive)
    import re as _re
    parts = _re.split(r'-[Tt]ype', token)
    type_en = parts[0]
    type_de = TYPE_NAMES.get(type_en, type_en)
    return f"{type_de}-Typ"

def protect(desc):
    _PH.clear()
    def go(re_, repl):
        nonlocal desc
        desc = re_.sub(lambda m: _stash(repl(m)) if callable(repl) else _stash(repl) if repl is None else _stash(repl), desc)
    # enrichers kept verbatim
    desc = ENRICHER_RE.sub(lambda m: _stash(m.group(0)), desc)
    # Protect @-prefixed enricher type names that weren't caught by
    # ENRICHER_RE (e.g. malformed "@Affliction[bound[" where the bracket
    # is wrong). This prevents "\bAffliction\b" replacements from
    # corrupting enricher syntax.
    desc = re.sub(r"@(?:Affliction|Trait|UUID|Tick)(?![a-z])", lambda m: _stash(m.group(0)), desc)
    desc = HTML_RE.sub(lambda m: _stash(m.group(0)), desc)
    desc = DICE_RE.sub(lambda m: _stash(m.group(0)), desc)
    desc = PCT_RE.sub(lambda m: _stash(m.group(0)), desc)
    # bracketed [Poison], [Dark], [Priority X], [Trainer] ...
    desc = BRACKET_RE.sub(lambda m: _stash(m.group(0)), desc)
    # Type-Type tokens: translate type name to German first, then stash
    desc = TYPETYPE_RE.sub(lambda m: _stash(_translate_type_token(m)), desc)
    # plain numbers last (after dice/pct so they aren't sub-matched)
    desc = NUM_RE.sub(lambda m: _stash(m.group(0)), desc)
    return desc

# ---------- clause patterns ----------
# Each entry: (regex, replacement). Applied in order; first match wins per
# location via re.sub. Patterns are written against the PROTECTED text,
# so "\x00N\x00" placeholders stand for tokens. We use a generic token
# placeholder symbol P = r"\x00\d+\x00" in patterns.
P = r"\x00P\d+\x00"

CLAUSES = [
    # --- labels ---
    (re.compile(r"Effect:\s*"), "Effekt: "),
    (re.compile(r"Trigger:\s*"), "Auslöser: "),
    (re.compile(r"Requirement:\s*"), "Voraussetzung: "),
    (re.compile(r"Note:\s*"), "Hinweis: "),
    (re.compile(r"Notes:\s*"), "Hinweise: "),

    # --- Z-move trigger boilerplate ---
    (re.compile(r"User's partner uses Z-Pose! and triggers the appropriate Z-Crystal\."), "Der Partner des Anwenders nutzt Z-Pose! und aktiviert den entsprechenden Z-Kristall."),
    (re.compile(r"User's partner uses Z-Pose! and triggers the appropriate Z-Power-Crystal\."), "Der Partner des Anwenders nutzt Z-Pose! und aktiviert den entsprechenden Z-Kraft-Kristall."),
    (re.compile(r"Z-Crystal as an Accessory Item and a"), "Z-Kristall als Accessoire und eine"),
    (re.compile(r"Z-Power-Crystal as an Accessory Item and"), "Z-Kraft-Kristall als Accessoire und"),
    (re.compile(r"on the user's Active List\."), "auf der Aktiv-Liste des Anwenders."),
    (re.compile(r"attack on the user's Active List"), "Attacke auf der Aktiv-Liste des Anwenders"),

    # --- "On hit," openers ---
    (re.compile(r"On hit,\s*"), "Bei Treffer "),
    (re.compile(r"On resolution,\s*"), "Bei Auflösung "),
    (re.compile(r"On resolution\s*"), "Bei Auflösung "),

    # --- common sentence-level phrases (fix word order) ---
    (re.compile(r"This attack may only be used if"), "Diese Attacke darf nur genutzt werden, falls"),
    (re.compile(r"This attack may only be used"), "Diese Attacke darf nur genutzt werden"),
    (re.compile(r"may only be used if"), "darf nur genutzt werden, falls"),
    (re.compile(r"may only be used"), "darf nur genutzt werden"),
    (re.compile(r"After this attack resolves,?\s*"), "Nachdem diese Attacke aufgelöst wurde, "),
    (re.compile(r"the user freely uses"), "der Anwender nutzt frei"),
    (re.compile(r"freely uses"), "nutzt frei"),
    (re.compile(r"immediately after"), "unmittelbar nach"),
    (re.compile(r"take half damage from"), "erhalten halben Schaden durch"),
    (re.compile(r"is more powerful"), "ist mächtiger"),
    (re.compile(r"compared to"), "im Vergleich zu"),
    (re.compile(r"ranging from"), "im Bereich von"),
    (re.compile(r"is holding"), "hält"),
    (re.compile(r"regardless of"), "unabhängig von"),
    (re.compile(r"in addition to"), "zusätzlich zu"),
    (re.compile(r"on the field"), "auf dem Feld"),
    (re.compile(r"Contact attack"), "Kontakt-Attacke"),
    (re.compile(r"damaging attacks"), "schadensverursachende Attacken"),
    (re.compile(r"Bug-typed"), "Käfer-Typ"),
    (re.compile(r"-typed"), "-Typ"),

    # --- more sentence-level patterns ---
    (re.compile(rf"For ({P}) Rounds,\s*"), r"Für \1 Runden, "),
    (re.compile(rf"For ({P}) Round,\s*"), r"Für \1 Runde, "),
    (re.compile(r"For\s+"), "Für "),
    (re.compile(r"Target takes their Activation"), "Das Ziel erhält seine Aktivierung"),
    (re.compile(r"Target takes"), "Das Ziel erhält"),
    (re.compile(r"Snow Weather"), "Schnee-Wetter"),
    (re.compile(r"Rain Weather"), "Regen-Wetter"),
    (re.compile(r"Sun Weather"), "Sonnen-Wetter"),
    (re.compile(r"Hail Weather"), "Hagel-Wetter"),
    (re.compile(r"Sandstorm Weather"), "Sandsturm-Wetter"),
    (re.compile(r"\bends\b"), "endet"),
    (re.compile(r"\bend\b"), "endet"),
    (re.compile(r"\bresolve[s]?\b"), "aufgelöst"),
    (re.compile(r"\bresolves\b"), "wird aufgelöst"),
    (re.compile(r"Belt Items"), "Gürtel-Items"),
    (re.compile(r"Belt Item"), "Gürtel-Item"),
    (re.compile(r"Held Items"), "getragene Items"),
    (re.compile(r"Held Item"), "getragenes Item"),
    (re.compile(r"\barea\b"), "Bereich"),
    (re.compile(r"\bcontaining\b"), "enthält"),
    (re.compile(r"\btouching\b"), "berührt"),
    (re.compile(r"\bacross\b"), "über"),
    (re.compile(r"\bquickly\b"), "schnell"),
    (re.compile(r"\bspikes\b"), "Stacheln"),
    (re.compile(r"\bspike\b"), "Stachel"),
    (re.compile(r"\bweave\b"), "Geflecht"),
    (re.compile(r"\bwebs\b"), "Netze"),
    (re.compile(r"\bweb\b"), "Netz"),
    (re.compile(r"\bbushes\b"), "Sträucher"),
    (re.compile(r"\bbush\b"), "Strauch"),
    (re.compile(r"\belectricity\b"), "Elektrizität"),
    (re.compile(r"\bedges\b"), "Kanten"),
    (re.compile(r"\bedge\b"), "Kante"),
    (re.compile(r"\bSmoggy\b"), "Neblig"),
    (re.compile(r"\bSmog\b"), "Smog"),
    (re.compile(r"\bReflect\b"), "Reflektor"),
    (re.compile(r"\bfood\b"), "Nahrung"),
    (re.compile(r"\bFood\b"), "Nahrung"),
    (re.compile(r"\bhealing\b"), "Heilungs-"),
    (re.compile(r"\bincrease\b"), "erhöhen"),
    (re.compile(r"\bincrease's\b"), "erhöhungs"),
    (re.compile(r"\btotal[s]?\b"), "Gesamt"),
    (re.compile(r"\bnote\b"), "Notiz"),
    (re.compile(r"\bprevious\b"), "vorherige"),
    (re.compile(r"\bsince\b"), "seit"),
    (re.compile(r"\bEarthbound\b"), "Erdgebunden"),
    (re.compile(r"\bContact\b"), "Kontakt"),
    (re.compile(r"\bcontact\b"), "Kontakt"),
    (re.compile(r"\battacking\b"), "angreifende"),
    (re.compile(r"\btriggering\b"), "auslösende"),
    (re.compile(r"\bfailing\b"), "die fehlschlagen"),
    (re.compile(r"\bactivate\b"), "aktivieren"),
    (re.compile(r"\bsecondary\b"), "sekundäre"),
    (re.compile(r"\bway\b"), "Weise"),

    # --- final batch of common words ---
    (re.compile(r"\bless\b"), "weniger"),
    (re.compile(r"\bmore\b"), "mehr"),
    (re.compile(r"\brestored\b"), "wiederhergestellt"),
    (re.compile(r"\brestore\b"), "wiederherstellen"),
    (re.compile(r"\bcured\b"), "geheilt"),
    (re.compile(r"\bcure\b"), "heilen"),
    (re.compile(r"\binflicted\b"), "zugefügt"),
    (re.compile(r"\binflict\b"), "zufügen"),
    (re.compile(r"\bsacrifices\b"), "opfert"),
    (re.compile(r"\bsacrifice\b"), "opfern"),
    (re.compile(r"\bcreates\b"), "erschafft"),
    (re.compile(r"\bcreate\b"), "erschaffen"),
    (re.compile(r"\bequal\b"), "gleich"),
    (re.compile(r"\bDeals\b"), "Fügt"),
    (re.compile(r"\brelocate\b"), "versetzen"),
    (re.compile(r"\bopen\b"), "freie"),
    (re.compile(r"\bWide Line\b"), "breite Linie"),
    (re.compile(r"\bcentered\b"), "zentriert"),
    (re.compile(r"\boriginal\b"), "ursprüngliche"),
    (re.compile(r"\bWeakness\b"), "Schwäche"),
    (re.compile(r"\bweakness\b"), "Schwäche"),
    (re.compile(r"\bis set to\b"), "wird gesetzt auf"),
    (re.compile(r"\bset\b"), "gesetzt"),
    (re.compile(r"\bset zu\b"), "gesetzt auf"),
    (re.compile(r"\bSunny\b"), "Sonnig"),
    (re.compile(r"\bClear\b"), "Klar"),
    (re.compile(r"\bdeclared\b"), "ausgerufen"),
    (re.compile(r"\bburrowing\b"), "grabend"),
    (re.compile(r"\bswimming\b"), "schwimmend"),
    (re.compile(r"\bThen\b"), "Dann"),
    (re.compile(r"\bState\b"), "Zustand"),
    (re.compile(r"\bstate\b"), "Zustand"),
    (re.compile(r"\bthemself\b"), "sich"),
    (re.compile(r"\bthemselves\b"), "sich"),
    (re.compile(r"\bMax\b"), "Max."),
    (re.compile(r"\bMajor\b"), "Schwere"),
    (re.compile(r"\bMinor\b"), "Leichte"),

    # --- remaining common words (batch) ---
    # demonstratives / pronouns
    (re.compile(r"\bthose\b"), "jene"),
    (re.compile(r"\bThese\b"), "Diese"),
    (re.compile(r"\bthese\b"), "diese"),
    (re.compile(r"\beither\b"), "entweder"),
    (re.compile(r"\bother\b"), "andere"),
    # prepositions
    (re.compile(r"\bbelow\b"), "unter"),
    (re.compile(r"\babove\b"), "über"),
    (re.compile(r"\badjacent\b"), "angrenzend"),
    (re.compile(r"\bdirectly\b"), "direkt"),
    (re.compile(r"\bwithin\b"), "innerhalb"),
    # verbs
    (re.compile(r"\baverages\b"), "mittelt"),
    (re.compile(r"\baverage\b"), "mitteln"),
    (re.compile(r"\bswitches\b"), "tauscht"),
    (re.compile(r"\bswitch\b"), "tauschen"),
    (re.compile(r"\bswitched\b"), "getauscht"),
    (re.compile(r"\bgives\b"), "gibt"),
    (re.compile(r"\bgive\b"), "geben"),
    (re.compile(r"\bsteals\b"), "stiehlt"),
    (re.compile(r"\bsteal\b"), "stehlen"),
    (re.compile(r"\bstolen\b"), "gestohlene"),
    (re.compile(r"\bequips\b"), "rüstet"),
    (re.compile(r"\bequip\b"), "ausrüsten"),
    (re.compile(r"\boccupied\b"), "belegt"),
    (re.compile(r"\boccupies\b"), "besetzt"),
    (re.compile(r"\boccupy\b"), "besetzen"),
    (re.compile(r"\bknocked\b"), "geschlagen"),
    (re.compile(r"\bdrop\b"), "fallen"),
    (re.compile(r"\bdropped\b"), "fallengelassen"),
    (re.compile(r"\bresists\b"), "widersteht"),
    (re.compile(r"\bresist\b"), "widerstehen"),
    (re.compile(r"\bmissed\b"), "verfehlt"),
    (re.compile(r"\bmiss\b"), "verfehlen"),
    (re.compile(r"\boriginate\b"), "stammt"),
    (re.compile(r"\baccept\b"), "akzeptieren"),
    (re.compile(r"\bpossessed\b"), "besessen"),
    (re.compile(r"\bpossess\b"), "besitzen"),
    (re.compile(r"\brelocated\b"), "versetzt"),
    (re.compile(r"\brelocate\b"), "versetzen"),
    (re.compile(r"\bdestroyed\b"), "zerstört"),
    (re.compile(r"\bdestroy\b"), "zerstören"),
    (re.compile(r"\bclears\b"), "entfernt"),
    (re.compile(r"\bclear\b"), "entfernen"),
    (re.compile(r"\bcleared\b"), "entfernt"),
    (re.compile(r"\bmatches\b"), "entspricht"),
    (re.compile(r"\bmatch\b"), "entsprechen"),
    (re.compile(r"\bchanges\b"), "ändert"),
    (re.compile(r"\bchange\b"), "ändern"),
    (re.compile(r"\bassociated\b"), "zugehörige"),
    # NOTE: \bgaining\b and \bafflicted\b moved to END of CLAUSES
    (re.compile(r"\bafflict\b"), "zufügen"),
    (re.compile(r"\brespective\b"), "jeweilige"),
    (re.compile(r"\brespectively\b"), "jeweils"),
    (re.compile(r"\btemporary\b"), "temporäre"),
    (re.compile(r"\busually\b"), "normalerweise"),
    (re.compile(r"\balready\b"), "bereits"),
    (re.compile(r"\bwish\b"), "wollen"),
    (re.compile(r"\bwishes\b"), "will"),
    (re.compile(r"\bsurrounding\b"), "umgebende"),
    (re.compile(r"\bcoloring\b"), "Färbung"),
    (re.compile(r"\bReach\b"), "Reichweite"),
    (re.compile(r"\breach\b"), "Reichweite"),
    (re.compile(r"\bstep\b"), "Stufe"),
    (re.compile(r"\bsteps\b"), "Stufen"),
    (re.compile(r"\bstats\b"), "Statuswerte"),
    (re.compile(r"\bstat\b"), "Statuswert"),
    (re.compile(r"\bChart\b"), "Tabelle"),
    (re.compile(r"\bchart\b"), "Tabelle"),
    (re.compile(r"\bslots\b"), "Slots"),
    (re.compile(r"\bslot\b"), "Slot"),
    (re.compile(r"\bitself\b"), "sich"),
    (re.compile(r"\bcontrol\b"), "Kontrolle"),
    (re.compile(r"\btaken\b"), "durchgeführt"),
    (re.compile(r"\btake\b"), "durchführen"),
    (re.compile(r"\bcondition\b"), "Zustand"),
    (re.compile(r"\bfoes\b"), "Feinde"),
    (re.compile(r"\bfoe\b"), "Feind"),
    (re.compile(r"\bHidden\b"), "Verborgen"),
    (re.compile(r"\bhidden\b"), "verborgen"),
    (re.compile(r"\bTrap\b"), "Falle"),
    (re.compile(r"\btrap\b"), "Falle"),
    (re.compile(r"\bOrbit\b"), "Umlaufbahn"),
    (re.compile(r"\borbit\b"), "Umlaufbahn"),
    (re.compile(r"\bGrab\b"), "Griff"),
    (re.compile(r"\bgrab\b"), "Griff"),
    # multi-word phrases
    (re.compile(r"While afflicted with"), "Während betroffen von"),
    (re.compile(r"fall below"), "unter fallen"),
    (re.compile(r"knocked down"), "niedergeschlagen"),
    (re.compile(r"in control of"), "in Kontrolle über"),
    (re.compile(r"as per the Use Action"), "wie bei der Nutzen-Aktion"),
    (re.compile(r"within Reach"), "innerhalb Reichweite"),
    (re.compile(r"open slot"), "freier Slot"),
    (re.compile(r"does not have"), "hat keine"),
    (re.compile(r"does not"), "tut nicht"),

    # --- remaining words batch 2 ---
    (re.compile(r"\bchanged\b"), "geändert"),
    (re.compile(r"\bchange\b"), "ändern"),
    (re.compile(r"\bdecreases\b"), "sinkt"),
    (re.compile(r"\bdecrease\b"), "sinken"),
    (re.compile(r"\bincreased\b"), "erhöht"),
    (re.compile(r"\bincreases\b"), "steigt"),
    (re.compile(r"\bincrease\b"), "steigen"),
    (re.compile(r"\bvice versa\b"), "umgekehrt"),
    (re.compile(r"\bdiffers\b"), "unterscheidet sich"),
    (re.compile(r"\bdiffer\b"), "unterscheiden sich"),
    (re.compile(r"\bbased\b"), "basierend"),
    (re.compile(r"\bhighest\b"), "höchste"),
    (re.compile(r"\blowest\b"), "niedrigste"),
    (re.compile(r"\binclude\b"), "enthalten"),
    (re.compile(r"\braising\b"), "erhöht"),
    (re.compile(r"\braising\b"), "erhöht"),
    (re.compile(r"\bresolving\b"), "Auflösung"),
    (re.compile(r"\bresolve\b"), "auflösen"),
    (re.compile(r"\bignoring\b"), "ignoriert"),
    (re.compile(r"\bignore\b"), "ignorieren"),
    (re.compile(r"\brestrictions\b"), "Einschränkungen"),
    (re.compile(r"\brestriction\b"), "Einschränkung"),
    (re.compile(r"\bpenalties\b"), "Strafen"),
    (re.compile(r"\bpenalty\b"), "Strafe"),
    (re.compile(r"\bimmediately\b"), "sofort"),
    (re.compile(r"\breturned\b"), "zurückgekehrt"),
    (re.compile(r"\breturn\b"), "zurückkehren"),
    (re.compile(r"\bWeather\b"), "Wetter"),
    (re.compile(r"\bweather\b"), "Wetter"),
    (re.compile(r"\bSnowy\b"), "Schnee"),
    (re.compile(r"\bSnow\b"), "Schnee"),
    (re.compile(r"\bRainy\b"), "Regen"),
    (re.compile(r"\bSunny\b"), "Sonne"),
    (re.compile(r"\bClear\b"), "Klar"),
    (re.compile(r"\bRange\b"), "Reichweite"),
    (re.compile(r"\brange\b"), "Reichweite"),
    (re.compile(r"\bTypes\b"), "Typen"),
    (re.compile(r"\btypes\b"), "Typen"),
    (re.compile(r"\bcurrently\b"), "aktuell"),
    (re.compile(r"\bformed\b"), "gebildet"),
    (re.compile(r"\bform\b"), "bilden"),
    (re.compile(r"\bjoins\b"), "tritt bei"),
    (re.compile(r"\bjoin\b"), "beitreten"),
    (re.compile(r"\bcontributing\b"), "beitragend"),
    (re.compile(r"\bcontribute\b"), "beitragen"),
    (re.compile(r"\bupon\b"), "bei"),
    (re.compile(r"\bUpon\b"), "Bei"),
    (re.compile(r"\bdown\b"), "hinunter"),
    (re.compile(r"\baway\b"), "weg"),
    (re.compile(r"\bArea of Effect\b"), "Effektbereich"),
    (re.compile(r"\bArea von Effect\b"), "Effektbereich"),
    (re.compile(r"\barea\b"), "Bereich"),
    (re.compile(r"\bowned\b"), "im Besitz"),
    (re.compile(r"\bsize\b"), "Größe"),
    (re.compile(r"\bSize\b"), "Größe"),
    (re.compile(r"\bWC\b"), "WK"),
    (re.compile(r"\bside\b"), "Seite"),
    (re.compile(r"\bsides\b"), "Seiten"),
    (re.compile(r"\bauto-succeeds\b"), "erfolgreich automatisch"),
    (re.compile(r"\bauto\b"), "automatisch"),
    (re.compile(r"\bcopies\b"), "kopiert"),
    (re.compile(r"\bcopy\b"), "kopieren"),
    (re.compile(r"\bFling\b"), "Wurf"),
    (re.compile(r"\bfling\b"), "werfen"),
    (re.compile(r"\badditional\b"), "zusätzliche"),
    (re.compile(r"\bdepending\b"), "abhängig"),
    (re.compile(r"\bdepend\b"), "abhängen"),
    (re.compile(r"\baccess\b"), "Zugriff"),
    (re.compile(r"\bnon-Dragon\b"), "Nicht-Drache"),
    (re.compile(r"\bTera\b"), "Tera"),
    (re.compile(r"\bTerastallized\b"), "terastallisiert"),
    (re.compile(r"\bSalted\b"), "Versalzen"),
    (re.compile(r"\bSalt\b"), "Salz"),
    (re.compile(r"\bDelayed\b"), "Verzögert"),
    (re.compile(r"\bdelayed\b"), "verzögert"),

    # --- remaining words batch 3 ---
    (re.compile(r"\bconsecutive\b"), "aufeinanderfolgende"),
    (re.compile(r"\btime\b"), "Mal"),
    (re.compile(r"\bfirst\b"), "erste"),
    (re.compile(r"\bmaximum\b"), "maximale"),
    (re.compile(r"\bprogress\b"), "Fortschritt"),
    (re.compile(r"\btracked\b"), "verfolgt"),
    (re.compile(r"\btrack\b"), "verfolgen"),
    (re.compile(r"\bClock\b"), "Uhr"),
    (re.compile(r"\bclock\b"), "Uhr"),
    (re.compile(r"\bresets\b"), "setzt zurück"),
    (re.compile(r"\breset\b"), "zurücksetzen"),
    (re.compile(r"\bnamed\b"), "benannt"),
    (re.compile(r"\bmisses\b"), "verfehlt"),
    (re.compile(r"\bmiss\b"), "verfehlen"),
    (re.compile(r"\bdoes not use\b"), "nicht nutzt"),
    (re.compile(r"\binstead\b"), "stattdessen"),
    (re.compile(r"\bGloomy\b"), "Trübe"),
    (re.compile(r"\bDusty\b"), "Staubig"),
    (re.compile(r"\bpresent\b"), "vorhanden"),
    (re.compile(r"\bValid\b"), "Gültige"),
    (re.compile(r"\bMissile\b"), "Rakete"),
    (re.compile(r"\btrait\b"), "Merkmal"),
    (re.compile(r"\bTrait\b"), "Merkmal"),
    (re.compile(r"\bwithout\b"), "ohne"),
    (re.compile(r"\bCategory\b"), "Kategorie"),
    (re.compile(r"\bSet-Up\b"), "Vorbereitung"),
    (re.compile(r"\bSet Up\b"), "Vorbereitung"),
    (re.compile(r"\bAction\b"), "Aktion"),
    (re.compile(r"\bAction's\b"), "Aktion"),
    (re.compile(r"\bPower\b"), "Stärke"),
    (re.compile(r"\bprogress\b"), "Fortschritt"),

    # --- remaining words batch 4 ---
    (re.compile(r"\bsuffers\b"), "leidet"),
    (re.compile(r"\bsuffer\b"), "leiden"),
    (re.compile(r"\bdoubled\b"), "verdoppelt"),
    (re.compile(r"\bdouble\b"), "verdoppeln"),
    (re.compile(r"\bAccuracy\b"), "Genauigkeit"),
    (re.compile(r"\baccuracy\b"), "Genauigkeit"),
    (re.compile(r"\bManeuver\b"), "Manöver"),
    (re.compile(r"\bmaneuver\b"), "Manöver"),
    (re.compile(r"\bTaxing\b"), "Anstrengende"),
    (re.compile(r"\bSurvival\b"), "Überlebens"),
    (re.compile(r"\bSimple Action\b"), "Einfache Aktion"),
    (re.compile(r"\bsimple Action\b"), "Einfache Aktion"),
    (re.compile(r"\bauto-succeeds\b"), "erfolgreich automatisch"),

    # --- capitalized sentence-start function words ---
    (re.compile(r"if there is"), "falls es"),
    (re.compile(r"there is"), "es gibt"),
    (re.compile(r"\bthere\b"), "dort"),
    (re.compile(r"\bIf\b"), "Falls"),
    (re.compile(r"\bAll\b"), "Alle"),
    (re.compile(r"\bWhen\b"), "Wenn"),
    (re.compile(r"\bAfter\b"), "Nachdem"),
    (re.compile(r"\bOn\b"), "Bei"),
    (re.compile(r"\bFor\b"), "Für"),
    (re.compile(r"\bEach\b"), "Jede"),
    (re.compile(r"\bEvery\b"), "Jede"),
    (re.compile(r"\bPick\b"), "Wähle"),
    (re.compile(r"\bSelect\b"), "Wähle"),
    (re.compile(r"\bRoll\b"), "Wirf"),

    # --- common lowercase words still missing ---
    (re.compile(r"\bon\b"), "auf"),
    (re.compile(r"\bhits\b"), "trifft"),
    (re.compile(r"\bhit\b"), "trifft"),
    (re.compile(r"\battack\b"), "Attacke"),
    (re.compile(r"\bway\b"), "Weise"),
    (re.compile(r"\bholds\b"), "hält"),
    (re.compile(r"\bup to\b"), "bis zu"),
    (re.compile(r"\bup\b"), "bis"),
    (re.compile(r"\bat least\b"), "mindestens"),
    (re.compile(r"\bat\b"), "bei"),
    (re.compile(r"\bwhere\b"), "wobei"),
    (re.compile(r"\btimes\b"), "mal"),
    (re.compile(r"\bactive\b"), "aktive"),
    (re.compile(r"\bone\b"), "eine"),
    (re.compile(r"\bpossessing\b"), "besitzt"),
    (re.compile(r"\brolls\b"), "würfelt"),
    (re.compile(r"\broll\b"), "würfeln"),
    (re.compile(r"\bMoves\b"), "bewegt sich"),
    (re.compile(r"\bMovement Score\b"), "Bewegungswert"),
    (re.compile(r"\bMovement Type\b"), "Bewegungstyp"),
    (re.compile(r"\bMovement\b"), "Bewegungs"),
    (re.compile(r"\bScores\b"), "Werte"),
    (re.compile(r"\bScore\b"), "Wert"),
    (re.compile(r"\bType\b"), "Typ"),
    (re.compile(r"\btype\b"), "Typ"),
    (re.compile(r"\bTyping\b"), "Typisierung"),
    (re.compile(r"\btyping\b"), "Typisierung"),
    (re.compile(r"\bdeclares\b"), "ruft aus"),
    (re.compile(r"\bdeclare\b"), "ausrufen"),
    (re.compile(r"\bDeclaration\b"), "Ausrufung"),
    (re.compile(r"\bdeclaration\b"), "Ausrufung"),
    (re.compile(r"\bResolution\b"), "Auflösung"),
    (re.compile(r"\bresolution\b"), "Auflösung"),
    (re.compile(r"\bpossesses\b"), "besitzt"),
    (re.compile(r"\bpossess\b"), "besitzen"),
    (re.compile(r"\bSnow\b"), "Schnee"),
    (re.compile(r"\bRain\b"), "Regen"),
    (re.compile(r"\bSun\b"), "Sonne"),
    (re.compile(r"\bHail\b"), "Hagel"),
    (re.compile(r"\bSandstorm\b"), "Sandsturm"),
    (re.compile(r"\bbecome\b"), "werden"),
    (re.compile(r"\bbecomes\b"), "wird"),
    (re.compile(r"\bselected\b"), "bestimmt"),
    (re.compile(r"\bselect\b"), "wähle"),
    (re.compile(r"\bclose\b"), "nahe"),
    (re.compile(r"\bas per\b"), "wie bei"),
    (re.compile(r"\bas pro\b"), "wie bei"),
    (re.compile(r"\bas\b"), "wie"),
    (re.compile(r"\btargeted\b"), "anvisiert"),
    (re.compile(r"\bremoved\b"), "entfernt"),
    (re.compile(r"\bremove\b"), "entfernen"),
    (re.compile(r"\bcorresponds\b"), "entspricht"),
    (re.compile(r"\bcorrespond\b"), "entsprechen"),
    (re.compile(r"\bDifficult\b"), "Schwierige"),
    (re.compile(r"\brelated\b"), "bezogene"),
    (re.compile(r"\bLift\b"), "Heben"),
    (re.compile(r"\bHandiwork\b"), "Handwerks"),
    (re.compile(r"\bErfolg\b"), "Erfolg"),
    (re.compile(r"\bsuccess\b"), "Erfolg"),
    (re.compile(r"\bSuccess\b"), "Erfolg"),
    (re.compile(r"\bCreature\b"), "Kreatur"),
    (re.compile(r"\bThick\b"), "Dichte"),
    (re.compile(r"\bSharp\b"), "Scharfe"),
    (re.compile(r"\bBecome\b"), "Werden"),
    (re.compile(r"\bItems\b"), "Items"),

    # --- chance-of-gaining / chance-of-being (very common) ---
    # "the target has a N% chance of gaining E" -> "hat das Ziel eine N%-Chance, E zu erhalten"
    # NOTE: the N% placeholder already contains the % sign, so we write
    # "-Chance" (not "%-Chance") in the replacement.
    (re.compile(rf"the target has a ({P}) chance of gaining ({P})\."),
     r"hat das Ziel eine \1-Chance, \2 zu erhalten."),
    (re.compile(rf"all valid targets have a ({P}) chance of gaining ({P})\."),
     r"haben alle gültigen Ziele eine \1-Chance, \2 zu erhalten."),
    (re.compile(rf"the target has a ({P}) chance of being ({P})\."),
     r"hat das Ziel eine \1-Chance, von \2 betroffen zu sein."),
    (re.compile(rf"all valid targets have a ({P}) chance of being ({P})\."),
     r"haben alle gültigen Ziele eine \1-Chance, von \2 betroffen zu sein."),
    (re.compile(rf"the user has a ({P}) chance of gaining ({P})\."),
     r"hat der Anwender eine \1-Chance, \2 zu erhalten."),
    # two enrichers with separate chances: "chance of gaining E and a P% chance of gaining E"
    (re.compile(rf"all valid targets have a ({P}) chance of gaining ({P}) and a ({P}) chance of gaining ({P})\."),
     r"haben alle gültigen Ziele eine \1-Chance, \2 zu erhalten, und eine \3-Chance, \4 zu erhalten."),
    (re.compile(rf"the target has a ({P}) chance of gaining ({P}) and a ({P}) chance of gaining ({P})\."),
     r"hat das Ziel eine \1-Chance, \2 zu erhalten, und eine \3-Chance, \4 zu erhalten."),
    (re.compile(rf"the target has a ({P}) chance of gaining ({P}), and a ({P}) chance of being ({P})\."),
     r"hat das Ziel eine \1-Chance, \2 zu erhalten, und eine \3-Chance, von \4 betroffen zu sein."),
    (re.compile(rf"has a ({P}) chance of gaining ({P}) and ({P})\."),
     r"hat eine \1-Chance, \2 und \3 zu erhalten."),
    (re.compile(rf"has a ({P}) chance of gaining ({P})\."),
     r"hat eine \1-Chance, \2 zu erhalten."),
    (re.compile(rf"has a ({P}) chance of being ({P})\."),
     r"hat eine \1-Chance, von \2 betroffen zu sein."),
    # --- chance of losing/gaining stat stages (NOT enrichers) ---
    # Full "has a (P) chance of losing -N STAT Stages for N Activations"
    #   -> "hat eine N%-Chance, -N STAT-Stufen für N Aktivierungen zu verlieren"
    (re.compile(rf"has a ({P}) chance of losing -({P}) ([A-Z][A-Z, ]+?(?: and [A-Z]+)?) Stages? for ({P}) Activations"),
     r"hat eine \1-Chance, -\2 \3-Stufen für \4 Aktivierungen zu verlieren"),
    (re.compile(rf"has a ({P}) chance of losing -({P}) ([A-Z]+) Stages? for ({P}) Activations"),
     r"hat eine \1-Chance, -\2 \3-Stufen für \4 Aktivierungen zu verlieren"),
    (re.compile(rf"has a ({P}) chance of gaining \+({P}) ([A-Z][A-Z, ]+?(?: and [A-Z]+)?) Stages? for ({P}) Activations"),
     r"hat eine \1-Chance, +\2 \3-Stufen für \4 Aktivierungen zu erhalten"),
    (re.compile(rf"has a ({P}) chance of gaining \+({P}) ([A-Z]+) Stages? for ({P}) Activations"),
     r"hat eine \1-Chance, +\2 \3-Stufen für \4 Aktivierungen zu erhalten"),
    # "have a" (plural) variants for "all valid targets have a P% chance of..."
    (re.compile(rf"have a ({P}) chance of losing -({P}) ([A-Z][A-Z, ]+?(?: and [A-Z]+)?) Stages? for ({P}) Activations"),
     r"haben eine \1-Chance, -\2 \3-Stufen für \4 Aktivierungen zu verlieren"),
    (re.compile(rf"have a ({P}) chance of losing -({P}) ([A-Z]+) Stages? for ({P}) Activations"),
     r"haben eine \1-Chance, -\2 \3-Stufen für \4 Aktivierungen zu verlieren"),
    (re.compile(rf"have a ({P}) chance of gaining \+({P}) ([A-Z][A-Z, ]+?(?: and [A-Z]+)?) Stages? for ({P}) Activations"),
     r"haben eine \1-Chance, +\2 \3-Stufen für \4 Aktivierungen zu erhalten"),
    (re.compile(rf"have a ({P}) chance of gaining \+({P}) ([A-Z]+) Stages? for ({P}) Activations"),
     r"haben eine \1-Chance, +\2 \3-Stufen für \4 Aktivierungen zu erhalten"),
    # without "Stage" word: "has/have a P% chance of losing -1 ATK and SPD for N Activations"
    (re.compile(rf"has a ({P}) chance of losing -({P}) ([A-Z]+(?: and [A-Z]+)?) for ({P}) Activations"),
     r"hat eine \1-Chance, -\2 \3 für \4 Aktivierungen zu verlieren"),
    (re.compile(rf"has a ({P}) chance of gaining \+({P}) ([A-Z]+(?: and [A-Z]+)?) for ({P}) Activations"),
     r"hat eine \1-Chance, +\2 \3 für \4 Aktivierungen zu erhalten"),
    (re.compile(rf"have a ({P}) chance of losing -({P}) ([A-Z]+(?: and [A-Z]+)?) for ({P}) Activations"),
     r"haben eine \1-Chance, -\2 \3 für \4 Aktivierungen zu verlieren"),
    (re.compile(rf"have a ({P}) chance of gaining \+({P}) ([A-Z]+(?: and [A-Z]+)?) for ({P}) Activations"),
     r"haben eine \1-Chance, +\2 \3 für \4 Aktivierungen zu erhalten"),
    # chance fallbacks (must be AFTER all specific chance patterns)
    (re.compile(rf"has a ({P}) chance of"), r"hat eine \1-Chance,"),
    (re.compile(rf"have a ({P}) chance of"), r"haben eine \1-Chance,"),

    # --- gains / loses (simple) ---
    (re.compile(r"the target gains"), "das Ziel erhält"),
    (re.compile(r"the target gain"), "das Ziel erhält"),
    (re.compile(r"the user gains"), "der Anwender erhält"),
    (re.compile(r"the user gain"), "der Anwender erhält"),
    (re.compile(r"all valid targets gain"), "alle gültigen Ziele erhalten"),
    (re.compile(r"the user gains"), "der Anwender erhält"),
    (re.compile(r"the target loses"), "das Ziel verliert"),
    (re.compile(r"all valid targets lose"), "alle gültigen Ziele verlieren"),
    (re.compile(r"the user loses"), "der Anwender verliert"),
    (re.compile(r"the target becomes"), "das Ziel wird"),
    (re.compile(r"all valid targets become"), "alle gültigen Ziele werden"),
    (re.compile(r"the target is"), "das Ziel ist"),
    (re.compile(r"all valid targets are"), "alle gültigen Ziele sind"),
    # standalone verbs (after subject has been translated)
    (re.compile(r"\bgains\b"), "erhält"),
    (re.compile(r"\bgain\b"), "erhalten"),
    (re.compile(r"\bloses\b"), "verliert"),
    (re.compile(r"\blose\b"), "verlieren"),
    (re.compile(r"\braises the\b"), "erhöht die"),
    (re.compile(r"\braise the\b"), "erhöhen die"),
    (re.compile(r"\braise their\b"), "erhöhen ihre"),
    (re.compile(r"\braises\b"), "erhöht"),
    (re.compile(r"\braise\b"), "erhöhen"),
    (re.compile(r"\braised\b"), "erhöht"),
    (re.compile(r"\bincreases by\b"), "steigt um"),
    (re.compile(r"\bincreased\b"), "erhöht"),
    (re.compile(r"\bincreases\b"), "steigt"),
    (re.compile(r"\breduced by\b"), "reduziert um"),
    (re.compile(r"\breduced\b"), "reduziert"),
    (re.compile(r"\bare removed\b"), "werden entfernt"),
    (re.compile(r"\bis removed\b"), "wird entfernt"),
    (re.compile(r"\bbecomes\b"), "wird"),

    # --- stage changes: "loses -N STAT Stage(s) for N Activations" ---
    # Capture the numbers explicitly (P alone is not a group).
    (re.compile(rf"loses -({P}) (\w+) Stages? for ({P}) Activations\."),
     r"verliert -\1 \2-Stufen für \3 Aktivierungen."),
    (re.compile(rf"gains \+({P}) (\w+) Stages? for ({P}) Activations\."),
     r"erhält +\1 \2-Stufen für \3 Aktivierungen."),
    (re.compile(rf"lose -({P}) (\w+) Stages? for ({P}) Activations\."),
     r"verlieren -\1 \2-Stufen für \3 Aktivierungen."),
    (re.compile(rf"gain \+({P}) (\w+) Stages? for ({P}) Activations\."),
     r"erhalten +\1 \2-Stufen für \3 Aktivierungen."),
    (re.compile(rf"for ({P}) Activations"), r"für \1 Aktivierungen"),
    (re.compile(rf"for ({P}) Activation"), r"für \1 Aktivierung"),
    (re.compile(rf"for ({P}) Rounds?"), r"für \1 Runden"),

    # --- stat abbreviations: keep PTR2e's English stat codes (ATK, DEF,
    # --- SPATK, SPDEF, SPD, ACC, EVA, CRIT) since they appear throughout
    # --- the system UI; only translate "Stage(s)" -> "Stufe(n)".
    (re.compile(r"\bDEF Stages\b"), "DEF-Stufen"),
    (re.compile(r"\bDEF Stage\b"), "DEF-Stufe"),
    (re.compile(r"\bATK Stages\b"), "ATK-Stufen"),
    (re.compile(r"\bATK Stage\b"), "ATK-Stufe"),
    (re.compile(r"\bSPATK Stages\b"), "SPATK-Stufen"),
    (re.compile(r"\bSPATK Stage\b"), "SPATK-Stufe"),
    (re.compile(r"\bSPDEF Stages\b"), "SPDEF-Stufen"),
    (re.compile(r"\bSPDEF Stage\b"), "SPDEF-Stufe"),
    (re.compile(r"\bSPD Stages\b"), "SPD-Stufen"),
    (re.compile(r"\bSPD Stage\b"), "SPD-Stufe"),
    (re.compile(r"\bEVA Stages\b"), "EVA-Stufen"),
    (re.compile(r"\bEVA Stage\b"), "EVA-Stufe"),
    (re.compile(r"\bACC Stages\b"), "ACC-Stufen"),
    (re.compile(r"\bACC Stage\b"), "ACC-Stufe"),
    (re.compile(r"\bCRIT Stages\b"), "CRIT-Stufen"),
    (re.compile(r"\bCRIT Stage\b"), "CRIT-Stufe"),

    # --- the user / the target (remaining) ---
    # Possessive FIRST (before non-possessive subject replacement),
    # using \S+ so hyphenated stat tokens are captured whole.
    (re.compile(r"The user's (\S+)"), r"Die \1 des Anwenders"),
    (re.compile(r"the user's (\S+)"), r"die \1 des Anwenders"),
    # "this attack's X" / "this Attack's X" -> "die X dieser Attacke"
    (re.compile(r"[Tt]his [Aa]ttacke?['']s (\w+)"), r"die \1 dieser Attacke"),
    (re.compile(r"[Tt]his [Aa]ttacke?['']s"), r"der Attacke"),
    # "the target's X" -> "die X des Ziels"
    (re.compile(r"The target's (\S+)"), r"Die \1 des Ziels"),
    (re.compile(r"the target's (\S+)"), r"die \1 des Ziels"),
    (re.compile(r"the user"), "der Anwender"),
    (re.compile(r"The user"), "Der Anwender"),
    (re.compile(r"the target", re.IGNORECASE), "das Ziel"),
    (re.compile(r"all valid targets"), "alle gültigen Ziele"),
    # standalone (after "the X" patterns so they don't break them)
    (re.compile(r"\btarget\b"), "Ziel"),
    (re.compile(r"\bTarget\b"), "Ziel"),
    (re.compile(r"\bcombat\b"), "Kampf"),
    (re.compile(r"\buser\b"), "Anwender"),
    (re.compile(r"\bAnwender [Cc]hoice\b"), "Anwenderwahl"),
    (re.compile(r"allied creatures"), "verbündete Kreaturen"),
    (re.compile(r"all allied"), "alle verbündeten"),
    (re.compile(r"allied"), "verbündet"),

    # --- common terms ---
    (re.compile(r"\bActivations\b"), "Aktivierungen"),
    (re.compile(r"\bActivation\b"), "Aktivierung"),
    (re.compile(r"\bActive List\b"), "Aktiv-Liste"),
    (re.compile(r"\bAccessory Item\b"), "Accessoire"),
    (re.compile(r"\bMovement Score\b"), "Bewegungswert"),
    (re.compile(r"\bMovement Scores\b"), "Bewegungswerte"),
    (re.compile(r"\bMax HP\b"), "Max. KP"),
    (re.compile(r"\bHP\b"), "KP"),
    (re.compile(r"\bsuper effective\b"), "sehr effektiv"),
    (re.compile(r"\bnot very effective\b"), "wenig effektiv"),
    (re.compile(r"\bimmune\b"), "immun"),
    (re.compile(r"\bSimple Action\b"), "Einfache Aktion"),
    (re.compile(r"\bStacks\b"), "Stapel"),
    (re.compile(r"\bStages\b"), "Stufen"),
    (re.compile(r"\bStage\b"), "Stufe"),
    (re.compile(r"\bTicks\b"), "Ticks"),
    (re.compile(r"\bTick\b"), "Tick"),
    (re.compile(r"\bPower\b"), "Stärke"),
    (re.compile(r"\bRounds\b"), "Runden"),
    (re.compile(r"\bHazards\b"), "Gefahrenzonen"),
    (re.compile(r"\bHazard\b"), "Gefahrenzone"),
    (re.compile(r"\bhazards\b"), "Gefahrenzonen"),
    (re.compile(r"\bhazard\b"), "Gefahrenzone"),
    (re.compile(r"\bHeld\b"), "getragen"),
    (re.compile(r"\bheld\b"), "getragene"),
    (re.compile(r"\bAttacks\b"), "Attacken"),
    (re.compile(r"\bAttack\b"), "Attacke"),
    (re.compile(r"\bPhysical\b"), "physisch"),
    (re.compile(r"\bSpecial\b"), "spezial"),
    (re.compile(r"\bCategory\b"), "Kategorie"),
    (re.compile(r"\bPP\b"), "AP"),
    (re.compile(r"\beffects\b"), "Effekte"),
    (re.compile(r"\beffect\b"), "Effekt"),
    (re.compile(r"\bdamage\b"), "Schaden"),
    (re.compile(r"\bcreature\b"), "Kreatur"),
    (re.compile(r"\bcreatures\b"), "Kreaturen"),
    (re.compile(r"\btargets\b"), "Ziele"),
    (re.compile(r"\bUser Choice\b"), "Anwenderwahl"),
    (re.compile(r"\bChoice\b"), "Wahl"),
    (re.compile(r"\bchoice\b"), "Wahl"),

    # --- function words (word-boundary, last resort) ---
    (re.compile(r"\ball\b"), "alle"),
    (re.compile(r"\bby\b"), "um"),
    (re.compile(r"\bin the\b"), "in der"),
    (re.compile(r"\bof\b"), "von"),
    (re.compile(r"\bthis attack\b"), "diese Attacke"),
    (re.compile(r"\bthis\b"), "diese"),
    (re.compile(r"\btheir\b"), "ihre"),
    (re.compile(r"\bwhen\b"), "wenn"),
    (re.compile(r"\bwith\b"), "mit"),
    (re.compile(r"\bfrom\b"), "von"),
    (re.compile(r"\bused\b"), "genutzt"),
    (re.compile(r"\buse\b"), "nutzen"),
    (re.compile(r"\bto\b"), "zu"),
    (re.compile(r"\bfor\b"), "für"),
    (re.compile(r"\bRoll\b"), "Wirf"),
    (re.compile(r"\broll\b"), "wirf"),
    (re.compile(r"\bthe designated ally\b"), "der bestimmte Verbündete"),
    (re.compile(r"\bdesignates\b"), "bestimmt"),
    (re.compile(r"\bdesignated\b"), "bestimmt"),
    (re.compile(r"\benters Combat\b"), "tritt in den Kampf ein"),
    (re.compile(r"\bleaves Combat\b"), "verlässt den Kampf"),
    (re.compile(r"\bCombat\b"), "Kampf"),

    # --- "the + noun" patterns with correct German article gender ---
    # Multi-word phrases first (longest match wins).
    (re.compile(r"\bthe end of\b"), "das Ende von"),
    (re.compile(r"\bthe start of\b"), "den Beginn von"),
    (re.compile(r"\bthe beginning of\b"), "den Beginn von"),
    (re.compile(r"\bthe end\b"), "das Ende"),
    (re.compile(r"\bthe start\b"), "den Beginn"),
    (re.compile(r"\bthe field\b"), "das Feld"),
    (re.compile(r"\bthe ground\b"), "den Boden"),
    (re.compile(r"\bthe air\b"), "die Luft"),
    (re.compile(r"\bthe attack\b"), "die Attacke"),
    (re.compile(r"\bthe item\b"), "das Item"),
    (re.compile(r"\bthe attacker\b"), "der Angreifer"),
    (re.compile(r"\bthe amount\b"), "die Menge"),
    (re.compile(r"\bthe number\b"), "die Anzahl"),
    (re.compile(r"\bthe weather\b"), "das Wetter"),
    (re.compile(r"\bthe terrain\b"), "das Terrain"),
    (re.compile(r"\bthe ball\b"), "den Ball"),
    (re.compile(r"\bthe result\b"), "das Ergebnis"),
    (re.compile(r"\bthe declaration\b"), "die Ausrufung"),
    (re.compile(r"\bthe clock\b"), "die Uhr"),
    (re.compile(r"\bthe ghost\b"), "das Gespenst"),
    (re.compile(r"\bthe Hazard\b"), "die Gefahrenzone"),
    (re.compile(r"\bthe surface\b"), "die Oberfläche"),
    (re.compile(r"\bthe space\b"), "das Feld"),
    (re.compile(r"\bthe situation\b"), "die Situation"),
    (re.compile(r"\bthe following\b"), "die folgenden"),

    # --- common verbs (inflected forms, word-boundary) ---
    (re.compile(r"\battempts\b"), "versucht"),
    (re.compile(r"\battempt\b"), "versuchen"),
    (re.compile(r"\bmakes\b"), "führt"),
    (re.compile(r"\bmake\b"), "führen"),
    (re.compile(r"\btakes\b"), "erhält"),
    (re.compile(r"\btake\b"), "erhalten"),
    (re.compile(r"\btaken\b"), "erhalten"),
    (re.compile(r"\bspends\b"), "gibt"),
    (re.compile(r"\bspend\b"), "ausgeben"),
    (re.compile(r"\bspent\b"), "ausgegeben"),
    (re.compile(r"\buses\b"), "nutzt"),
    (re.compile(r"\bfails\b"), "scheitert"),
    (re.compile(r"\bfail\b"), "scheitern"),
    (re.compile(r"\bignores\b"), "ignoriert"),
    (re.compile(r"\bignore\b"), "ignorieren"),
    (re.compile(r"\brecovers\b"), "erholt"),
    (re.compile(r"\brecover\b"), "erholen"),
    (re.compile(r"\bselects\b"), "wählt"),
    (re.compile(r"\bselect\b"), "wählen"),
    (re.compile(r"\bspecify\b"), "festlegen"),
    (re.compile(r"\bconsume\b"), "verbrauchen"),
    (re.compile(r"\bcover\b"), "bedecken"),
    (re.compile(r"\btreat\b"), "behandeln"),
    (re.compile(r"\btravel\b"), "zurücklegen"),
    (re.compile(r"\bpossesses\b"), "besitzt"),
    (re.compile(r"\bpossess\b"), "besitzen"),
    (re.compile(r"\bdeals\b"), "fügt"),
    (re.compile(r"\bdeal\b"), "zufügen"),
    (re.compile(r"\bcauses\b"), "verursacht"),
    (re.compile(r"\bcause\b"), "verursachen"),
    (re.compile(r"\bprevents\b"), "verhindert"),
    (re.compile(r"\bprevent\b"), "verhindern"),
    (re.compile(r"\bapply\b"), "anwenden"),
    (re.compile(r"\bapplied\b"), "angewendet"),
    (re.compile(r"\bbegins\b"), "beginnt"),
    (re.compile(r"\bbegin\b"), "beginnen"),
    (re.compile(r"\bcontinue\b"), "fortsetzen"),
    (re.compile(r"\bremains\b"), "bleibt"),
    (re.compile(r"\bremain\b"), "bleiben"),
    (re.compile(r"\bchoose\b"), "wählen"),
    (re.compile(r"\bchooses\b"), "wählt"),
    (re.compile(r"\bpick\b"), "wähle"),
    (re.compile(r"\bactivate\b"), "aktivieren"),
    (re.compile(r"\bactivated\b"), "aktiviert"),
    (re.compile(r"\bdeclares\b"), "ruft aus"),
    (re.compile(r"\bdeclare\b"), "ausrufen"),
    (re.compile(r"\bdeclaring\b"), "Ausrufung"),
    (re.compile(r"\benters\b"), "betritt"),
    (re.compile(r"\benter\b"), "betreten"),
    (re.compile(r"\bleaves\b"), "verlässt"),
    (re.compile(r"\bleave\b"), "verlassen"),
    (re.compile(r"\bmoves\b"), "bewegt sich"),
    (re.compile(r"\bmove\b"), "sich bewegen"),
    (re.compile(r"\bpushed\b"), "geschoben"),
    (re.compile(r"\bpush\b"), "schieben"),
    (re.compile(r"\bscattered\b"), "verteilt"),
    (re.compile(r"\bscatter\b"), "verteilen"),
    (re.compile(r"\bspread\b"), "ausbreiten"),
    (re.compile(r"\bstarts\b"), "beginnt"),
    (re.compile(r"\bstart\b"), "beginnen"),

    # --- common nouns ---
    (re.compile(r"\bactivations\b"), "Aktivierungen"),
    (re.compile(r"\bactivation\b"), "Aktivierung"),
    (re.compile(r"\battacks\b"), "Attacken"),
    (re.compile(r"\battacker\b"), "Angreifer"),
    (re.compile(r"\ballies\b"), "Verbündete"),
    (re.compile(r"\bally\b"), "Verbündeter"),
    (re.compile(r"\bsurface\b"), "Oberfläche"),
    (re.compile(r"\bsurfaces\b"), "Oberflächen"),
    (re.compile(r"\bspace\b"), "Feld"),
    (re.compile(r"\bspaces\b"), "Felder"),
    (re.compile(r"\bskill\b"), "Fertigkeit"),
    (re.compile(r"\bcheck\b"), "Probe"),
    (re.compile(r"\baction\b"), "Aktion"),
    (re.compile(r"\brounds\b"), "Runden"),
    (re.compile(r"\bround\b"), "Runde"),
    (re.compile(r"\brange\b"), "Reichweite"),
    (re.compile(r"\bitem\b"), "Item"),
    (re.compile(r"\bitems\b"), "Items"),
    (re.compile(r"\bfield\b"), "Feld"),
    (re.compile(r"\bair\b"), "Luft"),
    (re.compile(r"\bground\b"), "Boden"),
    (re.compile(r"\bweather\b"), "Wetter"),
    (re.compile(r"\bterrain\b"), "Terrain"),
    (re.compile(r"\babilities\b"), "Fähigkeiten"),
    (re.compile(r"\bability\b"), "Fähigkeit"),
    (re.compile(r"\bscore\b"), "Wert"),
    (re.compile(r"\bscores\b"), "Werte"),
    (re.compile(r"\bnumber\b"), "Anzahl"),
    (re.compile(r"\bamount\b"), "Menge"),
    (re.compile(r"\bhalf\b"), "Hälfte"),
    (re.compile(r"\bresult\b"), "Ergebnis"),
    (re.compile(r"\bbeginning\b"), "Beginn"),
    (re.compile(r"\bend\b"), "Ende"),
    (re.compile(r"\bsuccess\b"), "Erfolg"),
    (re.compile(r"\bchoice\b"), "Wahl"),
    (re.compile(r"\bcondition\b"), "Bedingung"),
    (re.compile(r"\bedge\b"), "Kante"),
    (re.compile(r"\bedges\b"), "Kanten"),
    (re.compile(r"\bmeter\b"), "Meter"),
    (re.compile(r"\bmeters\b"), "Meter"),
    (re.compile(r"\bsquare\b"), "Feld"),
    (re.compile(r"\bsquares\b"), "Felder"),
    (re.compile(r"\bplayer\b"), "Spieler"),
    (re.compile(r"\bteam\b"), "Team"),

    # --- adjectives / adverbs ---
    (re.compile(r"\badditional\b"), "zusätzliche"),
    (re.compile(r"\bnearest\b"), "nächste"),
    (re.compile(r"\bclosest\b"), "nächste"),
    (re.compile(r"\brandom\b"), "zufällig"),
    (re.compile(r"\brandomly\b"), "zufällig"),
    (re.compile(r"\bequally\b"), "gleich"),
    (re.compile(r"\bmultiple\b"), "mehrere"),
    (re.compile(r"\bsharp\b"), "scharf"),
    (re.compile(r"\bappropriate\b"), "angemessene"),
    (re.compile(r"\bspecified\b"), "festgelegte"),
    (re.compile(r"\bspecific\b"), "spezifisch"),
    (re.compile(r"\bgeneral\b"), "allgemein"),
    (re.compile(r"\bartificial\b"), "künstliche"),
    (re.compile(r"\belectric\b"), "Elektro"),
    (re.compile(r"\bgrass\b"), "Pflanze"),
    (re.compile(r"\bice\b"), "Eis"),
    (re.compile(r"\bfire\b"), "Feuer"),
    (re.compile(r"\bwater\b"), "Wasser"),
    (re.compile(r"\bfreely\b"), "frei"),
    (re.compile(r"\bfreezing\b"), "eiskalt"),
    (re.compile(r"\bwickedly\b"), "böse"),
    (re.compile(r"\bcold\b"), "kalt"),
    (re.compile(r"\bthorny\b"), "dornig"),
    (re.compile(r"\bthick\b"), "dicht"),
    (re.compile(r"\bstanding\b"), "stehende"),
    (re.compile(r"\baffecting\b"), "betroffene"),
    (re.compile(r"\baffected\b"), "betroffen"),
    (re.compile(r"\bcrackling\b"), "knisternd"),
    (re.compile(r"\bcomplex\b"), "komplex"),
    (re.compile(r"\bsecondary\b"), "sekundäre"),
    (re.compile(r"\bcurrent\b"), "aktuell"),
    (re.compile(r"\bfaster\b"), "schnellere"),
    (re.compile(r"\bhigher\b"), "höhere"),
    (re.compile(r"\bnext\b"), "nächste"),
    (re.compile(r"\blast\b"), "letzte"),
    (re.compile(r"\bother\b"), "andere"),
    (re.compile(r"\bany\b"), "beliebige"),
    (re.compile(r"\ball\b"), "alle"),

    # --- remaining function words ---
    (re.compile(r"\bthey\b"), "sie"),
    (re.compile(r"\btheir\b"), "ihre"),
    (re.compile(r"\bits\b"), "ihre"),
    (re.compile(r"\bit\b"), "es"),
    (re.compile(r"\bthat\b"), "die"),
    (re.compile(r"\bwhich\b"), "die"),
    (re.compile(r"\bwho\b"), "die"),
    (re.compile(r"\bthen\b"), "dann"),
    (re.compile(r"\balso\b"), "auch"),
    (re.compile(r"\buntil\b"), "bis"),
    (re.compile(r"\bagainst\b"), "gegen"),
    (re.compile(r"\bwithin\b"), "innerhalb"),
    (re.compile(r"\bwithout\b"), "ohne"),
    (re.compile(r"\bthrough\b"), "durch"),
    (re.compile(r"\binto\b"), "in"),
    (re.compile(r"\bonto\b"), "auf"),
    (re.compile(r"\bupon\b"), "bei"),
    (re.compile(r"\bper\b"), "pro"),
    (re.compile(r"\beach\b"), "jede"),
    (re.compile(r"\bevery\b"), "jede"),
    (re.compile(r"\bany\b"), "beliebige"),
    (re.compile(r"\bsome\b"), "einige"),
    (re.compile(r"\bsuch\b"), "solche"),
    (re.compile(r"\bboth\b"), "beide"),
    (re.compile(r"\bwhile\b"), "während"),
    (re.compile(r"\bduring\b"), "während"),
    (re.compile(r"\bafter\b"), "nach"),
    (re.compile(r"\bbefore\b"), "vor"),
    (re.compile(r"\bif\b"), "falls"),
    (re.compile(r"\bwhether\b"), "ob"),
    (re.compile(r"\bhas\b"), "hat"),
    (re.compile(r"\bhave\b"), "haben"),
    (re.compile(r"\bhaving\b"), "mit"),
    (re.compile(r"\bare\b"), "sind"),
    (re.compile(r"\bis\b"), "ist"),
    (re.compile(r"\bwas\b"), "war"),
    (re.compile(r"\bwere\b"), "waren"),
    (re.compile(r"\bbe\b"), "sein"),
    (re.compile(r"\bbeen\b"), "gewesen"),
    (re.compile(r"\bbeing\b"), "wird"),
    (re.compile(r"\bcan\b"), "kann"),
    (re.compile(r"\bcould\b"), "könnte"),
    (re.compile(r"\bmay\b"), "darf"),
    (re.compile(r"\bmight\b"), "könnte"),
    (re.compile(r"\bmust\b"), "muss"),
    (re.compile(r"\bshould\b"), "sollte"),
    (re.compile(r"\bwould\b"), "würde"),
    (re.compile(r"\bwill\b"), "wird"),
    (re.compile(r"\bshall\b"), "soll"),
    (re.compile(r"\bnot\b"), "nicht"),
    (re.compile(r"\bno\b"), "keine"),
    (re.compile(r"\bdo\b"), ""),
    (re.compile(r"\bdoes\b"), ""),
    (re.compile(r"\bdid\b"), ""),
    (re.compile(r"\bonly\b"), "nur"),
    (re.compile(r"\beven\b"), "sogar"),
    (re.compile(r"\bjust\b"), "nur"),
    (re.compile(r"\bstill\b"), "noch"),
    (re.compile(r"\bhowever\b"), "jedoch"),
    (re.compile(r"\bthough\b"), "jedoch"),
    (re.compile(r"\bbut\b"), "aber"),
    (re.compile(r"\bthough\b"), "jedoch"),
    (re.compile(r"\binstead\b"), "stattdessen"),
    (re.compile(r"\brather\b"), "eher"),

    # --- single-word verb/noun patterns that must run AFTER multi-word patterns ---
    (re.compile(r"\bgaining\b"), "erhält"),
    (re.compile(r"\bafflicted\b"), "betroffen"),
    (re.compile(r"\blosing\b"), "verliert"),

    # --- The/A/An as LAST RESORT (after all specific "the X" patterns) ---
    (re.compile(r"\bThe\b"), "Der"),
    (re.compile(r"\bA\b"), "Eine"),
    (re.compile(r"\bAn\b"), "Eine"),
    (re.compile(r"\bThis\b"), "Diese"),
]

# terms to apply as plain replace after regex clauses (lowercase leftovers).
# IMPORTANT: use word-boundary regex to avoid replacing substrings inside
# German words (e.g. "or" inside "Voraussetzung" -> "Voderaussetzung").
LEFTOVER = [
    (r"\bcannot\b", "kann nicht"), (r"\bcan not\b", "kann nicht"),
    (r"\bmay not\b", "darf nicht"), (r"\bmay freely\b", "darf frei"),
    (r"\band\b", "und"), (r"\bor\b", "oder"),
    (r"\bcorresponding table\b", "entsprechenden Tabelle"),
    (r"\bthe stat\b", "den Statuswert"), (r"\bof the stat\b", "des Statuswerts"),
    (r"\beffects\b", "Effekte"), (r"\beffect\b", "Effekt"),
    (r"\bdamage\b", "Schaden"), (r"\bcreature\b", "Kreatur"), (r"\bcreatures\b", "Kreaturen"),
    (r"\btargets\b", "Ziele"), (r"\bvalid\b", "gültige"),
    # indefinite articles
    (r"\ban\b", "eine"), (r"\ba\b", "eine"),
    # last resort: translate remaining "the" -> "der" (default masculine,
    # not always gender-correct but better than leaving English "the")
    (r"\bthe\b", "der"),
]

# V2 word-order corrections: after a fronted adverbial ("Bei Treffer",
# "Bei Auflösung"), German requires the finite verb in position 2.
# The individual word replacements produce "adverbial + subject + verb"
# (English order); these patterns swap subject and verb to "adverbial +
# verb + subject" (correct German). Applied LAST, after all other rules.
V2_FIXES = [
    (re.compile(r"(Bei Treffer|Bei Auflösung) (das Ziel) (hat|verliert|erhält|ist|wird)"),
     r"\1 \3 \2"),
    (re.compile(r"(Bei Treffer|Bei Auflösung) (der Anwender) (hat|verliert|erhält|erhalten|ist|wird)"),
     r"\1 \3 \2"),
    (re.compile(r"(Bei Treffer|Bei Auflösung) (alle gültigen Ziele) (haben|verlieren|erhalten|sind|werden)"),
     r"\1 \3 \2"),
    # Complex subjects: "Bei Auflösung alle <noun phrase> sind/haben/werden"
    # -> "Bei Auflösung sind/haben/werden alle <noun phrase>"
    # Use [^.]+? to match through placeholders without crossing sentence boundaries
    (re.compile(r"(Bei Auflösung) (alle [^.]+? Effekte) (sind|werden|haben)"),
     r"\1 \3 \2"),
    # Genitive word order: "nächste des Anwenders Aktivierung"
    # -> "nächste Aktivierung des Anwenders"
    (re.compile(r"(nächste[ns]?) des Anwenders (\w+)"), r"\1 \2 des Anwenders"),
    (re.compile(r"(vorherige[ns]?) des Anwenders (\w+)"), r"\1 \2 des Anwenders"),
    # "ist anvisiert um" -> "wird anvisiert von" (fix wrong preposition)
    (re.compile(r"ist anvisiert um"), "wird anvisiert von"),
    (re.compile(r"sind anvisiert um"), "werden anvisiert von"),
    # Remaining English "'s" possessive on German nouns -> genitive "der"
    (re.compile(r"Attacke['']s"), "der Attacke"),
    (re.compile(r"(?:das |Das )?Ziel['']s (\w+)"), r"die \1 des Ziels"),
    (re.compile(r"Kreatur['']s"), "der Kreatur"),
    # "sich bewegen's" -> "der Bewegung"
    (re.compile(r"sich bewegen['']s"), "der Bewegung"),
    # Fix "alle gültige Ziele" -> "alle gültigen Ziele" (weak declension after 'alle')
    (re.compile(r"alle gültige Ziele"), "alle gültigen Ziele"),
    # Missing words from complex descriptions
    (re.compile(r"\bspot\b"), "Position"),
    (re.compile(r"\blocation\b"), "Position"),
    (re.compile(r"\bspecies\b"), "Spezies"),
    (re.compile(r"\bswap\b"), "tauschen"),
    (re.compile(r"\bswaps\b"), "tauscht"),
    (re.compile(r"\bScatters\b"), "streut"),
    (re.compile(r"\bscatter\b"), "streuen"),
    (re.compile(r"\blarger\b"), "größer"),
    (re.compile(r"\bhealthy\b"), "gesund"),
    (re.compile(r"\bhow\b"), "wie"),
    (re.compile(r"\bvaries\b"), "variiert"),
    (re.compile(r"\bvary\b"), "variieren"),
    (re.compile(r"\bbased\b"), "basierend"),
    (re.compile(r"\bcut\b"), "halbiert"),
    (re.compile(r"\btransforms\b"), "transformiert"),
    (re.compile(r"\btransform\b"), "transformieren"),
    (re.compile(r"\bcopying\b"), "kopiert"),
    (re.compile(r"\bBasic Abilities\b"), "Basis-Fähigkeiten"),
    (re.compile(r"\bBasic Ability\b"), "Basis-Fähigkeit"),
    (re.compile(r"\bStage Changes\b"), "Stufenänderungen"),
    (re.compile(r"\bStage Change\b"), "Stufenänderung"),

    # Fix double periods from source
    (re.compile(r"\.\.+"), "."),
]

def translate_segment(text):
    if not text or not text.strip():
        return text
    out = text
    for rx, repl in CLAUSES:
        out = rx.sub(repl, out)
    for en, de in LEFTOVER:
        out = re.sub(en, de, out)
    # V2 word-order correction (must run after all substitutions)
    for rx, repl in V2_FIXES:
        out = rx.sub(repl, out)
    return out

def translate_description(desc):
    if not desc or not desc.strip():
        return desc
    # Normalize whitespace (double spaces break regex patterns like
    # "chance of gaining (P)" when there's a double space before the enricher)
    desc = re.sub(r"[ \t]+", " ", desc)
    # Normalize apostrophes: convert U+2019 (right single quote) and
    # U+2018 (left single quote) to U+0027 (regular apostrophe) so that
    # possessive patterns like "Attacke's" match consistently.
    desc = desc.replace("\u2019", "'").replace("\u2018", "'")
    # Fix source typos: "a N% of gaining/losing" -> "a N% chance of gaining/losing"
    # (some descriptions omit the word "chance")
    desc = re.sub(r"(have|has) a (\d+%) of (gaining|losing)", r"\1 a \2 chance of \3", desc)
    # Fix double "Effect: Effect:" in source (some descriptions duplicate the label)
    desc = re.sub(r"Effect:\s*Effect:\s*", "Effect: ", desc)
    protected = protect(desc)
    translated = translate_segment(protected)
    return _restore(translated)

def main():
    moves = json.load(open("/tmp/move_descs.json"))
    translated = {}
    for m in moves:
        # Include actionIndex in the key so moves with duplicate action
        # slugs (e.g. Shore Up, Purifying Wave — each has 2 actions with
        # the same slug but different descriptions) don't collide.
        idx = m.get("actionIndex", 0)
        key = f"{m['moveSlug']}__{m['actionSlug']}__{idx}"
        translated[key] = translate_description(m["description"])
    json.dump(translated, sys.stdout, ensure_ascii=False, indent=0)

if __name__ == "__main__":
    main()
