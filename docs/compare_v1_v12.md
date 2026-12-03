# Engine v1 vs v1.2: 10 years with the full storyteller

*`world/v12/compare.py`, read-only. Only the storyteller's own acts. Labels come from the same prototypes for both (world/v12/labels.py), assigned afterward; v1.2's storyteller never saw a category.*

## Verdict: neither is ready for production; v1.2 is calmer but quieter, and 2.4 times slower

The two storytellers fail in opposite directions. In v1, half of what the storyteller proposed was a threat, which the ladder then had to convert. v1.2 removed the menu, and the storyteller fixed on asking questions instead: half its acts are inquiries, and its effects are 94% "learn". Neither world is "alive" in the sense you asked for.

| | v1 | v1.2 |
|---|---|---|
| Hostility | 51% hostile, 51% labelled threats, 3 violent deaths | 20% hostile, 7% threats, none violent: **better** |
| Repeats (acts that happened) | worst 5 alike in 8 seasons | worst 3: **better**, but only because the similarity cap refused 232 of 789 acts (29%), leaving those houses idle that season |
| Variety | 301 distinct acts | 140 distinct acts: **worse**. Labels are about as spread (2.5 bits each), but the acts within them repeat |
| What the acts change | sanctions, lawsuits, raids, duels, mediations, marriages | of 948 effects that happened, 889 are "learn"; 24 claims, 13 relations, 7 promises, 3 bonds, 1 transfer; **no betrothal at all in 10 years** |
| Runtime | 7.9 min a season | 19.1 min a season: prompts grew to ~2,150 tokens, and the extractor costs ~40 s a house |

**What v1.2 got right.**
- The act's own words are now the record. A sample is below; they read like history, not like a menu.
- Hostility is decided by what an act does, and killing is gated by how deep the quarrel already is.
- Labels are assigned afterward and never shown to the storyteller. No out-of-world words appeared in any act.

**Problems in v1.2 to fix before another run:**
1. **Ids in the prose.** 158 acts contain ids such as "p23 Quintus Severin". Kept verbatim, they read badly. Fix: tell the storyteller to write names, and turn any stray id into the person's name.
2. **Acts that narrate their own outcome.** 24 acts do this ("He is met with resistance…"), but the engine decides outcomes. Fix: ask for the attempt only, then cut sentences that describe a result.
3. **Inquiry as the safe default.** Fix: show the storyteller its house's material stakes (stores, debts, clients, who is free to marry, open feuds). Allow at most one inquiry per house per year, so the other act has to do something.
4. **Refusals leave houses idle.** Fix: when an act is refused, ask once more in the same season, giving the reason (about 1 call per 3 houses).
5. **Cost.** Fix: fold the effects into the storyteller's own call (acts and effects in one constrained reply), which saves the separate extraction, about 40% of the season. Or move these runs to a GPU.

**Recommendation.** Don't reset production to either engine yet. Fix 1–5 in v1.2 (about a day's work), then run a 3-year full-storyteller check before another 10-year run.

| | v1 (labelled actions) | v1.2 (prose acts, effects) |
|---|---:|---:|
| Storyteller acts | 803 | 789 |
| …that happened | 485 | 508 |
| Distinct acts (embedding groups) | 301 | 140 |
| Distinct per 100 acts | 37.5 | 17.7 |
| Spread of labels (bits) | 2.45 | 2.53 |
| Worst repeat: alike acts, one house at one target, 8 seasons | 5 | 3 |
| Hostile share | 51% | 20% |
| Labelled as threats | 51% | 7% |
| Deaths by violence | 3 | 0 |
| Minutes per season | 7.9 | 19.06 |
| …of which the models | 7.58 | 19.05 |

v1.2: mean net hostility of an act 0.22; friendly acts 1%.

**Labels (afterward):**

- v1: threaten 410, search 121, marriage 70, investigate 68, guard 38, peace 19, rumour 18, travel 16, duel 13, accuse 9, rite 9, build 4
- v1.2: search 405, investigate 82, travel 60, guard 58, threaten 55, accuse 36, rumour 34, confession 18, rite 12, alliance 12, work 9, peace 4

**Refused, and why:**

- v1: [('truce in force', 143), ('no one to marry', 44), ('repeat cap', 28), ('within own house', 23), ('gave up', 22), ('asserts a meaning', 21), ('aimed at own house', 16), ('cannot afford', 10)]
- v1.2: [('similar act repeated', 232), ('the quarrel must move', 38), ('no effect', 7), ('alliance in force', 4)]

**Worst repeat.** v1: "threaten House Theren: to pressure House Theren into revealing information about the Flight, as they are the only ones who could have". v1.2: "Kael Veyra, the head of House Veyra, decides to send his clients to the northern and eastern regions to gather more information about Livia and Soren's possible".

**A sample of v1.2's acts, verbatim:**

- Marius Corvane, head of House Corvane, gathers his kin to discuss the Flight and its implications.
- Galen Theren, the head of House Theren, will confront the townsfolk and clients to gather information about Livia and Soren's possible journey and whether they were accompanied by House Theren. It cam
- p23 Quintus Severin, the heir of House Severin, meets privately with his father Aldric to discuss the Flight and Theren's role, hoping to find a way to expose them.
- Silvan Solenne, the head of House Solenne, uses his connections among the townsfolk to gather more information about the Flight, hoping to learn more about the details of the escape.
- rise in standing in the council by standing with the Defenders of the Open Gate and using their information to challenge the Oath of the Broken Ring's claims.
- Veyra will confront the townsfolk and clients again, this time with a more direct approach, hoping to gather evidence and confront the factions that accuse Livia and Soren of the Harbor's disappearanc
- Decimus Corvane, a kin of Marius, confronts the Theren household, hoping to gather evidence and expose Theren's part in the Flight, including Livia's disappearance. He is met with resistance and the T
- Aldric Severin, the head of House Severin, secretly meets with his clients to gather evidence and plan a public confrontation with House Theren in the winter market hall. The clients, impressed by his
- Decimus Corvane, a kin of Marius, travels to the Theren estate to confront them, but finds the Theren household unresponsive and the evidence they seek elusive. He decides to seek allies among the The
- Iola Aurelian, the kin of House Aurelian, will seek to find out whether Livia and Soren sailed east, settling the old score with House There. She will also question the townsfolk and clients about the
- House Severin's heir Quintus Severin, driven by his desire for honor and faith, decides to find out whether House Theren took the northern road, hoping to gather evidence and expose Theren's involveme
- The townsfolk and clients, wary of House Valerius' intentions, may provide conflicting or vague information, complicating the investigation. Gaius Valerius, the head of House Valerius, will stand with
