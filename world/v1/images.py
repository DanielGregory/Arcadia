"""Dream images (engine v1 culture): what is distinctive in a dream, not what is common.

The v1 30-year run's symbols were the lexicon's commonest nouns (sea 4,078 mentions, harbour 3,946, island 3,731), so
every shrine was to the sea. Here an image is a word that is *rare across all of the dreaming* but recurs in what
people tell now: scored like TF-IDF, the number of recently told dreams it appears in times log(N / documents with
it), where N and the document counts come from the whole dream corpus (run 5's dreams). Only noun-like words count (in
the corpus they mostly follow "the", "a", "his"...), never names, never out-of-world words (world/anachronism.py),
never the plainly ordinary. Each image carries a phrase lifted from a dream that holds it ("the lantern over the
black water"), which names and describes what the city makes of it.
"""

from __future__ import annotations

import json
import math
import re
from collections import Counter
from functools import lru_cache

from world.db import ROOT

STOP = set("""about above after again against almost along also although always among another anything around away
because been before behind being below beneath beside besides between beyond both came come could does doing down during
each either else even ever every everything from further have having here herself himself however into itself just like
made make many might more most much must myself near neither never nothing once only other others ought over perhaps
rather same seemed seems shall should since some something soon still such than that their them themselves then there
these they thing things this those though through thus till together toward towards under unless until upon very want
were what whatever when whence where whereas whether which while whom whose with within without would your yours been
said says thou thee thine hath doth unto shalt wilt ye yet nor every quite first last great little long good much
small large whole half side part time times year years morning evening night today place places people person""".split())
DET = re.compile(r"\b(the|a|an|his|her|my|their|our|its|this|that)\s+([a-z]{4,})\b")
WORD = re.compile(r"[a-z]{4,}")


# images beyond the symbol lexicon: concrete, evocative things a dream can hold (lexicon words are images too)
EXTRA = ["lantern", "lamp", "torch", "candle", "mirror", "veil", "mask", "feather", "shell", "pearl", "coral", "anchor", "bell",
         "harp", "lyre", "drum", "flute", "shield", "spear", "arrow", "chain", "cage", "rope", "loom", "spindle", "thread",
         "chariot", "helmet", "throne", "statue", "idol", "trophy", "citadel", "marsh", "mound", "thicket", "nightingale",
         "owl", "raven", "crow", "swan", "dove", "eagle", "bee", "spider", "moth", "deer", "bull", "goat", "ram", "whale",
         "dolphin", "reef", "cliff", "fountain", "orchard", "vine", "fig", "pomegranate", "honey", "salt", "ash", "ember",
         "pillar", "arch", "well", "lighthouse", "tide", "fog", "mist", "frost", "lightning", "thunder", "rainbow", "comet",
         "dawn", "dusk", "skull", "bone", "corpse", "shroud", "cradle", "infant", "bride", "twin", "sister", "brother",
         "horn", "antler", "net", "sail", "oar", "key", "door", "ladder", "sickle", "plough", "scale", "seal"]
ACTIVITIES = {"flying", "falling", "swimming"}


def image_words() -> dict[str, str]:
    """surface word -> image (the lexicon's synonyms map to their symbol; the extra images to themselves)."""
    from engine.memory.symbols import LEXICON
    out = {}
    for sym, words in LEXICON.items():
        for w in words:
            out[w] = sym
    for w in EXTRA:
        out.setdefault(w, w)
    return out


def _unscrubbed(text: str) -> str:
    """The dream without the scrubber's own stand-in phrases ("the eastern islands", "the strangers from over the sea"):
    they replaced real-world names and are not images the dreamer saw."""
    from world.v1.scrub import FAR_PLACES, PEOPLES
    t = (text or "").lower()
    for ph in sorted(FAR_PLACES + PEOPLES, key=len, reverse=True):
        t = t.replace(ph.lower(), " ").replace(ph.lower().removeprefix("the "), " ")
    return t


def _images_in(text: str) -> set[str]:
    from engine.memory.symbols import singular
    iw = image_words()
    out = set()
    text = _unscrubbed(text)
    for w in WORD.findall((text or "").lower()) + re.findall(r"\b[a-z]{3}\b", (text or "").lower()):
        sw = singular(w) if w not in iw else w
        sym = iw.get(w) or iw.get(sw) or iw.get(w.rstrip("s"))
        if sym:
            out.add(sym)
    return out


@lru_cache(maxsize=1)
def corpus() -> dict:
    """{"n": dreams, "df": {image: dreams holding it}} over the whole dream corpus (cached in data/world/v1/)."""
    path = ROOT / "data/world/v1/corpus_images.json"
    if path.exists():
        return json.loads(path.read_text())
    texts = [d["text"] for d in json.loads((ROOT / "data/world/v1/dream_corpus.json").read_text())]
    df = Counter()
    for t in texts:
        df.update(_images_in(t))
    out = {"n": len(texts), "df": dict(df)}
    path.write_text(json.dumps(out))
    return out


def idf(word: str) -> float:
    c = corpus()
    return math.log(c["n"] / (1 + c["df"].get(word, 1)))


def candidates(text: str) -> set[str]:
    """The images a dream holds, never ordinary ones, activities, or out-of-world things (a car, a school)."""
    from world.anachronism import find as out_of_world
    from world.v1.culture import ORDINARY
    return {s for s in _images_in(text) if s not in ORDINARY and s not in ACTIVITIES and not out_of_world(s) and idf(s) >= MIN_IDF}


MIN_IDF = 2.8     # an image in more than ~6% of all dreams (sea, harbour, ship, night...) is too common to found a cult on


PRONOUNS = re.compile(r"\b(i|me|my|we|us|our|you|your|he|him|she|her|it|they|them)\b")


def phrase(word: str, texts: list[str]) -> str:
    """A phrase around the image from the dreams that hold it: article, a word or two, the image, and perhaps one more
    image-bearing clause ("the sea sleeping in the sky"); whole words only, no pronouns, nothing out of this world."""
    from world.anachronism import find as out_of_world
    surfaces = [w for w, sym in image_words().items() if sym == word] or [word]
    alt = "|".join(sorted({re.escape(w) for w in surfaces}, key=len, reverse=True))
    pat = re.compile(rf"\b((?:the|a|an)\s+(?:[a-z]+\s+)?(?:{alt})s?(?:\s+[a-z]+ing)?(?:\s+(?:of|in|over|under|on|across|beneath|above|by|upon|into|from)"
                     rf"\s+(?:the|a|an)\s+(?:[a-z]+\s+)?[a-z]+)?)\b")
    best = ""
    for t in texts:
        for m in pat.finditer(_unscrubbed(t)):
            p = m.group(1)
            while re.search(r"\s(of|the|a|an|and|to|in|on|by|from|into|upon|over|under|with|was|is|that|which)$", p):
                p = re.sub(r"\s+\w+$", "", p)
                p = re.sub(r"\s+(of|in|over|under|on|across|beneath|above|by|upon|into|from)\s+(the|a|an)$", "", p)
            if PRONOUNS.search(p) or out_of_world(p) or any(x in p for x in ("strangers", "far shore", "mainland people", "reef")):
                continue
            if len(p.split()) > len(best.split()) and len(p.split()) <= 9:
                best = p
    return best or f"the {word}"
