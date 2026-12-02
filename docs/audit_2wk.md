# Arcadia: two-week audit (18 Nov – 1 Dec 2026)

*Read-only. Nothing in the world, the engine or production was changed. The numbers come from `world/audit.py`, run against two snapshots of the engine's state, the latest ("after season 49, winter of year 12") and the one after the winter of year 1. It also reads the state file's size at each of its 52 commits, the morning job's run table, and this repo's git log. The charts are on the review page's **Audit** tab, and the numbers behind them are in `site/audit/audit_2wk.json`.*

*Privacy: everything below is what Corva knows, meaning public events, beliefs, chronicles and drives. No sealed fact or private memory is quoted. The lovers' whereabouts are reported only as known or not known in-world.*

---

## Summary

Every night ran and finished, and the plumbing is healthy. All 12 nightly runs completed (60–83 minutes against the 2-hour ceiling). The world's state file pushed cleanly after every season, and 13 of 14 mornings published. Runtime is **not** creeping up.

**The world itself is not alive. It is looping and stagnating socially while it spirals economically.**
- Corva has made the same five guesses about the Flight since year 1, held by the same number of people.
- Threats make up 35–63% of all proposals every year, and the same pairs of houses threaten each other year after year. House Solenne threatened House Corvane 31 times, in every one of the 12 years.
- Promotions stopped in year 2, because the principal cap is full and principals cannot die.
- Eight of the ten houses cannot grow their own food. Hunger has pushed the townsfolk away from the houses: 36 were unattached in year 0 and 124 of 200 are now. Five houses have 2–6 clients left.
- Nothing new is being made. There are no factions and no new legends, and no symbol has become a shrine or custom, because none of those mechanisms exists yet.

---

## 1. The story so far

### The Flight, as far as Corva knows

- **Have the lovers' true whereabouts become known in-world? No.**
  - No sealed event has ever been recorded.
  - None of the 75 searches found a trace.
  - No public text carries the hidden location: events, beliefs, chronicles, drives, public memories and storyteller proposals were all checked.
  - Ten public confessions were made. Each is recorded only as "confessed something" and revealed nothing that entered the record.
- **Corva's beliefs about the Flight have not changed at all since year 1.** Each of the five views is held by the same number of people now as then:

| View (public belief about the Flight) | Holders, year 1 | Holders, year 12 |
|---|---:|---:|
| Livia left of her own will; she chose him. | 37 | 37 |
| House Theren arranged the escape to humiliate Valerius. | 31 | 31 |
| Soren of the Harbor carried Livia off against her will. | 28 | 28 |
| They took the northern road. | 18 | 18 |
| They sailed east. | 12 | 12 |

Nothing in the engine updates a belief about the Flight after genesis. Searches, confessions and threats all leave these five views exactly where they were. This is the single biggest reason the story feels frozen.

### Timeline of major events

Hunger, threats and searches happen every year; their counts are in §2. The events below are the public record. A *house-level marriage agreement* is a "House X proposed a marriage between House X and House Y" that succeeded. These name no couple and have never led to a wedding.

| Year | Marriages & betrothals | Births · deaths · promotions | Confessions, alliances, other | Feud of the year (most threats between) |
|---|---|---|---|---|
| 1 | Elara Corvane m. Lysias Marcellan; Delia Marcellan m. Silas Aurelian; **Galen Theren betrothed to Seraphine Solenne** | b. Maia Veyra · d. Clio Veyra (70) · Dion, Theon Corvane promoted | **Alliance:** Theodric Aurelian → Marius Corvane | Corvane–Theren, Cassian–Theren (4 each) |
| 2 | Aelia Veyra m. Bion; Clio Valerius m. Orin Marcellan; Laurent Veyra m. Ione Marcellan; Zoe m. Titus; house agreements Severin–Theren, Marcellan–Corvane | d. Selene Damaris (69) · Elara Corvane, Calla Aurelian, Aulus Damaris promoted (**the last promotions**) | Seraphine Solenne confessed something to House Corvane | Corvane–Solenne (4) |
| 3 | — | b. Irene Marcellan, Valeria Valerius · d. Otho Valerius (64) | Seraphine confessed again | Corvane–Solenne (6) |
| 4 | Selene Veyra m. Varro Theren; **Galen Theren betrothed to Marius Corvane** | b. Selene Aurelian | Rufus Cassian confessed something to House Theren | Corvane–Valerius, Corvane–Solenne (5) |
| 5 | Xanthos Valerius m. Rhea Marcellan; Lysandra Veyra m. Junius Theren | b. Xanthos Marcellan · d. Phaedra Severin (67) | Seraphine confessed again | Corvane–Theren (6) |
| 6 | **Seraphine Solenne betrothed to Marius Corvane**; house agreement Damaris–Solenne | b. Zoe Theren | Seraphine confessed again; Lucan Valerius confessed to House Solenne | Corvane–Theren (5) |
| 7 | house agreement Marcellan–Theren | — | **Alliance:** Valerius → Corvane; **Feast:** Varro Damaris for his clients (the only feast) | Corvane–Veyra, Corvane–Solenne (4) |
| 8 | Fausta Veyra m. Damon Severin; house agreement Aurelian–Solenne | — | Seraphine confessed again | Corvane–Solenne (6) |
| 9 | — | b. **a second Xanthos Marcellan** to the same parents · d. Isidor Solenne (80) | Lucan Valerius confessed to Rufus Cassian | Theren–Valerius (5) |
| 10 | house agreements Cassian–Theren, Theren–Solenne | d. Xenia Theren (73), Petros Theren (74) | Seraphine confessed "to the city" (her 6th); Lucan to Decimus Corvane | Corvane–Solenne (6) |
| 11 | — | b. Orin Veyra | — | Cassian–Theren (8) |
| 12 | house agreement Theren–Corvane | d. Doros Marcellan (78) | — | Aurelian–Cassian (5) |

- **Wars:** none. There is no war action.
- **Creator plantings:** none. The mechanism isn't built.
- **The three betrothals of principals never became weddings.** Galen Theren was betrothed twice and Marius Corvane twice: Galen to Seraphine, Galen to Marius, then Seraphine to Marius. Every wedding came from the everyday-marriage rule for side characters.

### The three chroniclers, side by side

There is no history-of-all-years written by the chroniclers. Each one writes a single year, every winter. Instead, the table shows how each of them opened every year, and which house each one most often names beside words of blame. In full, the years are in `docs/chronicle_year1..12.md`.

| Year | Iola Aurelian (sea temple) | Aldric Severin (judges) | Basil Marcellan (counting house) |
|---|---|---|---|
| 1 | "In the year of the rising moon, we saw many shadows cast across the waters of Corva…" · blames — | "In the year of our Lord, we find ourselves amidst the shifting winds of suspicion…" · blames **Theren** | "In the year of our Lord 1456, we House Marcellan saw much movement among the nobles…" · blames **Theren** |
| 2 | blames **Corvane** | blames **Valerius** | blames **Theren** |
| 3 | — | **Theren** | **Cassian** |
| 4 | **Cassian** | **Valerius** | **Marcellan** (itself) |
| 5 | **Theren** | **Theren** | **Theren** |
| 6 | **Theren** | **Theren** | **Theren** |
| 7 | **Valerius** | **Theren** | **Marcellan** (itself) |
| 8 | **Theren** | **Severin** (itself) | **Corvane** |
| 9 | — | **Corvane** | **Valerius** |
| 10 | **Aurelian** (itself) | **Corvane** | **Theren** |
| 11 | **Corvane** | **Corvane** | **Valerius** |
| 12 | "In the year of the winds' sighing and the waves' whisper, we, the faithful servants of the Sea Temple…" · **Theren** | "In the year of the winds' sighing, we, House Severin, saw much movement among our neighbors but little change within ourselves." · **Corvane** | "In the year of our Lord 1456, we House Marcellan saw much turmoil…" · **Corvane** |

Over all 12 years, these are the houses each chronicler names beside words of blame:

| Chronicler | Most blamed | Next |
|---|---|---|
| Iola | Theren 13 | Corvane 9, Valerius 5 |
| Aldric | Theren 20 | Corvane 10, Valerius 6 |
| Basil | Theren 16 | Corvane 11, Valerius 9 |

**Where they disagree:** less than intended.
- All three blame Theren first and Corvane second.
- They differ mostly in single years. They agree fully only in years 5 and 6, when all three blame Theren.
- Basil and Aldric sometimes turn their suspicion on their own house; the voice prompt doesn't stop that.
- None of them takes a clear side about the Flight itself: across 36 chronicles, a named view of the Flight appears twice.
- Iola and Aldric now open with the same phrase, "the year of the winds' sighing".
- Basil opens almost every year with "In the year of our Lord 1456" (see §3).

### Factions

**None have formed, because no faction mechanism exists.** The faction count is 0 in every year.

The nearest thing is a de facto camp: principals whose drives say *expose House Theren's part in the Flight* or *make House Theren answer*.

| Year | Principals in the camp | Houses |
|---|---:|---|
| 1 | 12 of 24 | Aurelian, Cassian, Corvane, Severin, Solenne, Valerius, Veyra |
| 2 | 15 of 27 | the same seven |
| 3 | 15 of 28 | Damaris joined |
| 4 | 14 | Veyra dropped out |
| 5–12 | 13 of 28 | Cassian, Corvane, Damaris, Severin, Solenne, Valerius; Aurelian dropped out in year 5 |

The camp has had no leader and no name, and it has never acted together. It has been fixed in size since year 5.

### House standings

**Feelings, house to house**, run from −1 to +1 and are each house's members' confidence-weighted stance. Full grids for year 1 and now are on the Audit tab.

| | Year 1 | Year 12 |
|---|---|---|
| House pairs with any feeling | 35 of 90 | 65 of 90 |
| Warm pairs (> +0.1) | 1 (Marcellan → Severin +0.28) | 1 (Solenne → Aurelian +0.30) |
| Pairs at −0.5 or colder | 12 | 25 |

- Every house now dislikes almost every house it has dealt with.
- **Corvane** is cold to all nine others (−0.27 to −0.60).
- **Cassian** is cold to eight, between −0.53 and −0.60.
- **Theren** is still the most disliked house, as in year 1.
- No relationship has warmed over time except Solenne → Aurelian. The marriages between houses (§1) didn't produce warmth, because a wedding feeds beliefs only in the two people married.

**Clients:** the 200 townsfolk shared between the houses. The figures are counts at each winter, with loyalty in brackets.

| House | Yr 0 | Yr 4 | Yr 8 | Yr 12 |
|---|---:|---:|---:|---:|
| Corvane | 26 (0.70) | 26 (1.00) | 26 (0.87) | **6 (0.25)** |
| Valerius | 24 (0.73) | 24 (1.00) | 4 (0.16) | **2 (0.64)** |
| Theren | 16 (0.71) | 16 (1.00) | 16 (1.00) | 16 (1.00) |
| Aurelian | 18 (0.75) | 23 (1.00) | 22 (0.27) | **3 (0.53)** |
| Marcellan | 22 (0.78) | 22 (1.00) | 22 (0.37) | **2 (0.41)** |
| Cassian | 18 (0.78) | 18 (0.53) | 2 (0.00) | **2 (0.00)** |
| Severin | 12 (0.79) | 12 (1.00) | 12 (1.00) | 12 (1.00) |
| Damaris | 10 (0.78) | 12 (1.00) | 15 (1.00) | 15 (1.00) |
| Veyra | 10 (0.80) | 10 (1.00) | 10 (1.00) | 10 (1.00) |
| Solenne | 8 (0.73) | 8 (1.00) | 8 (1.00) | 8 (0.93) |
| *unattached* | 36 | 29 | 63 | **124** |

- **Loyalty sits at 1.00 for half the houses.** It is pinned at the ceiling and carries no information.
- **Houses that cannot feed their clients lose them.** Only Theren (groves) and Veyra (herds) have food in store: 135 and 98. Corvane, Cassian, Damaris and Solenne hold 0–2. Goods and materials pile up (Marcellan 262 goods, Cassian 255 materials), but nothing turns goods into food. There is no trade.

### Dreams and symbols

**The five most-discussed dreams**, by the number of people told plus readings. Each was told to 4 people and read twice:

| Dreamer | When | How it starts (the run 5 model's raw words) |
|---|---|---|
| Junius Theren | summer, yr 7 | "SECTION LXXXIV — 'Yudhishthira said, That chief of great and ancient towns…'" |
| Nyssa Valerius | summer, yr 8 | "The ships in the harbour, as far as the Peloponnese… captured by the Chalcidians." |
| Isidor Solenne | winter, yr 8 | "An old house with shuttered windows, I walked down a hallway." |
| Nerva Corvane | spring, yr 10 | "The upper city at dusk, and a man is now in the driver's room." |
| Seraphine Solenne | summer, yr 11 | "This my good lord, When Ráma's powers his troubled mind…" |

Four of the five carry out-of-world names or things: Yudhishthira, the Peloponnese, Ráma, a driver's room. The out-of-world filter cleans *interpretations*, but a dream travels between people in its raw words.

**The ten most frequent symbols** (all years):

| Symbol | Mentions |
|---|---:|
| harbour | 1,130 |
| night | 986 |
| ship | 946 |
| house | 895 |
| sea | 861 |
| city | 674 |
| mountain | 671 |
| sun | 637 |
| gold | 525 |
| king | 518 |

**No symbol became a shrine, a custom or a legend.** Nothing in the engine does that. The 11 legends are the seed's, and none has been added since year 0.

---

## 2. Vital signs (charted by year on the Audit tab)

| Year | Principals | Side | Births | Deaths | Promotions | Proposals | Accepted+partial | Threat share | Out-of-world catches (interpretations) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 25 | 72 | 1 | 1 | 2 | 80 | 42% | 35% | 10 |
| 2 | 28 | 68 | 0 | 1 | 3 | 80 | 65% | 35% | 9 |
| 3 | 28 | 69 | 2 | 1 | 0 | 79 | 46% | 49% | 14 |
| 4 | 28 | 70 | 1 | 0 | 0 | 80 | 53% | 46% | 22 |
| 5 | 28 | 70 | 1 | 1 | 0 | 80 | 47% | 54% | 6 |
| 6 | 28 | 71 | 1 | 0 | 0 | 80 | 45% | 41% | 12 |
| 7 | 28 | 71 | 0 | 0 | 0 | 78 | 60% | 37% | 7 |
| 8 | 28 | 71 | 0 | 0 | 0 | 80 | 50% | 46% | 15 |
| 9 | 28 | 71 | 1 | 1 | 0 | 79 | 44% | 38% | **0** |
| 10 | 28 | 69 | 0 | 2 | 0 | 79 | 52% | 47% | 12 |
| 11 | 28 | 70 | 1 | 0 | 0 | 78 | 55% | **63%** | 10 |
| 12 | 28 | 69 | 0 | 1 | 0 | 79 | 57% | 53% | 17 |

The principal count excludes the two absent lovers; with them, the cap of 30 is full.

**Faction count:** 0 every year (not built).

**Population:**
- 28 principals and about 70 side characters, flat since year 2.
- 9 births and 9 deaths in 12 years.
- The **200 townsfolk are a constant**: the engine writes 200 every season, and the `townsfolk` table holds one row from genesis.

**Promotions:** 5, all in years 1–2, then none. The cap (`max_principals: 30`) is full, and principals only die "by events", which the storyteller never proposes. **The cap can never open again.**

**Symbols:**
- 93 new symbols appeared in year 1, 4 in year 2, and **0 in every year since**.
- 90–95% of dreams each year reuse symbols seen in an earlier year.
- Part of this is the yardstick: symbols are counted against a fixed lexicon, which was nearly exhausted in year 1. The measure can't show novelty anymore.

**Storyteller proposals:**
- Exactly 80 a year: 10 houses × 2 a season × 4 seasons.
- Acceptance holds at 42–65% with no trend.

**Action mix:**
- **Threaten dominates**: 28 of 80 in year 1, 49 of 78 in year 11.
- **Vanished:**
  - *alliance* (once in year 1 and once in year 7);
  - *feast* (year 7 only);
  - *petition* (last in year 7);
  - *rite* (last in year 9);
  - *bribe* (1–2 a year).
- *Investigate* disappeared in year 11.
- Marriage proposals continue at 3–10 a year, but most fail, and those that succeed lead nowhere (§1).

**Interpretation lean:**
- 16 dreams a year are interpreted, the most-told ones. Of those readings, between 7 of 18 (year 1) and 13 of 16 (year 6) are "about no house".
- When a reading is about a house, it is about the dreamer's own house 82% of the time (62 of 76 over 12 years). There are 3–7 such readings a year, too few to rank houses against each other; the per-house table is in the JSON.

**Out-of-world catches:**
- The filter on interpretations catches 6–22 a year, and cuts 2–7 sentences a year that survive a retry.
- **Year 9 shows 0 catches**, which looks like the season stats missing the checks rather than a clean year.
- The chronicles' and bios' own catches aren't logged (§3).

### Verdict: looping and stagnating, with an economic spiral underneath

| Sign | Evidence | Reading |
|---|---|---|
| Same events repeating | Solenne → Corvane threats 31 times, all 12 years; Damaris → Solenne 30 times; Varro Damaris → Theren 24; Veyra searched *the same mountain sheepfolds* 13 times; Seraphine "confessed something" to Corvane 6 times; Theren proposed a marriage to Solenne 7 times | **looping** |
| Nothing new accumulates | Flight beliefs identical to year 1; 0 new legends; 0 factions; 0 new symbols since year 2; no promotions since year 2; the anti-Theren camp the same size since year 5 | **stagnating** |
| One-way slide | Unattached townsfolk 36 → 124; five houses down to 2–6 clients; feelings colder every year (12 → 25 pairs at −0.5 or colder); food stores at zero for 4 houses | **spiraling** (slowly, and only economically and in mood) |
| Signs of life | Everyday marriages, births and comings of age do happen; the chroniclers do slant differently year to year; trait changes are logged | some, but they're small and don't feed back into the main story |

**Not alive.** People in Corva are acting, but nothing they do changes what Corva believes. And the economy grinds the houses down with no way back.

---

## 3. Continuity and data quality

| Check | Result |
|---|---|
| Dead people acting in later events | **0** |
| Drives held by the dead | **0** |
| Dead named in later chronicles | **0** |
| `alive` flag vs death year disagreeing | **0** |
| Impossible ages (negative, over 100, a parent under 15 at the birth, a mother over 50) | **0**. The oldest alive is 86. |
| Contradictory family ties (over 2 parents, own parent, married to parent/child or sibling, two living spouses) | **0** |
| Events naming nonexistent people, places or houses | **0 / 0 / 0** |
| Chronicle claims leaked into facts (beliefs, memories or drives sourced from a chronicle) | **0 / 0 / 0**. Chronicles stay claims. |
| **Duplicate names** | **4 pairs**: *Xanthos Marcellan* (born in year 5 and again in year 9 **to the same parents**), *Zoe Theren*, *Lavinia*, *Julia* |
| **Drives that aren't drives** | **105 of 3,881**, all from dream sources: fragments of dream text or of an interpretation ("The dream is a reflection of Theodric's melancholic and choleric nature…"). They rise every year: 4 in year 1, 16 in year 12. One principal's drive list repeats the same drive three times. |
| **Out-of-world words in published chronicles** | The checker finds nothing, yet **10 of 36 chronicles say "the year of our Lord"**, mostly Basil's "In the year of our Lord 1456", in 8 of his 12 years. The checker has no rule for it. |
| Family-tie errors left in published chronicles and bios | **0**. The checker finds none in anything published. |
| Raw dreams carrying real-world names | See §1: four of the five most-told dreams |
| Betrothals that never lead to a wedding | 3 betrothals between principals, plus 8 house-level marriage agreements: **0 weddings** |
| Principals without a portrait | **5**: Dion, Calla Aurelian, Aulus Damaris, Theon Corvane, Elara Corvane, all promoted in years 1–2, before automatic portraits existed. They have no candidates either. |

**Catches by the family-tie checker over time cannot be counted.** The checker re-asks or cuts a sentence during a run, but neither event is logged. The one counter the season logs print ("Background ties cut… 0") is a different, later step, and it has read 0 every year.

What *can* be said: after the checker, the published record holds **0** wrong family ties in all 36 chronicles and all 107 bios, in every year. The checker works, but its activity is invisible.

---

## 4. Health

### Nightly world engine (3:23 am Central, 2-hour ceiling)

| Night | Corva year | Minutes |
|---|---:|---:|
| 19 Nov | 1 | **failed**: `download.pytorch.org` blocked; fixed that day |
| 20 Nov | 1 (autumn, winter) | 46 |
| 21 Nov | 2 | 60 |
| 22 Nov | 3 | 68 |
| 23 Nov | 4 | 83 |
| 24 Nov | 5 | 74 |
| 25 Nov | 6 | 75 |
| 26 Nov | 7 | 74 |
| 27 Nov | 8 | 74 |
| 28 Nov | 9 | 60 |
| 29 Nov | 10 | 62 |
| 30 Nov | 11 | 73 |
| 1 Dec | 12 | 80 |

- **Not creeping.** The runtime wanders between 60 and 83 minutes with no trend. The per-step minutes swing the same way, and they follow how long the models' answers are, not history length.
- **Time per step** (a typical year, roughly 70 minutes):
  - storyteller proposals 26–36 min;
  - dreams 13–19;
  - interpretations 9–17;
  - chronicles 3–9;
  - model loads 6–7.
  - Everything else (yields, life, recall, validation, beliefs) rounds to 0.
- **Why it isn't creeping, and why that is also a problem:** the storyteller's prompt has been 1,442–1,503 tokens on average every year, with the maximum **pinned at 1,601–1,607** since year 1. `trim_context` cuts it to budget. As history grows, the storyteller sees a fixed-size window and so forgets the older years. That keeps the runtime flat, but it feeds the looping.
- **Failed or partial runs:** 1 failed (19 Nov). No night left a season for the next. Every state push succeeded.
- **Retries:** the engine logs no retries.
  - The out-of-world filter re-asks the interpretation model 6–22 times a year (the catches above).
  - Re-asks in the chronicles and bios aren't logged.

### Database

The state file grew from 488 KB (genesis) to **6,248 KB** at year 12: about **476 KB per Corva year** over the last eight years. The four largest tables account for 4.7 MB:

| Table | Rows (yr 1 → now) | Rows added per year | Size now |
|---|---|---:|---:|
| dreams | 505 → 4,854 | ~395 | 2.4 MB |
| memories | 387 → 2,677 | ~210 | 0.86 MB |
| storyteller_proposals | 100 → 972 | 80 | 0.75 MB |
| beliefs | 593 → 6,286 | 350–610 | 0.70 MB |
| events | 85 → 902 | ~73 | 0.28 MB |
| drives | 249 → 3,881 | 332 (fixed) | 0.27 MB |

**Projected size in one real year** (365 more nights at one Corva year a night): about **180 MB**, around 6.2 MB now plus 365 × 0.48 MB. SQLite won't mind. What will, see §5:
- uploading the whole file to the private model repo four times a night;
- deleting and re-inserting every published table every night.

### Morning wallpaper (published by 9:00 am Central)

| | Days |
|---|---|
| Published on time | **9 of 14**: 18*, 19*, 20, 21, 25, 26, 27, 29, 30 Nov, 1 Dec |
| Published late | **3**: 23 Nov (3:07 pm), 24 Nov (10:17 am), 28 Nov (12:00 pm). Each time the Kaggle run sat queued and the job re-waited at 2-hour intervals: 2, 3 and 4 starts. |
| Missing | **1**: 22 Nov (you said you don't mind) |
| Failures recorded | **2**: 18 Nov (published but the record couldn't be pushed: the 403, fixed by the dedicated session); 19 Nov (the Kaggle CLI was missing `six`; retried and published the same morning) |
| Rollbacks | **0**. There is no rollback mechanism, and none was needed. |

\* After a failure and a retry.

Since 25 Nov the job starts at 5:41 am and usually publishes at about 5:52 am Central.

Also noted in production; this audit changed nothing there. The 1 Dec painting prompt, written by the 3B model, asked for "a modern smartphone". The paint step's negatives block "modern buildings, cars", but not phones.

### GPU minutes on Kaggle (18 Nov – 1 Dec)

| Use | GPU minutes |
|---|---:|
| Morning wallpapers (13 runs, 5.4–6.8 each) | **76.7** |
| Portrait work in this period: the test rounds, the wash preview, the 100 candidates for the 25 principals, the Ismene/Aldric age checks | **≈ 147** (from the run records), plus a few abandoned plate/test runs that weren't timed |
| Nightly world engine | 0 (it runs on the cloud session's CPU) |
| **Total** | **≈ 225 GPU minutes (≈ 3.7 hours)**, well inside Kaggle's 30 hours a week |

---

## 5. Recommendations (nothing done yet; for your review)

### Top 5 problems, ranked by impact

| # | Problem | Impact | Proposed fix | Rough cost |
|---|---|---|---|---|
| 1 | **Beliefs about the Flight never move.** Five views, identical holder counts since year 1. Searches, confessions and accusations don't touch them. | The central mystery is dead. It's the main cause of looping, because every house has the same reason to do the same thing forever. | Let public events update Flight beliefs. A failed search at a place weakens "they went there"; a confession or testimony shifts its listeners; beliefs spread in gossip with a little drift; doubt grows with time. All of it within the hard rule: the engine moves confidence, never meaning. Add clue events the storyteller can *find*, gated by the engine, so the truth can be approached in small, sealed steps. | 1–2 sessions; no extra runtime (engine code only) |
| 2 | **The economy only runs down.** Eight of the ten houses can't make food; goods pile up uselessly. Clients drain to "unattached" (36 → 124), and loyalty sits at 1.0 or 0. | Houses are being hollowed out. Hunger drives 63% of all trait changes, so personalities drift one way. | Add trade: goods and materials → food at the market, with Marcellan's harbour dues. Unattached townsfolk can be won back by feasts, grants or work. Rescale loyalty so it isn't pinned. | 1 session; engine only |
| 3 | **Threat monoculture and fixed feuds.** Threats are 35–63% of proposals; the same pairs repeat for 10+ years. Alliance, feast, petition and rite have all but vanished. | Reads as one season replayed 48 times. | (a) A real repeat penalty across years, not only per house per season. (b) Give the storyteller a "what has changed since you last acted" line, and older history as a summary, instead of the trimmed window (prompt pinned at ~1,600 tokens). (c) Give threats consequences that end feuds: an apology, a payment, a judgment. (d) Make non-hostile actions pay: alliances and feasts that warm feelings and win clients. | 1–2 sessions; maybe +5 min a night for a yearly history summary |
| 4 | **Life is frozen at the top.** Principals can't die of age, so the cap of 30 is full forever and promotions stopped in year 2. Betrothals never become weddings. The oldest principal is 86. | No new protagonists, no succession, no heirs. A year of real nights would make Corva's founders 400 years old. | Principals age and die like everyone else, with a death event, a succession of the house head, mourning beliefs, and a portrait for whoever rises. Betrothals turn into weddings after a season or two. | 1 session; the portrait painting is ~3 GPU min per promotion |
| 5 | **Out-of-world text leaks through three side doors.** Raw dreams are told verbatim (Yudhishthira, Ráma, the Peloponnese). "The year of our Lord 1456" appears in 10 chronicles. 105 dream fragments sit in the drive list as if they were drives. | Breaks the world's voice in the very places you read most: the Chronicle tab and the told dreams. Junk drives also steer the storyteller. | Add calendar and religious formulae ("our Lord", four-digit years, A.D.) to `anachronism.py`. Pass told dreams through the same retelling filter interpretations use, or at least strip proper names not in Corva's lexicon. Only accept a drive that matches the drive grammar, drop duplicates. Log every checker catch (ties and words), so the next audit can count them. | half a session; ~1 min a night |

### What will break or slow down as the world gets older

- **The state push.** All 6 MB of the state file is uploaded to the model repo after every season: four times a night, growing about 0.5 MB a year. At around 180 MB in a real year, that's about 0.7 GB a night through the proxy.
  - Fix: push once a night, and vacuum first.
  - Or: split the history (dreams, model calls, runtimes) into yearly files that are written once.
- **Publishing.** `publish.py` deletes every row in each `sandbox_*` table and re-inserts it every night. Dreams alone will be ~150,000 rows in a real year.
  - Fix: upsert only what changed, or publish only the latest N years of dreams with an archive.
- **Unindexed scans.**
  - `bios.facts` reads *every* public event to find a person's last five.
  - `chronicles` and `vital_signs` re-scan whole tables.
  - These are fine now (900 events) and slow at ~30,000.
  - Fix: add indexes on `events(year)`, and on beliefs by holder and subject; filter in SQL instead of in Python.
- **Duplicate names will multiply.** House naming styles honour grandparents from small name pools: Xanthos Marcellan has already been born twice to the same couple.
  - Fix: add a number or epithet ("the Younger"), and forbid a living sibling's name.
- **Measures that saturate.**
  - Loyalty is pinned at 1.0.
  - The symbol lexicon was exhausted in year 1, so "new symbols" will read 0 forever.
  - Traits hit their bounds: by year 10–12, 17 of 118 wealth changes landed at 0 or 1.
  - These need rescaling, or a growing lexicon of the world's own new symbols.
- **The memory and belief tables grow without forgetting.** Beliefs fade, but they are never pruned: 6,286 now, heading for ~200,000.
  - Fix: prune faded beliefs, or fold them into a summary belief.
- **The chroniclers' voices converging.** With one fixed prompt, the same opening phrase recurs year after year.
  - Fix: give each chronicler the opening of their own last year, and ask them not to repeat it.
- **No real cost risk on runtime.** It's flat at ~70 minutes, held there by the trimmed context (see #3). If the context is widened, as fix #3 suggests, check runtime against the 2-hour ceiling first.

*Re-run the numbers:* `python -m world.audit --now <state.db> --year1 <state.db> --sizes <sizes.json> --mornings <morning_runs.json>` (read-only).
