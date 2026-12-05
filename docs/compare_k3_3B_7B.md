# 3B vs 7B (4-bit): the full storyteller

*`world/v12/compare.py`, read-only. Only the storyteller's own acts. Labels come from the same prototypes for both (world/v12/labels.py), assigned afterward; v1.2's storyteller never saw a category.*

| | 3B | 7B (4-bit) |
|---|---:|---:|
| Storyteller acts | 207 | 215 |
| …that happened | 78 | 113 |
| Distinct acts (embedding groups) | 27 | 67 |
| Distinct per 100 acts | 13.0 | 31.2 |
| Spread of labels (bits) | 1.88 | 2.65 |
| Worst repeat: alike acts, one house at one target, 8 seasons | 2 | 2 |
| Hostile share | 57% | 34% |
| Labelled as threats | 0% | 6% |
| Deaths by violence | 0 | 0 |
| Minutes per season | 4.56 | 6.36 |
| …of which the models | 4.55 | 6.36 |

7B (4-bit): mean net hostility of an act 0.19; friendly acts 20%.
Effect mix (effects of acts that happened): 3B: [('learn', 76), ('relation', 53), ('transfer', 18), ('harm', 4), ('promise', 3), ('place', 1), ('move', 1)]; 7B (4-bit): [('relation', 78), ('learn', 50), ('transfer', 24), ('claim', 9), ('bond', 7), ('standing', 6), ('promise', 2), ('move', 1)].
Second tries after a refusal: 0 / 0; acts whose own effects were unusable and were read again by the extractor: 0 / 0; acts repaired (ids to names, outcomes cut): 0 / 0.

**Labels (afterward):**

- 3B: search 116, travel 48, investigate 13, peace 12, rumour 8, rite 8, marriage 1, guard 1
- 7B (4-bit): search 85, investigate 38, feast 22, travel 19, accuse 15, rite 14, threaten 12, guard 5, work 3, rumour 2

**Refused, and why:**

- 3B: [('similar act repeated', 84), ('the quarrel must move', 27), ('one inquiry a year', 18)]
- 7B (4-bit): [('similar act repeated', 51), ('one inquiry a year', 26), ('the quarrel must move', 21), ('truce in force', 4)]

**Worst repeat.** 3B: "Lucan Valerius demands to know if House Theren took the northern road during the Flight and if Soren of the Harbor was involved in the disappearance of Livia Co". 7B (4-bit): "Marius Corvane and Decimus Corvane confront Corin Theren at the harbor, demanding answers about the Flight and any involvement of the Theren family. They challe".

**A sample of 3B's acts, verbatim:**

- Marius Corvane, head of House Corvane, gathers his kin and clients to discuss the Flight and its implications, particularly focusing on the disappearance of Livia Corvane and Soren of the Harbor durin
- Quintus Severin confronts the Theren kin, asking about the northern road and the involvement of House Theren in the Flight, seeking to gather evidence and expose their role.
- Ismene ponders the old score with House Theren and decides to gather information about Livia and Soren's departure from Corva during the autumn festival, hoping to expose Theren's involvement in the F
- Quintus Severin confronts the Theren kin, demanding to know if they took the northern road during the Flight and if Livia Corvane and Soren of the Harbor were involved in their disappearance at the au
- Rufus Cassian confronts Aldric Marcellan at the marketplace, demanding answers about the recent disputes and the actions of House Severin in the harbour quarries, hoping to gain leverage for the upcom
- Lucan Valerius demands to know if House Theren took the northern road during the Flight and if Soren of the Harbor was involved in the disappearance of Livia Corvane and Soren of the Harbor at the aut
- Lucan Valerius demands to know if House Theren took the northern road during the Flight and if Soren of the Harbor was involved in the disappearance of Livia Corvane and Soren of the Harbor at the aut
- Rufus Cassian confronts Aldric Marcellan at the marketplace, demanding answers about the recent disputes and the actions of House Severin in the harbour quarries, hoping to gain leverage for the upcom
- Theodric Aurelian sends a letter to the Watch of the Olive Thorn, requesting information on the movements of Livia Corvane and Soren of the Harbor during the autumn festival, hoping to gather evidence
- Marius Corvane gathers his kin and clients to discuss the Flight and its implications, focusing on the disappearance of Livia Corvane and Soren of the Harbor during the autumn festival, and plans to c
- Silvan Solenne sends a letter to the Watch of the Olive Thorn, requesting information on any suspicious activity around the disappearance of Livia Corvane and Soren of the Harbor at the autumn festiva
- Theodric Aurelian confronts the head of House Theren, Galen Theren, demanding to know if they took the northern road during the Flight and if Livia Corvane and Soren of the Harbor were involved in the

**A sample of 7B (4-bit)'s acts, verbatim:**

- Marius Corvane demands an audience with the council to discuss the disappearance of Livia and Soren, and to question the Theren family's involvement
- Aldric Severin and Quintus Severin gather a group of trusted clients to search the festival grounds for any clues or witnesses to the Flight, and to question members of House Theren who attended the f
- House Aurelian sends a ship to the northern isles to inquire about Livia and Soren, seeking the sea's favor and the temple's blessing for guidance, and to gather evidence of House Theren's involvement
- House Marcellan sends a fleet of ships to search for Livia and Soren, offering a substantial reward to any who bring them back to Corva, and demands that the other houses respect Marcellan's hereditar
- House Marcellan sends a fleet of ships to search for Livia and Soren, offering a substantial reward to any who bring them back to Corva, and demands that the other houses respect Marcellan's hereditar
- House Aurelian sends a ship to the northern isles to inquire about Livia and Soren, seeking the sea's favor and the temple's blessing for guidance, and to gather evidence of House Theren's involvement
- Marius Corvane and Decimus Corvane lead a delegation to the autumn festival to confront House Theren and demand answers about the Flight, while also seeking to gather intelligence on the movements of 
- House Solenne sends a delegation to the autumn festival, demanding that Corvane provide evidence of their involvement in the Flight, or face the consequences of a broken truce.
- House Solenne's delegation to the autumn festival demands that Corvane provide evidence of their involvement in the Flight, and if refused, they will challenge Corvane to a trial by combat to settle t
- House Solenne's representatives attend the spring festival and challenge House Corvane to a public debate on the Flight, demanding they either provide evidence of their involvement or face the consequ
- House Severin convenes a meeting of trusted clients and elders in the market hall to hear testimonies from festival-goers and merchants about the Flight, and to discuss the evidence against House Ther
- Galen Theren and his trusted clients demand that House Aurelian provide evidence of their involvement in the Flight, or face the consequences of a broken truce. They gather at the harbor to confront t
