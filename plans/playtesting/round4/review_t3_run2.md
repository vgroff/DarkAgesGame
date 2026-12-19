# Review run 2 (seed 1212, farmlands, Chieftain, default difficulty), played to day 247 (Y21 d7)

## 1. Story
Same village, but this time I used what I had learned. On day 1 I researched the mining line (Quarrying, Stonecutting, Surface Mining), Stone Weaponry and Bowyery, built a coal pit, a stonecutter and a weapon maker, and made the two brick-for-research deals with the neighbour. By day 55 I had 72 army strength with long bows. I never hit 0 gold or a food crash except one very poor harvest in Y9 (food 0, fixed by moving workers). Population stayed 36-38. Later I put the surplus into 3 libraries (research 7/day). Steadier and calmer than run 1, still no real growth in GDP.

## 2. Potential bugs, issues, exploits
- Trade: both research deals need me to "make" bricks; `trade` is refused until a stonecutter exists ("You don't make stone bricks"). Fine, but the same message appears with 100 bricks in stock, which is confusing.
- Trade deals vanish silently: the 18-brick/100-research deal ended at Y5 day 1 (I ran out of bricks, as in run 1), and `trade 8 "stone bricks" for 40 research` at Y8 gave "Village 2 can't give 40 research a year, only 0". The neighbour's research supply dies out within about 6 years, so a research trade is a one-off boost (about 150-200 research a year for 4 years), not a long-term income. Seed 1212, Y1 day 4: both `trade` lines accepted.
- A third trade line was accepted at Y5 (`trade 5 "stone bricks" for 25 research`) after deal 2 had been cancelled; this is as intended, just notable that cancelled deals free the slot silently.
- Crop blight: "destroy fields" removed 1 farm size each time (5 times). I forgot to rebuild twice and the farm shrank to size 2 (Y17), food went to -11/day, 6 people unemployed. The size loss is permanent; choosing "wait it out" would have been better with a 250 food stock. Destroy is only cheap if you remember to rebuild (as run 1).
- Labour time: dropping the construction crew to 0 stops all building within ~5 years (needed 10 labour for a library at Y8, Y15). Not shown anywhere as a warning (same as run 1).
- Bandit raid at Y10 against army 109: I won, but 2 soldiers died and population went 37 -> 35; the "you win" screen says nothing about people lost.
- Army page strength vs battle: skirmish round showed "your bow 134.3 vs enemy 3.4": here the bows count fully, because I did the skirmish first. In run 1 I used "move in" first and my archers "held their fire". So the move choice matters a lot for bow armies; not documented (options battle only says 20% effectiveness).
- Automatic checks: nothing new (only the known "Unlock bog iron pit").

## 3. Difficult, unclear or annoying
- Same start trap as run 1: full rations drain food -15, coal -22 a day; I needed rations 0.75/0.7 and selling iron/stone to survive the first 10 days.
- Blizzard (Y9) raised coal demand to 2.5x with no warning; coal ration had to be cut to 0.25 for 3 days.
- Replay gets slow (about 30 s per command by year 15), so `advance` of 12 days takes minutes.
- Soldiers at 100% of the population make the army page number meaningless as a goal: it is capped, then only weapon quality counts.

## 4. Things that should have been clear from the start
- (as in run 1) Happiness and health barely change productivity, so rations 0.6/0.4-0.55 are enough.
- Without upgrading the mud huts, support is only 0.01-0.1 at rations 0.7; the Wooden Huts upgrade (+0.15 happiness) is needed first.
- Coal pit gives 4.3/worker and a second size gives 8 jobs; 7 workers gave 31 coal, more than needed.
- The neighbour's research supply to trade for is limited and runs out.

## 5. Things better left to discover
- Long bow soldiers (4.0 each, 5 bows) are the strongest use of the cheap bowyer; bows cap at 50 in store, so use them often.

## 6. Suggestions
- Warn when a research trade partner has 0 left; explain on the trade screen why it cannot offer more.
- Show a "what the army is worth" figure in battle for each opening move.
- Show which building size is lost in a blight and offer an automatic rebuild.
- Show a clear casualty line in the battle summary and the population change.
- Give the player a real income from a surplus (150-250 food, 200 wood and 160 coal stocks sat unused at the end).

## 7. Mistakes and a second run
What I did differently from run 1: (a) researched and built the mining, weapon and bow line on day 1; (b) kept the 100 bricks for two trade deals (about 150 research a year); (c) rations 0.65/0.55 from the start instead of 0.6/0.4 after a crash; (d) built the coal pit on day 1 so the kilns never cost wood; (e) armed long bows from year 3; (f) kept 4 people on construction after year 8 so I could build; (g) never disarmed (no lost weapons).
Did it work? Numbers (run 1 -> run 2, approximate from my own status; the official measures will differ):
- Day 60: army 6 -> about 73; research stock 87 earned -> about 300 earned (2 deals + library).
- Day 120: army 15 -> 109; population 35 vs 37.
- Day 180: army 50 -> 130; research earned 310 (run 1) vs about 650 (run 2).
- Day 240: army 89 -> 128; research earned 519 (run 1) vs about 1000+ (run 2: 685 in stock at day 247 plus 400+ spent). GDP per day looked the same (about 33): the same people do the same jobs, so I do not think I raised GDP.
What I took from the others: from t2 (lost by rebellion after fires and famine) I kept a gold buffer (but at 0 only for 5 years), a wood reserve (never below 20 and 190 at the end), and soldiers early; from t1 I used the army-first idea (they reached 87). What I still got wrong: sold the starting stone again (needed it for bricks, so I had to quarry later, and the trade died anyway); did not rebuild the farm after blight twice; left food stocks at 250 (wasteful) instead of moving more people to research or raising happiness; no long-term GDP plan (no tavern, brewery, brick houses, no extra hunting). Next time: do the mining/weapon line even earlier, skip the stonecutter/quarry detour after the neighbour's supply is gone, and spend the food surplus on a bigger library staff from year 5.

## 8. Automatic checks
Nothing new. Only the known "Unlock bog iron pit is no effect" (day 0 of run2). The day-36 wood share error from run 1 did not appear.

## 9. Numbers (day 247, Y21 d7, from status)
Population 36, happiness 0.40, health 0.94, treasury 58.35 (0 change), popular support 0.19, army strength 127.9 (36 soldiers), research stock 685 (+7.2/day), food 231, coal 111, wood 199. Settlement not lost.
