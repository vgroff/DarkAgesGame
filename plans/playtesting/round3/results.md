# Play test round 3: results

18 December 2026, day. Three LLM testers played through the command line, on master at 9cc498f (all answers to questions 29-75 built, except the AI's). The brief (`brief.md`) adds a review section on mistakes and a second run, and says that digging through tooltips is part of the game. Two testers played the same game twice; the third followed the developer's advice (`dark_ages/knowledge.md`, "How the Game Is Meant to Be Played"). Reviews are `review_*.md`, games in `games/<tester>/` (`game.json` is run 1, `run2.json` run 2).

| Tester | Start | Days | End |
|---|---|---|---|
| Plays to win, run 1 | seed 808, Marshlands, Scholar | 112 | 38 people, happiness 0.52, productivity 1.25; lost all stock to the day-63 raid |
| Plays to win, run 2 | same | 112 | 39 people, happiness 0.48, productivity 1.38, 96 gold; paid the raid's tribute |
| New player, run 1 | seed 909, Farmlands, easy, Chieftain | 88 | 40 people, happiness 0.40, productivity 0.92 |
| New player, run 2 | same | 88 | 39 people, happiness 0.42, productivity 1.01, research 370 earned against 40 |
| Developer's advice | seed 1010, Woodlands, Scholar | 157 | 37 people (37 at the start), happiness 0.56, productivity 1.07 → 1.48, 10 in the library |

Nobody lost a game. The automatic checks found two new things (both below as bugs).

## Second runs: what the game teaches

Both second runs were clearly better managed, and both testers wrote down what they learnt:
- **Wood first**: sell the starting stone bricks on day 1 and buy wood. Both found this alone, and both say the tutorial's first advice (Wooden Huts) uses all the wood.
- **Library and tools from day 1**: research per day went up 50% (win) and ninefold (new player).
- **Save coal for the winter**: the new player went into the day-47 blizzard with 125 coal instead of 0.
- **A gold reserve for the raid**: run 2 paid 31 gold and lost nothing; run 1 lost all its stock and 5 people.

But **neither run grew**: 39 against 38 and 39 against 40 people. Better play only raises productivity per worker (+10-15%). What still goes wrong after a full game: nobody found a way to grow the village, and the raid is a test of having seen it coming.

## Following the developer's advice

It worked as a way to play safely (no rebellion, support 0.1-0.25, 10 library workers by the end), but the tester found two places where the formulas disagree with the advice:
- **The death spiral can't happen in practice**: productivity only drops at happiness 0.15 (S-curve midpoint) or health 0.2, while support turns negative near happiness 0.33. At happiness 0.33 and health 0.53, productivity was still ×1.0.
- **Saving coal in summer is the expensive way round**: happiness and health use the coal ration divided by the season's ideal coal, so a point of ration costs 0.5 coal per person in summer and 1.5 in winter. Cutting the ration in winter saves three times as much coal for the same happiness. Their second-run plan was the opposite of the advice.
- **The library is too slow to be the main engine**: 1-1.5 research per worker per day, against costs of 100-500. Most gains came from tools and roads, paid with the starting 1000 research.
- The game still slowed down from about day 40: "mostly `advance --until-event`, with chores in between".

## What all three said

- **The population doesn't grow** (all five runs): about 0.05% a day; only events change it. Health and housing matter little, and the apothecary is almost pointless.
- **`buy`/`sell` add, `ration` sets** (all three): each lost food or gold to it at least once.
- **Labour is the bottleneck** from about day 30 (win, advice).
- **The first bandit raid** undoes 60 days of play if you have no gold or soldiers, and nothing hints at it (win).
- **Iron tools are a sidegrade**: the upgrade turns the only toolmaker into a blacksmith, stone tools can't be made again, though the formula adds stone and iron tools together; iron can't be bought (win, advice).

## Bugs, to check and fix

- `arm` with weapons made today says "Done." but arms nobody (win; the checks flag it too).
- Building with today's labour, then moving the construction workers away the same day: "goods from nothing" (win, twice; checks).
- The top bar's treasury includes today's sales, but the tribute is checked against the start of the day (win).
- `history` records some event choices twice (advice).
- The fire message doesn't say that the library burned or that its workers lost their jobs (new player, both runs).
- The market says "paused while bankrupt" when the cap comes from the blizzard (new player).
- On the day of the iron tools upgrade, the stone and iron tools both show in productivity (advice, win).
- Old names: "mud huts" in `inspect --list` after the upgrade; the Brick Houses research says "upgrade of the Mud Huts" (new player).
- "unnamed variable" in the general productivity tooltip (new player).
- `inspect` doesn't find labels shown on screen ("food stock, daily change", "happiness from food") (win, new player).
- "N unemployed workers" warnings pile up on day 1 while assigning (win).

## Balance and design: for you

Questions 77-86 in `plans/open_questions.md`.
