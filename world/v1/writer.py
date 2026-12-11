"""Culture's prose, written in-world by the storyteller model (engine v1): legends, one version per house that tells
it, and a description of each shrine, custom and festival. Without a model (the policy-only harness) each falls back
to a varied hand-written form. Every text is checked like a chronicle: no out-of-world words, no wrong family ties;
asked again once, then cut sentence by sentence. Legends are claims (a house's telling), never facts.
"""

from __future__ import annotations

import json
import random

from world.db import one, rows

LLM = None          # the harness sets the loaded storyteller here

SYSTEM = ("You write for Corva, an old island city of ten noble houses in an age of oars and sails, oil lamps, bronze and "
          "stone. Corva is its own world: no real places, peoples, gods or calendars, nothing modern. Write in plain, vivid "
          "prose, as the people of Corva would say it. Use only the facts given; invent no names, titles or family ties.")


def _write(user: str, max_new: int, context: str) -> str | None:
    if LLM is None:
        return None
    from world import anachronism
    from world.report import finish
    from world.ties_check import log_catch
    from world.v1 import fit
    note = ""
    for _ in range(2):
        text = finish(LLM.chat(SYSTEM, user + note, max_new_tokens=max_new, repetition_penalty=1.12))
        bad = anachronism.find(text)
        drift = fit.problems(LLM_CON, text, allow=user)
        if not bad and not drift:
            return text.strip()
        if bad:
            log_catch(LLM_CON, "out of this world", bad, "asked again, or the sentence cut", context)
        if drift:
            log_catch(LLM_CON, "does not fit Corva", drift, "asked again, or the sentence cut", context)
        note = (f"\n(Write it again without: {', '.join(bad)}. Corva has no such things.)" if bad else "") + (fit.note(drift) if drift else "")
    return fit.strip(LLM_CON, anachronism.strip(text), allow=user) or None


LLM_CON = None


def house_voice(con, h) -> str:
    from world.v1.beliefs import house_feeling
    feel = sorted(((house_feeling(con, h["id"], o["id"]), o["name"]) for o in rows(con, "select id, name from houses where id != ?", h["id"])))
    leg = one(con, "select title, text from legends where house_id = ? and year is null", h["id"])
    s = f"House {h['name']} (its right: {h['claim']})."
    if feel:
        s += f" It is coldest toward House {feel[0][1]} and warmest toward House {feel[-1][1]}."
    if leg:
        s += f" Its old legend: {leg['title']}: {leg['text'][:200]}"
    return s


def legend(con, h, image: str, ph: str, dreamers: list, deeds: list, believers: int, other_versions: list[str], r) -> str:
    facts = (f"The image: \"{ph}\". " + (f"It came first to {dreamers[0]['name']} in a dream in year {dreamers[0]['year']}. " if dreamers else "")
             + f"Since then {believers} people of Corva have dreamed of it. "
             + (f"In the same years: {' '.join(d['text'] for d in deeds[:2])}" if deeds else ""))
    user = (f"Tell the legend of {ph}, as {house_voice(con, h)} tells it to its children: about 90 words, in the third person, "
            f"beginning \"As House {h['name']} tells it,\". Let the house's pride, fears and grudges shape the telling; a legend "
            f"may bend the truth in the house's favour.\nFacts: {facts}"
            + (f"\nOther houses tell it differently; do not repeat them: {' / '.join(v[:160] for v in other_versions)}" if other_versions else ""))
    text = _write(user, 170, f"legend of the {image} ({h['name']})")
    if text:
        return text
    openers = [f"As House {h['name']} tells it, {ph} came first", f"House {h['name']} says that {ph} was seen first",
               f"In House {h['name']}'s telling, {ph} appeared first"]
    who = f" to {dreamers[0]['name']} in a dream in year {dreamers[0]['year']}" if dreamers else " in a dream"
    return (r.choice(openers) + who + f", and {believers} people of Corva have dreamed of it since."
            + (f" They say it was with them when {deeds[0]['text'][0].lower() + deeds[0]['text'][1:]}" if deeds else ""))


FALLBACK = {
    "shrine": ["A niche of rough stone at {place}, where {ph} is painted in ochre and lamps are left at dusk.",
               "A low stone shrine at {place}; its door is carved with {ph}, worn smooth by the hands of those who pass.",
               "Three standing stones at {place}, hung with ribbons, for {ph}."],
    "custom": ["On the night of a birth, the family speaks of {ph} over the cradle.",
               "Before a voyage, the crew touch a token of {ph} and say the dreamer's words.",
               "At weddings, the bride carries something that recalls {ph}."],
    "festival": ["Each {season}, lamps are set floating on the harbour for {ph}, and the houses that keep it feast their clients.",
                 "Each {season} the young walk the city at dusk singing of {ph}, and doors are left open to them.",
                 "Each {season} the city hangs cloths painted with {ph} from the terraces, and the market is free for a day."],
}


def describe(con, h, work: str, image: str, ph: str, place: str | None, season: str, r) -> str:
    what = {"shrine": f"the shrine House {h['name']} built at {place}", "custom": f"the custom House {h['name']} started",
            "festival": f"the festival House {h['name']} founded, held each {season}"}[work]
    user = (f"Describe {what} for the image \"{ph}\", which many in Corva have dreamed of: in one or two sentences, concretely "
            f"(what it looks like, or what people do, and when). {house_voice(con, h)}")
    text = _write(user, 90, f"{work} of the {image}")
    return text or r.choice(FALLBACK[work]).format(ph=ph, place=place or "the harbour", season=season)
