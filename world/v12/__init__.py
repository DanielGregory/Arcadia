"""World engine v1.2 (PROPOSED, sandbox harness only): effects, not actions.

    storyteller.py  the storyteller proposes acts in free prose (no categories, no action menu); kept verbatim
    extract.py      the effect extractor: each act -> effect primitives (constrained JSON), by the reading model
    effects.py      the engine validates each effect against the world's state, caps it, and applies it; an act's net
                    hostility is computed from its effects
    ladder.py       the repeat cap by embedding similarity of acts, and the escalation ladder on net hostility
    labels.py       categories as labels assigned AFTERWARD, for the audit's charts only (never shown to the storyteller)
    season.py       one v1.2 season: v1's systems, with the storyteller and validation replaced

Everything else (life, beliefs, factions, economy, culture, the lovers) is engine v1's.
"""
