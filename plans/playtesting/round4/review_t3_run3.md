# Review run 3 (seed 1212, farmlands, Chieftain, default difficulty), played to day 244 (Y21 d4)

## 1. Story
Third pass with the run-2 opening (mining/weapons/bows research, coal pit, bowyer, two brick-for-research trades) plus Productivity Incentives early. A day-1 mistake cost me: I advanced 12 days unattended and food and coal hit 0 in year 1. Later I put the food surplus into 4 libraries (research 6-7/day) and kept long-bow soldiers at the population cap. A fire, a bandit raid and a very poor harvest in years 15-17 cut the population from 36 to 29, so GDP did not grow. Stable, boring and unthreatened; never in danger of rebellion, but also no real growth.

## 2. Potential bugs, issues, exploits
- Seed 1212, Y15 winter: after a bandit raid (I won the battle) and a fire, population fell 36 -> 31, and soldiers "handed in their weapons (2 iron spears), as there were more soldiers than people". The fire cut the hunting cabin from size 3 to 1 and 3 workers lost their jobs. Two events in a row remove 5 people (14%) with no way to prevent it; there is no message that says what the fire destroyed, only "workers lost their jobs".
- Neighbour trade (new detail): at Y7 day 1 the 100-research deal was "cancelled: Village 2 judged it again before the delivery, and no longer wants it. Village 2 can't give 100 research a year, only 75". I could then propose 14 bricks for 70 research. So the neighbour's research supply shrinks over time and you must re-propose.
- Weapons soldiers in excess of the population are disarmed automatically: fine, but the weapons are returned to a stock that is capped at 50 (not checked whether lost).
- Army "strength" counts bows fully in skirmish; battles auto-resolved by my script all won (4 raids), so no new data.
- Automatic checks: [error] day 26, shares of goods: wood for bowyer is 2.48 left over, expected nothing, as they did not get everything. They want 0.34, and there is 2.48 for them. (Same kind as the kiln/stonecutter error from run 1, now with the bowyer.) Also the known "Unlock bog iron pit" text.

## 3. Difficult, unclear or annoying
- `advance 3` can run through 12 days of a resource crash if I chain commands: the game stops only at seasons/events, not when food or coal reach 0. A "stock runs out in N days" warning in the top bar exists only for gold. I lost the first winter's happiness this way (support 0.01).
- Buying food and coal from the market with 80 gold drained the treasury to 0 in 5 days (-12/day).
- Commands are slow late in the game (30-60 s each); 12 days of play per command batch takes about 2 minutes.
- Labour time again: with one construction worker, labour income is 0.9/day; a new library costs 50.

## 4. Things that should have been clear from the start
As before, plus: the neighbour's research supply shrinks every year and is not unlimited, so research trades are a start boost only.

## 5. Things better left to discover
As before: long bows, bows at pop cap; coal pit; brick trades.

## 6. Suggestions
- As before, plus a "stock runs out in N days" warning for food and coal.
- Soldiers should not be removed by a population loss without a message that says which weapons went back.
- A fire message with the lost building sizes.

## 7. Mistakes and a second run
What I did differently:
- vs run 1: the whole mining/weapon/bow/coal-pit line on day 1, trades, never sold stone/bricks, never disarmed.
- vs run 2: Productivity Incentives bought early (day 3), 4 libraries instead of 3, wood not wasted (sold as overflow for gold), more careful with blight (always "wait it out", never destroyed fields), fewer farm workers (food from hunting at size 3), and the hunting cabins rebuilt after the fire.
My numbers (approximate from my own status; the official measures will differ):
- Day 60: army about 55 (run 2: 73), research stock 188 (run 2: about 150 earned).
- Day 120: army 91, research stock 530.
- Day 180: army 127 -> 132 peak, research stock 915.
- Day 240: army 119 (run 2: 130), research stock about 1290 (run 2: 685).
- So research is about 2x run 2 (libraries and the trade deals), the army is slightly lower (fire/raid population loss), and GDP is probably similar or a little lower because the population fell to 29.
How the measures influenced me: I saw that run 2 had the best GDP at every day thanks to the day-1 coal pit and the mining line, so I copied it; I saw my own research was the lowest at day 60 in run 2 (7), so I kept the brick trades going longer and built libraries earlier. I did not try for GDP beyond that, because nothing in the game makes it grow except more workers on high-value goods.
What I still got wrong: advanced unattended in year 1; overspent gold on food (twice); put 6-8 people in libraries (research is not in GDP, so it cost GDP and food); fell to 29 people by not guarding against fire (no building protects) and poor harvests; never tried a tavern, brewery or brick houses; left wood at 200 (capped) and coal at 150 unused for 10 years.

## 8. Automatic checks
[error] day 26, shares of goods: wood for bowyer is 2.48 left over, expected nothing (new building in that error, same cause as before); [text] "Unlock bog iron pit" (known).

## 9. Numbers (day 244, Y21 d4)
Population 29, happiness 0.35, health 0.83 (target 0.868), treasury 158.96 (+3.2/day), popular support 0.11, army strength 118.9 (29 soldiers, all long bows), research stock 1290. Settlement not lost.
