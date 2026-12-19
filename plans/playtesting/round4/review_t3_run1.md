# Review run 1 (seed 1212, farmlands, The Chieftain, intended difficulty) - played to day 254

## 1. Story
Started with 37 people and a food/coal drain of -15/-22 a day at full rations. I spent the 1000 starting research on huts/plough/axes/kilns/admin, sold the stone, brick and iron stock to buy food and coal, and hit 0 gold in year 3 (my own mistake: buy/sell add up). I then settled on 0.6 food / 0.4 coal rations, which cost almost nothing, and found the real lever: soldiers are free, and stone weapons and bows cost almost no labour. Army went 0 -> 89. Coal pit replaced kilns. Population stayed 32-37, GDP and research stayed flat. Survived, not thriving; fun early, grindy later.

## 2. Potential bugs, issues, exploits
- Disarming loses weapons. Day 213: I did `disarm war bows 14`, `disarm short bows 15` to re-equip. Storage for bows is 50, so ~38 + 15 bows were "sold as overflow / lost" (messages day 10 Y18; the check also flagged it). Disarm should not destroy goods, or `disarm` should warn first. The tooltip promised the bows back.
- Bow soldiers hardly count in battle: army strength 61 (14 war bows) but the melee round said "attack: yours 17.3 vs enemy 9.8" with "Your archers hold their fire". Strength shown on the army page is not what the battle uses; with a bow-heavy army the number is misleading.
- Armed bow soldiers are not blocked by the 35-soldier cap in any useful way: soldiers cost nothing and keep jobs, so max army = population. (Known: soldiers cost nothing.) New: weapons cost almost nothing too (stone weapon 0.17 stone/worker/day; bow 0.17 wood), so army strength is nearly free GDP-independent score.
- Crop blight came 6 times in 20 years (every year, nearly); "destroy fields" removes 1 farm size and the workers lose their jobs (17 -> 14) and have to be re-assigned by hand every time; rebuilding costs 5 wood. (Known: destroy is cheap.) New: the lost workers are not auto-reassigned.
- Trade: neighbour's offer shrank over time (could give 50 research at day 36, 25 at year 13, 0 at year 17), and the agreement cancels silently if I miss one delivery ("could not deliver 18 stone bricks"). Seed 1212, day 1-12 Y1: `trade 10 "stone bricks" for 50 research` accepted, `trade 18 "stone bricks" for 100 research` accepted, then cancelled at Y3 day 1 after I sold the bricks.
- `trade ... for 100 coal` etc. gives "Village 2 can't give X, only 0" - fine, but the neighbour never offers food, so trade is not a way out of a food shortage.
- Pestilence "severe" (Y21): health target 0.076, population fell 34 -> 32 within ~8 days even with the 50%-shorter quarantine option. Choice with -30% productivity still cost 2 people.

## 3. Difficult, unclear or annoying
- Start: the default state drains food -15/day, coal -22/day and gold is 10. A new player needs to know within the first days that rations 0.6 give support 0.03 and 0.8 gives 0.3.
- There is no gold income at all: no taxes, only selling goods. Treasury sat at 0 for 15+ years. Buying with 0 gold still "works" but gets cut ("Part of the purchases that the gold can pay: 0.09").
- `buy/sell` add instead of set: I doubled my coal purchase by accident ("0.2" became 0.497). (Known.)
- Workers must be moved by hand after every event; "unemployed" appears as a warning often.
- Labour time ran out around year 20 because I took everyone off the construction site; the build button then fails with "need 24.5 more labour time". It is not obvious that labour time is a consumed resource that needs workers.
- Event spam: wolves, rats, blight, dry hunting, pestilence, each needing `choose`/`read`.

## 4. Things that should have been clear from the start
- Happiness and health barely change productivity (their S-curve midpoints are 0.15 and 0.2): low rations cost almost nothing as long as popular support stays above 0.
- Extensive noble privileges: +0.6 legitimacy but -10% productivity; dropping one privilege gives support -0.14 for +2.5% productivity.
- Soldiers cannot exceed the population.
- Coal pit (Surface Mining, 150) makes 4.3 coal/worker vs 2.9 for a kiln that also burns wood: a clear upgrade that is only visible in the research text if you read "Unlock coal pit".
- Pop growth is ~0.05%/day and any health dip (pestilence, wolf attack) makes it negative.

## 5. Things better left to discover
- Stone Weaponry + Bowyery make a free army; war/long bows scale per soldier (short 1.2, war 2.5, long 4.0).
- Brick trade for research with the neighbour.
- That productivity multipliers are tiny compared to the loop of food/coal for ~60% of the people.

## 6. Suggestions
- Warn on `disarm` when the weapons will not fit in storage.
- Show "battle strength" next to army strength, split into skirmish (bows) and melee.
- Give some gold income or a way to turn the surplus (food >100, wood >150 stockpiled) into gold or research; at the end I had 150 wood and 140 food unused.
- Crop blight: keep the workers on the lost farm size as unemployed, but auto-reassign them.
- Make the neighbour trade offer stable or tell the player why it shrank.
- A pre-set "survival" ration advice in the tutorial (food 0.6, coal 0.4).

## 7. Mistakes and a second run
Mistakes: (1) selling stone/brick/iron stock for food and coal instead of keeping bricks for the research trade; (2) overbuying coal (0.497/day) and hitting 0 gold; (3) stonecutter chain for bricks was a loss (0.88 brick per 1.76 stone + 1.76 wood); (4) took 3 years to find that rations 0.6/0.4 are enough; (5) disarming bows (lost ~50); (6) emptied the construction site.
Second run: set rations 0.6/0.4 on day 1; research Surface Mining and Stone Weaponry and Bowyery early and build coal pit, weapon maker and bowyer by year 2; arm everyone with bows from the start; keep 100 starting bricks for the 2 yearly brick-research trades (about 28 bricks a year for ~150 research); never sell the stock; put surplus workers into libraries; keep a farm size spare for blight; never disarm.

## 8. Automatic checks (new findings)
- [error] day 36, shares of goods: wood for charcoal kiln and stonecutter's workshop is 0.52 left over, expected nothing, as they did not get everything. They want 6.44, and there is 5.61 for them.
- [text] day 162: "Unlock bog iron pit" is no effect, as there is no such building here (known: unlocks a building that is not here).
- [text] day 213: promised cost: change of bows by "disarm war bows 14" is 3.66, expected 42 ("The storage is full, so the rest is lost"); same for "disarm short bows 15" is 0, expected 15.
- Several "population changed first" warnings on days 15, 16, 213, 251 (known).

## 9. Numbers (day 254, Spring Y22)
Population 32 (start 37, peak 38), happiness 0.29 (target 0.287), health 0.47 (target 0.819, recovering from a severe pestilence), treasury 33.1 (+3/day), popular support 0.09. Army strength 86.7 (32 soldiers: 14 war bows, 10 long bows, 8 short bows/iron spears). Research stock 343. Settlement not lost.
