# Job priority experiment

2026-12-17. Tests the question in [design.md](design.md): is the odd ×0.1 in `calculateBuildingJobPriority` a bug, or was it helping by accident?

## Result

**Don't swap the ×0.1. It looks backwards, but it helps by accident, and swapping it makes villages do clearly worse.** It isn't about the peat bog, though: it mostly stops the auto-assign from putting people in weapon workshops, bowyers and breweries while the village is short of food.

Fixing the misspelled storage property helps big late villages a lot, but makes small late ones collapse. So neither change is a safe fix by itself. I'd leave the formula alone for now and replace it after the resource rework.

## What the formula does now

Each building gets a score. New workers go to the highest score, and workers are taken from the lowest.

1. `-i/20`: a penalty for being further down the building list
2. `+ filled/total jobs`: prefer buildings that are already staffed
3. `- stock/population`: prefer goods we have little of. This was meant to be the much gentler `0.2 × stock/storageMultiplier`, but the code reads `storageSizeMultiplier`, which doesn't exist. Ten food per person therefore costs a farm 10 points, which outweighs everything else
4. `+0.3` for goods the people consume, then ×1.5 if the score is positive or ×0.66 if negative
5. `×0.1` if "input demand satisfied" is anything but exactly 0

Two details of step 5 matter:

- Buildings without inputs count as satisfied, so they always get ×0.1. An **empty** building with inputs has no demand, which is stored as 0% satisfied, so it doesn't.
- Most scores are negative, and ×0.1 makes a negative score *better*.

Together: nearly everything is pulled up towards 0, except processing buildings that have no workers yet. Those stay far down and rarely get their first worker. Swapping the ×0.1 does the opposite and puts them first.

## Results

Same villages, same seeds, different formula; 6 years each. "Auto" is the game's auto-assign box and nothing else. "Player" adds a simple scripted player who builds and researches. Averages of 270 games per cell. Population, food and coal are averaged over the 6 years; food and coal are the share of what people want.

| | Current | Swapped | Storage fixed | Look-ahead + storage fixed |
|---|---|---|---|---|
| Population, auto | 61.9 | **50.0** | 69.0 | 68.1 |
| Population, player | 59.9 | **47.3** | 68.2 | 68.1 |
| Health, auto | 0.65 | 0.57 | 0.70 | 0.65 |
| Happiness, auto | 0.35 | 0.32 | 0.36 | 0.34 |
| Food, auto | 0.46 | 0.49 | 0.61 | 0.65 |
| Coal, auto | 0.45 | 0.42 | 0.46 | 0.40 |
| Had a rebellion, auto | 56% | 73% | 53% | 55% |
| Workers without inputs, auto | 9.9 | 4.5 | 2.6 | 3.0 |
| Treasury at the end, auto | 141 | 59 | 22 | 25 |

"Look-ahead" lowers the score if there aren't enough inputs left for one more worker. Dropping the input factor completely does about the same as swapping it.

Paired difference in population with the current formula, over 45 village setups (auto mode):

| | Mean | SD between setups | Better / worse setups |
|---|---|---|---|
| Swapped | -11.9 | 17.1 | 6 / 30 |
| Storage fixed | +7.1 | 19.7 | 18 / 17 |
| Look-ahead + storage fixed | +6.2 | 16.8 | 16 / 23 |

The averages hide that it depends almost entirely on the village (auto mode, average population):

| Start | Current | Swapped | Storage fixed |
|---|---|---|---|
| Early, 25 people | 17.7 | 19.8 | 16.3 |
| Early, 37 or 45 | no real difference | | |
| Middle, 40 | 41.4 | 41.3 | 41.4 |
| Middle, 80 | 77.0 | 74.4 | 77.0 |
| Middle, 120 | 115 | **84** | 117 |
| Late, 60 | 60.9 | 59.9 | **53.3** |
| Late, 100 | 91 | **52** | 101 |
| Late, 140 | 82 | **47** | **143** |

Terrain matters much less than size and stage: the pattern is the same on all five.

- **Why swapping is worse:** in middle Marshlands villages, weapon makers go from 0 to 4 workers and bowyers from 0 to 2, while farms drop from 35 to 27.
- **Why the storage fix helps:** in late villages, food in the barn no longer scares workers off the farms. Farmers go from about 20 to 72.
- **Why it also hurts:** late villages of 60 all end up in rebellion (13% with the current formula). On every terrain, the lumberjacks nearly disappear (from about 5 to 0.6), and from year 4 there is no coal at all. The formula never sees that coal needs wood.
- **The treasury drops** with the storage fix, because late villages currently overproduce goods and sell the overflow while people go hungry.

## The peat bog

You had a point about the effect, but not about the cause.

- It wasn't designed for it: the formula is from 2022-07-18, and the peat bog was added on 2022-08-01.
- In middle Marshlands villages the bog does get more workers with the current formula: 5.7, against 3.3 swapped. But the kiln isn't losing them (10.0 against 9.5). They come from the workshops.
- Only with a lot of coal in stock (about 2 per person or more) does the current formula pick the bog over the kiln. When staffing a new village with 4 coal per person, it puts 0 in the kiln and 6 in the bog. All other versions fill the kiln first.
- Mountains behave the same way with the coal mine.

## What I'd do

**Decided (Vincent, 2026-12-17): none of this for now.** Auto-assign was mostly a debugging feature, and the settlement AI will replace it at some point. The points below may still be useful for that AI.

1. Leave the formula as it is until the resource rework is done, then rerun this.
2. Then write a new one rather than patching this one. It should score what *one more worker* would add, measure stock in days of use, and pass a shortage of coal on to wood, as the settlement AI already does.
3. Let auto-assign move people who already have a job. It only places new people and removes surplus ones, so early choices stick. When everyone was reassigned each season, the versions were much closer: on average within about 3 people of the current formula.

I'm very sure that the plain swap is worse, and fairly sure about the reason. I'm confident that the storage fix helps large late villages and hurts small ones, but less sure how it would turn out with a real player.

## Also found: auto-assign can freeze the game

`adjustJobs()` can loop forever. Near starvation, hiring or firing someone changes the population, so it flips between one worker too many and one too few. It happened with every version, including 3 of 90 games with the current one, but only when everyone was reassigned from scratch, which the game never does. The 540 auto and player games with the current formula were all fine. Fixed since, with a limit on the number of hires.

## Limits

- Every early village rebelled, whichever formula was used. Nobody adjusts rations or trades here, so this says little about a well-played early game.
- After a rebellion the game continues under the new leader, so averages include those years.
- The scripted player is crude, and the late villages have far more buildings than a real player might.
- The 45 setups aren't independent (terrains behave alike), so don't read the SDs as a proper significance test. The consistency across setups is the better evidence.
- The reassign test used 2 seeds, and left out 14 of 90 comparisons where some version never finished.
- The resource rework will change these numbers. How to rerun: "Job priority experiment" in `dark_ages/src/game_logic/settlement/knowledge.md`.
