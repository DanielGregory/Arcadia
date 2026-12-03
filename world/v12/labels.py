"""Labels for the audit's charts, assigned AFTER an act happened, from its words (never shown to the storyteller).

Each act's prose is embedded and given the label of the nearest prototype sentence (all-MiniLM-L6-v2, cosine). The
labels are only a way to chart the variety of acts and compare v1.2 with v1; the engine never reads them.
"""

from __future__ import annotations

import numpy as np

PROTOTYPES = {
    "threaten": ["threatened the other house", "warned them of what would happen if they did not answer"],
    "accuse": ["accused the house before the council", "denounced them in public as guilty"],
    "rumour": ["spread a rumour about them in the market", "whispered slander about the house"],
    "search": ["searched the hills and coves for Livia and Soren", "sent men to look for the lovers"],
    "investigate": ["questioned the sailors at the harbour", "made inquiries and watched them"],
    "marriage": ["proposed a marriage between the two houses", "offered his daughter in marriage"],
    "alliance": ["proposed an alliance", "swore a pact of friendship"],
    "gift": ["sent a gift of wine and oil", "gave grain to the hungry"],
    "trade": ["sent a ship to trade", "sold goods at the market"],
    "rite": ["made an offering at the sea temple", "prayed and held a rite"],
    "feast": ["held a feast for the clients", "celebrated with a festival"],
    "build": ["built a new terrace", "repaired the walls"],
    "work": ["worked the fields and groves", "tended the herds"],
    "guard": ["posted guards at the gate", "defended the house"],
    "violence": ["raided their stores", "attacked them in the street", "burned their warehouse"],
    "duel": ["challenged him to single combat", "fought a duel"],
    "peace": ["sought reconciliation and mediation", "offered a truce"],
    "law": ["brought a case before the judges", "petitioned the council"],
    "confession": ["confessed the truth", "revealed a secret"],
    "bribe": ["bribed the official", "paid them for their silence"],
    "travel": ["sailed away from Corva", "journeyed to the mainland"],
}


def label_all(texts: list[str]) -> list[str]:
    from engine.memory.embed import embed
    if not texts:
        return []
    names, protos = [], []
    for k, ps in PROTOTYPES.items():
        for p in ps:
            names.append(k)
            protos.append(p)
    P = embed(protos)
    X = embed(texts)
    sims = X @ P.T
    return [names[int(np.argmax(s))] for s in sims]
