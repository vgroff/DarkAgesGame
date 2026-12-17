# How good is the settlement AI?

17 December 2026, on the rules after the resource rework (allocation in one pass). The AI is `src/ai/jobAllocator.js`, with the hand-set parameters in `aiParams.js`. Nothing here was retrained.

## Main result

**The AI now beats the in-game auto-assign everywhere, but is still about a third of the way short of the best allocations a slow search finds.** On the `balanced` reward, averaged over the 12 training scenarios:

| | Day 0 | Average over 24 days (2 years), reassigning daily | Settlements lost in 24 days |
|---|---|---|---|
| In-game auto-assign | -0.004 | -0.034 | 12 of 36 games (all "none" scenarios, in the first winter) |
| Old AI (before this cleanup) | 0.120 | 0.095 | 3 of 36 |
| New AI | 0.235 | 0.270 | 0 of 36 |
| Best allocation found, held all along | 0.347 | 0.345 | 0 of 36 |

- The remaining gap is mostly **parameters, not the algorithm**: a short training run (12 minutes, not kept) raised it from 0.235 to 0.342 on day 0, and from 0.266 to 0.332 over 24 days, on the same 12 scenarios it was trained on (see "How much could training close?"). The best allocations staff the apothecary (3-5) and church (1-2), and don't staff the construction site, extra quarries, iron mines and breweries that the hand-set parameters ask for.
- **Day 0 is a good stand-in for 2 years** for allocations that are held: the ranking of the approaches is the same, and a search that scores whole 24-day games found at most +0.014 over the day-0 best. Where day 0 misleads is described below.
- The AI is cheap enough for the game: 0.1 ms to plan, under 1 ms (median) to plan and apply, and it moves about 3% of the workers a day.

## Method

- **AI**: `allocateJobs()` with `DEFAULT_AI_PARAMS`. **Auto**: the allocation the scenario starts with, which is the game's `adjustJobs()`; "in game" leaves its automatic reassignment on. **Best found**: local search (`localSearch.js`). It moves 1 or 3 workers from one building to another, or swaps, while the reward improves, starting from the AI, from auto and from 2 random allocations. Separately for each reward.
- **Day 0**: jobs are changed while health and happiness are held at their maximum, and then let go (`fromHealthyStart()`, see "Noise" for why). Every result is re-scored in a fresh game.
- **Over time**: 24 days (2 years, so 2 winters), events banned apart from the harvest, 3 seeds. Score = the reward averaged over the days. A lost settlement (rebellion) keeps its last score for the remaining days.
- All 12 training scenarios: 4 terrains × no, basic and advanced research (40, 60 and 80 people). They have all kinds of buildings, nothing in stock, no market activity.
- Run with `npm run ai:ceiling -- --random-starts 2 --search-over-time` (45 minutes, one process, about 250 MB).

## Day 0, per reward (average of 12 scenarios)

| Reward | Auto | AI | Best found | Gap AI to best |
|---|---|---|---|---|
| balanced | -0.004 | 0.235 | 0.347 | 0.112 |
| survivalist | 0.141 | 0.330 | 0.575 | 0.245 |
| expansionist | 0.062 | 0.184 | 0.267 | 0.083 |
| warlord | 0.012 | 0.162 | 0.276 | 0.113 |

The AI has one set of parameters for all rewards, so it doesn't change with the reward: the gap is largest for `survivalist`, which weighs health most.

`balanced` per scenario:

| Scenario | Auto | AI | Best | Gap |
|---|---|---|---|---|
| Farmlands none | -0.356 | -0.019 | 0.284 | 0.304 |
| Farmlands basic | 0.185 | 0.260 | 0.321 | 0.061 |
| Farmlands advanced | 0.241 | 0.292 | 0.349 | 0.057 |
| Woodlands none | -0.430 | 0.262 | 0.331 | 0.069 |
| Woodlands basic | 0.143 | 0.288 | 0.369 | 0.081 |
| Woodlands advanced | 0.223 | 0.307 | 0.403 | 0.096 |
| Marshlands none | -0.406 | 0.058 | 0.318 | 0.260 |
| Marshlands basic | 0.167 | 0.262 | 0.343 | 0.082 |
| Marshlands advanced | 0.231 | 0.297 | 0.385 | 0.088 |
| Mountains none | -0.430 | 0.239 | 0.329 | 0.090 |
| Mountains basic | 0.152 | 0.271 | 0.347 | 0.076 |
| Mountains advanced | 0.227 | 0.302 | 0.389 | 0.087 |

What the best allocation does differently, e.g. Farmlands none (40 people):

| | Farm | Hunters | Kiln | Lumberjack | Apothecary | Church | Construction | Iron mine | Other |
|---|---|---|---|---|---|---|---|---|---|
| AI | 4 | 9 | 7 | 11 | 1 | 0 | 2 | 2 | 4 |
| Best | 5 | 9 | 9 | 9 | 3 | 1 | 0 | 0 | 4 |

## Over 24 days (average of 12 scenarios × 3 seeds)

| Approach | balanced | survivalist | expansionist | warlord | Health | Lost |
|---|---|---|---|---|---|---|
| Auto, in game | -0.034 | 0.112 | 0.047 | -0.008 | 0.67 | 33% |
| AI, held | 0.240 | 0.323 | 0.184 | 0.163 | 0.77 | 0% |
| AI, every day | 0.270 | 0.346 | 0.192 | 0.182 | 0.77 | 0% |
| Best for balanced (day 0), held | 0.344 | 0.543 | 0.258 | 0.264 | 1.21 | 0% |
| Best found over 24 days, held | 0.345 | 0.547 | 0.259 | 0.266 | 1.22 | 0% |

**Does the ranking change compared with day 0?** No. Auto < AI < best, for every reward, with nearly the same numbers. Per scenario, the held best allocations score within 0.005 of their day-0 value, except where the 24-day search improved them (Farmlands advanced: 0.345 → 0.359).

**Where day 0 misleads most:**

1. **The starvation trap, in the "none" scenarios.** Healthy people make more food and coal, which keeps them healthy, so one allocation can end up healthy or starving depending on where it came from. In Farmlands none the AI scores -0.019 on day 0 and 0.014 when held, but 0.193 when it reassigns every day; Marshlands none: 0.058 / 0.103 / 0.236. Day 0 can't see that a daily AI climbs out of it. (Earlier measurement, old rules: the same allocation in Marshlands none scored -0.30 or -1.39 depending only on the order in which jobs were set. `fromHealthyStart()` removes that from all day-0 scores.)
2. **Winter.** Auto loses all 4 "none" settlements on day 10-12, in the first winter. On day 0 it is already the worst there, but day 0 doesn't say it is fatal.
3. **Health above 1.** The best allocations reach health 1.2-1.3, the AI 0.77. The rewards count that only partly (support saturates), so day 0 and 24 days agree, but a reward that valued health or growth more over time would widen the gap.

## Noise and state between evaluations

- The searches score thousands of allocations in one game. Re-scoring the best of each in a fresh game gave the same number to 3 decimals in 46 of 48 cases (12 scenarios × 4 rewards); in Farmlands advanced the search's own score was 0.010-0.011 higher than the fresh game's. So the game state is restored well, but not perfectly, in the largest scenario. All tables use the fresh-game numbers.
- **The starvation trap is much stronger on day 0 since the rework.** Setting the AI's allocation building by building, without the healthy start, gives about -1.3 in all 12 scenarios instead of 0.235 on average (on the old rules this happened in 1 of 12). The best allocations don't fall in, except in Farmlands none. The AI's own `allocateJobs()`, which moves one person at a time from the starting allocation, falls in only in Mountains none (-1.40), and all 12 recover after the first tick: on day 1 to 12 they score 0.23-0.32. So it is a day-0 effect, the same one as open question 1 (rations tried out on day 1), and a starting stock of a day of food and coal should remove it.
- Searches from different starts end within 0.01-0.04 of each other (e.g. survivalist, Farmlands advanced: 0.553 to 0.599 on the old rules), so "best found" is a lower bound on the true best, not the optimum. Searching with pairs of moves added only +0.0025 in one scenario, at 4 minutes per scenario, so it was dropped.
- The 3 seeds of a 24-day game differ only in random things like the harvest. The largest spread between seeds of one approach in one scenario was 0.027 (auto, Mountains basic); averaged over 36 games that is well below the differences in the tables.

## How much could training close?

A short run, `npm run ai:train -- --generations 30 --population 20 --workers 2 --random-seed 1` (12 minutes, about 475 MB). Its parameters were not kept: retraining waits until the rules settle.

| | Default parameters | After 30 generations | Best found |
|---|---|---|---|
| Day 0 balanced | 0.235 | 0.342 | 0.347 |
| Day 0 survivalist | 0.330 | 0.541 | 0.575 |
| Day 0 expansionist | 0.184 | 0.253 | 0.267 |
| Day 0 warlord | 0.162 | 0.262 | 0.276 |
| 24 days, reassigning daily, balanced (seed 1) | 0.266 | 0.332 | 0.345 (held) |
| Health over 24 days | 0.78 | 1.18 | 1.21 |

Trained for `balanced` only, yet the other rewards improved almost as much: they all want the same healthy village at the moment. These are the scenarios it was trained on, so this overstates how well it does elsewhere; a held-out set of scenarios would be needed to say more.

## Easy wins

Done, each in its own commit (numbers: `balanced`, average of 12 scenarios):

| Change | Before | After |
|---|---|---|
| Plan on a copy of the numbers instead of trying jobs out in the settlement, and send people to make inputs that run short | day 0: 0.120; 24 days daily: 0.095, 3/36 lost; recovery from nobody working: 11/12 | 0.235; 0.270, 0/36 lost; 12/12 |
| Speed of one allocation (same change) | median 24 ms, p95 319 ms, max 703 ms | median 0.7 ms, p95 3.8 ms, max 141 ms (planning alone 0.1 ms) |
| Count the efficiency of buildings in the inputs (cost and delta allocators; those are now gone) | a more efficient kiln still asked for the same wood | correct; no training scenario has the research, so no change in scores |
| Training could end with worse parameters than it started with | 0.166 in a test | 0.216 (the start) |
| Training workers silently used `balanced` for custom rewards | | removed |
| Memory of long training runs | `Logger` kept every log line (about 20 KB a game) | flat: 200 games at about 60 MB heap, 250 MB in all |

Proposed, not done:

1. **Retrain the parameters** once the rules settle (Vincent's plan). A 12-minute run already closes nearly all of the day-0 gap (see below). Probably the largest single win.
2. **A dead zone**: only move people if the plan is better by some margin. Measured on the old rules: 5% gives 2.9% moved a day instead of 3.7%, for 0.263 instead of 0.266.
3. **Separate parameters per reward**, or a reward input to the AI. Now one set serves all rewards.
4. **Fix the military part of the rewards**, or let the AI arm soldiers: it counts armed soldiers, which the AI can't make, so it is always 0, and `warlord` and `expansionist` miss part of their signal. Design choice.
5. **Scenarios that respect research**: the "none" scenarios have breweries, iron mines and stonecutters. Design choice.
6. Remove the unused `@babel/register` from `package.json` (it hangs with Babel 7, see below).

## What it needs to run in the game

How it does on what a live game asks of it (measured, new rules, 12 scenarios × 3 seeds × 24 days):

| Criterion | Result |
|---|---|
| Time per call | median 0.7 ms, p95 3.8 ms, max 141 ms. Planning alone takes 0.1 ms, so the rest is the game reacting to each moved worker (inferred, not profiled) |
| Stability | moves 3.3% of workers a day. Changes follow the seasons (more kilns in winter) |
| Leaves the settlement as found while planning | yes: `planJobs()` reads a copy and changes nothing (tested) |
| Near starvation | recovers from "nobody working" in 12 of 12 scenarios, and never loses a settlement in 36 two-year games |

Missing:

- **A hook**: who calls it and when. E.g. once a day after the tick, and when the population or the buildings change; and what the player sees (a checkbox like auto-assign, and a reason per building from the trace).
- **A dead zone**, so it doesn't reshuffle for nothing (see above).
- **Foresight**: it plans with today's productivity and rations. It doesn't foresee winter, or that better food raises productivity; it adds kilns only once winter is here.
- **The market and rations**: it counts purchases as production but never buys, sells or changes rations.
- **Soldiers**: it can't arm anyone.
- **Parameters trained on the current rules**, and possibly per reward.
- **NPC settlements**: not tried.
- Its own production rules: it plans with "inputs go first to whoever is hired first", which gives the same result as `shareOut()` in `allocation.js` as long as it never plans a worker without inputs (it doesn't). If the sharing rules change again, using `shareOut()` would keep them in step.

## Limits

- 12 scenarios, all with every building, nothing in stock and no events. Real games have fewer buildings, stock, events and a market.
- "Best found" is a local optimum, so the true gap is at least this large.
- 24 days with jobs held is not how a player plays; it measures allocations, not strategies.
- The rewards are the current formulas. Whether they say what "playing well" means is Vincent's call.

## Memory

An early version of `nodeSetup.js` used `@babel/register` 8 with the installed Babel 7. It hung while loading and grew by about 200 MB a second outside Node's heap limit, which the heap limit doesn't stop; that was the memory that crashed the PC. Replaced by a small Babel hook of our own: 200 games in one process now stay at about 60 MB heap and 250 MB in all, the ceiling run at about 250 MB, and training with 2 workers at about 600 MB.
