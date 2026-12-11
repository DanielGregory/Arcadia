"""The effect extractor (engine v1.2): an act in prose -> effect primitives, as constrained JSON.

One call per house a season, for its acts together, by the reading model (Qwen2.5-1.5B, quicker than the storyteller).
It is told the ids of the people, houses and places the act may touch, and the primitives the world understands
(world/v12/effects.py), and says what the act WOULD change if it worked, and how hard it is. It never decides
whether it works, and it cannot invent new kinds of effect: the engine validates and caps every one.
"""

from __future__ import annotations

from world.v12.effects import BONDS, RESOURCES, TYPES

SYSTEM = (
    "You translate what someone in Corva attempts into the effects it would have on the world if it worked. Use ONLY these "
    "effect types: transfer (a resource moves from one house to another: subject gives, object receives; amount 1-8), "
    "move (subject goes to a place), relation (how subject's side feels toward object's side changes: amount -0.5 to 0.5, "
    "negative for hostile, positive for friendly), bond (a lasting tie: text 'betrothal', 'alliance', 'truce', 'friendship' "
    "or 'rivalry'), evidence (it bears on where or why Livia and Soren went: view and amount -0.1 to 0.1), claim (a claim "
    "spread about the object house, text what is said, amount -0.5 to 0.5), object (an object changes hands: text the "
    "object), harm (the object person is hurt: text 'injury' or 'death'), place (text what is built, or 'damaged'), "
    "promise (subject promises object something: text what, amount in seasons), standing (subject house's standing with "
    "its own clients: amount -0.08 to 0.08; gathering and rallying one's own people or clients is standing), learn (subject "
    "tries to find something out: from the object person or house, or at a place), search (people are sent to search the "
    "place for Livia and Soren). Give 1 to 3 effects per act, only what "
    "the words say would follow. Leave out a move unless the act names a place. "
    "difficulty: easy, moderate or hard. target: the main house or person the act is aimed at (never the actor's own house), "
    "or none. A transfer goes FROM subject TO object: in a gift the giver is subject; in a theft or raid the house robbed is "
    "subject and the thief's house is object. A relation is how the OTHER house comes to feel about the acting house: "
    "positive for kindness, negative for harm. Examples, with the acting house h2:\n"
    "\"p4 sends ten sacks of grain to House Veyra to win their friendship\" -> "
    '{"target":"h9","difficulty":"easy","effects":[{"type":"transfer","subject":"h2","object":"h9","amount":5,"resource":"food"},'
    '{"type":"relation","subject":"h9","object":"h2","amount":0.3}]}\n'
    "\"p4's men break into House Theren's storehouse and carry off its grain, wounding a guard\" -> "
    '{"target":"h3","difficulty":"hard","effects":[{"type":"transfer","subject":"h3","object":"h2","amount":6,"resource":"food"},'
    '{"type":"harm","subject":"h2","object":"p31","text":"injury","amount":0},{"type":"relation","subject":"h3","object":"h2","amount":-0.5}]}\n'
    "\"p4 stands up in the council hall and accuses House Cassian of hiding the lovers\" -> "
    '{"target":"h6","difficulty":"moderate","effects":[{"type":"claim","subject":"h2","object":"h6","amount":-0.4,"text":"Cassian hid the lovers"},'
    '{"type":"relation","subject":"h6","object":"h2","amount":-0.3}]}')


def schema(ids, places, views, n):
    eff = {"type": "object", "properties": {
        "type": {"type": "string", "enum": TYPES},
        "subject": {"type": "string", "enum": ids + ["none"]},
        "object": {"type": "string", "enum": ids + ["none"]},
        "amount": {"type": "number"},
        "resource": {"type": "string", "enum": RESOURCES + ["none"]},
        "place": {"type": "string", "enum": places + ["none"]},
        "view": {"type": "string", "enum": views + ["none"]},
        "text": {"type": "string", "maxLength": 50}},
        "required": ["type", "subject", "object", "amount"]}
    return {"type": "object", "properties": {"acts": {"type": "array", "minItems": n, "maxItems": n, "items": {
        "type": "object", "properties": {
            "target": {"type": "string", "enum": ids + ["none"]},
            "difficulty": {"type": "string", "enum": ["easy", "moderate", "hard"]},
            "effects": {"type": "array", "minItems": 1, "maxItems": 3, "items": eff}},
        "required": ["target", "difficulty", "effects"]}}}, "required": ["acts"]}


def extract(con, R, llm, clock, h, acts, ids, places) -> list[dict]:
    """[{target, difficulty, effects}] for the house's acts, in order ({} for one it could not read)."""
    from world.db import one, rows
    from world.v1.beliefs import views
    V = views(R)
    actor_ids, target_ids, _ = ids
    all_ids = sorted(set(actor_ids + target_ids))
    names = []
    for i in all_ids:
        if i[0] == "p":
            p = one(con, "select name from people where id = ?", int(i[1:]))
            names.append(f"{i} {p['name'] if p else '?'}")
        else:
            x = one(con, "select name from houses where id = ?", int(i[1:]))
            names.append(f"{i} {'House' if i[0] == 'h' else 'the clients of House'} {x['name'] if x else '?'}")
    vdesc = "; ".join(f"{k}: {v['text']}" for k, v in V.items())
    user = (f"The acting house: h{h['id']} House {h['name']} (food {h['food']:.0f}, goods {h['goods']:.0f}, materials {h['materials']:.0f}).\n"
            f"Ids: {', '.join(names)}.\nViews of the Flight: {vdesc}.\n\nThe acts:\n"
            + "\n".join(f"{n + 1}. {a['act']['actor']}: {a['act']['prose']}" for n, a in enumerate(acts)))
    sch = schema(all_ids, places, list(V), len(acts))
    clock.calls += 1
    j = llm.json(SYSTEM, user, sch, max_new_tokens=150 * len(acts) + 30, compact=True)
    got = (j or {}).get("acts") if isinstance(j, dict) else None
    if not isinstance(got, list):
        return [{} for _ in acts]
    return [g if isinstance(g, dict) else {} for g in got] + [{} for _ in range(len(acts) - len(got))]
