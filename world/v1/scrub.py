"""Keeping the real world out of Corva (after the two-week audit: Yudhishthira, Ráma and the Peloponnese were told
round the city in dreams, "the year of our Lord 1456" opened ten chronicles, and dream fragments sat in drive lists).

    scrub_dream(text, known)  ->  (clean text, [what was replaced])   before a dream is shared or interpreted
    clean_drive(text)         ->  the drive, or None if it is not a drive (dream text, readings, first person, humours)

A dream is the run 5 model's words, trained on real-world books, so it is full of real names. The raw dream is kept
(dreams.raw); what people remember, tell and read is the scrubbed text: real-world names become Corvan ones (the same
name always becomes the same Corvan name, so a dream stays coherent), peoples become "strangers from over the sea",
places become far places of Corva's own world, and book furniture (SECTION LXXXIV, CHAPTER, CANTO) is dropped.
A name is "real-world" if it is on world/anachronism.py's lists, or if it is capitalised, not Corva's own, and the
dream corpus never uses it as an ordinary lowercase word.
"""

from __future__ import annotations

import hashlib
import json
import re
from functools import lru_cache

from world.db import ROOT

CORVAN_FIRST = ["Aulus", "Bion", "Cato", "Doros", "Evander", "Felix", "Junius", "Kleon", "Milo", "Nerva", "Otho", "Petros",
                "Silas", "Titus", "Varro", "Corin", "Lysias", "Orin", "Damon", "Quintus", "Ilias", "Servius",
                "Aelia", "Calla", "Cyra", "Delia", "Elara", "Fausta", "Helia", "Irene", "Julia", "Maia", "Nyssa", "Thalia",
                "Zoe", "Daphne", "Clio", "Rhea", "Sabina", "Tamsin"]
FAR_PLACES = ["the eastern islands", "the mainland", "the far shore", "the islands beyond the reef", "the southern straits",
              "a harbour over the sea", "the cold coasts of the north"]
PEOPLES = ["the strangers from over the sea", "the men of the far shore", "the island folk beyond the reef",
           "the mainland people", "the sea-raiders of old"]
BOOK = re.compile(r"\b(SECTION|CHAPTER|CANTO|BOOK|PART|VOLUME|CHAP\.?)\s+[IVXLCDM0-9]+\b\.?", re.I)
ROMAN_LINE = re.compile(r"^\s*[IVXLCDM]{2,}\.?\s*$", re.M)
PREP_PLACE = re.compile(r"\b(in|to|from|at|toward|towards|across|of|into|near|reach(?:ed)?)\s+(?:the\s+)?$", re.I)
WORD = re.compile(r"[^\W\d_]+(?:'[^\W\d_]+)?")
SENT_START = re.compile(r"(^|[.!?:;\"'“‘(]\s*|\n\s*)$")


@lru_cache(maxsize=1)
def common_words() -> frozenset:
    """Words the dream corpus uses in lowercase at least three times: ordinary words, even when capitalised."""
    p = ROOT / "data/world/v1/common_words.json"
    return frozenset(json.loads(p.read_text())) if p.exists() else frozenset()


def _pick(pool, key):
    return pool[int(hashlib.md5(key.lower().encode()).hexdigest(), 16) % len(pool)]


def scrub_dream(text: str, known: set[str]) -> tuple[str, list[str]]:
    from world.anachronism import REAL_WORLD
    real = {w for w in REAL_WORLD if " " not in w}
    out, replaced = (text or ""), []
    out = ROMAN_LINE.sub("", BOOK.sub("", out)).strip()
    common = common_words()

    def repl(m):
        w = m.group(0)
        if re.search(r"['’]s$", w) and len(w) > 4:        # a possessive: replace the name, keep the 's
            inner = re.match(r"(.*)(['’]s)$", w)
            sub = repl(type("M", (), {"group": lambda self, i=0: inner.group(1), "start": lambda self: m.start()})())
            return sub + "'s" if sub != inner.group(1) else w
        low = w.lower()
        if not w[0].isupper() or w in known or low in known:
            return w
        before = out[max(0, m.start() - 24): m.start()]
        is_real = low in real
        if not is_real:
            if len(w) < 3 or low in common or (low.endswith("'s") and low[:-2] in common):
                return w
            if SENT_START.search(before) and low in common:
                return w
            if w.isupper() and len(w) > 1 and low in common:
                return w
        replaced.append(w)
        the_before = bool(re.search(r"\bthe\s+$", before, re.I))
        if re.search(r"(ians|ans|enes|ites|eans|ians'|ans')$", low) or low in ("hellenes", "medes", "achaeans", "argives", "greeks", "romans"):
            new = _pick(PEOPLES, low)
            if the_before:
                new = new.removeprefix("the ")
            return new[0].upper() + new[1:] if SENT_START.search(before) else new
        if re.search(r"(ian|ean|ese|ic|an)$", low):          # an adjective of a people: "the Athenian fleet"
            return "foreign" if not SENT_START.search(before) else "Foreign"
        if PREP_PLACE.search(before):
            return _pick(FAR_PLACES, low).removeprefix("the ") if before.rstrip().lower().endswith("the") else _pick(FAR_PLACES, low)
        return _pick(CORVAN_FIRST, low)

    out = WORD.sub(repl, out)
    out = re.sub(r"\s{2,}", " ", out).strip()
    return out, sorted(set(replaced))


def known_names(con) -> set[str]:
    """Corva's own words: its people's names, its houses and places."""
    k = {"Corva", "Corvan", "I", "O"}
    for (n,) in con.execute("select name from people"):
        k.update(n.split())
    for (n,) in con.execute("select name from houses"):
        k.add(n)
    for (n,) in con.execute("select name from places"):
        k.update(w for w in n.split() if w[0].isupper())
    return k


DRIVE_VERB = re.compile(r"^(to\s+)?(find|seek|ask|warn|protect|visit|speak|tell|watch|search|make|help|win|bring|learn|honou?r|"
                        r"pray|offer|build|keep|stand|defend|guard|expose|confront|reconcile|settle|feed|restore|rise|profit|"
                        r"avenge|repay|recover|marry|mend|press|prove|hold|take|give|go|serve|teach|look|follow|question|"
                        r"discover|uncover|clear|get|turn|win back|end|stop|unite|join|lead|found|start|raise|honour)\b", re.I)
NOT_A_DRIVE = re.compile(r"\b(dream|dreamt|dreamed|reflection of|sanguine|choleric|melanchol|phlegmatic|humou?r)\b|^(i|my|me|the dreamer)\b", re.I)


def clean_drive(text: str) -> str | None:
    """A drive is an aim in a few plain words, starting with what they will do. Dream text and readings are not."""
    t = (text or "").strip().rstrip(".")
    t = re.sub(r"^(i mean to:?|i will|i shall|i must)\s+", "", t, flags=re.I)
    if not t or len(t) > 90 or NOT_A_DRIVE.search(t) or not DRIVE_VERB.match(t):
        return None
    return t[0].lower() + t[1:]
