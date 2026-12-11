"""World engine v1 (PROPOSED, sandbox only): the systems the two-week audit found missing.

    world/v1/harness.py    fast-forward: simulate N years offline in one go, then run world/audit.py on the result
    world/v1/season.py     one v1 season, end to end (the v0 tick's steps, plus the systems below)
    world/v1/life.py       everyone ages and dies; betrothals become weddings; births; succession; promotions resume
    world/v1/beliefs.py    beliefs spread through contact weighted by trust, move with evidence, fade; every change logged
    world/v1/factions.py   factions emerge from clusters of shared beliefs; grow, split, merge, die
    world/v1/economy.py    production by land and labour, weather and blight, a market with prices and debts, clients
    world/v1/memory.py     the storyteller's memory: relevance retrieval over events, legends, factions and customs
    world/v1/escalation.py the escalation ladder and the repeat cap
    world/v1/culture.py    recurring symbols with believers become shrines, customs, festivals and legends
    world/v1/scrub.py      real-world names out of dreams before they are shared; drives that are really drives
    world/v1/policy.py     the cheap stand-in storyteller for houses the harness does not ask the model about
    world/v1/schema.py     v1's tables and the indexes on hot queries
    world/v1/archive.py    incremental state: old years of append-only history move to write-once shards

The world engine is still the truth: every proposal (the model's, the policy's, culture's) is validated by the engine,
and meaning lives only in beliefs. Nothing here runs in the nightly job until Danny approves it.
"""
