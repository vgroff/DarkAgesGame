# Play test round 1: results

18 December 2026, night. Four LLM testers played through the command line, on master at ff080d9, with the brief in `brief.md`. Their reviews are `review_*.md`, and their games are in `games/`: replay one with `node src/cli/play.js history --game <file>` from `dark_ages`.

| Tester | Start | Days played | End |
|---|---|---|---|
| Plays to win | seed 101, Marshlands, intended | 249 | 40 people, happiness 0.78, health 1.14, 229 gold, productivity 0.83 → 1.46 |
| Exploit hunter | seed 202, Mountains, intended | 132 | 37 people, happiness 0.64, health 0.73, 207 gold |
| Odd inputs | seed 303, Marshlands, intended | 126 | 36 people, happiness 0.49, health 0.95, bankrupt; 3 side games lost to rebellions |
| New player | seed 404, Farmlands, easy | 156 | 36 people, happiness 0.40, health 1.0, 14 gold |

Nobody lost their main game. The automatic checks found only one new thing (a preset that did nothing, see below).

## What several testers said

These came up in two or more reviews independently, so they are probably real.

1. **The stock on screen is not what you can spend** (all four). The screen shows the stock at the end of today, but building costs are checked against the start of today. "Wood 56, cost 50" is refused for lack of 4 wood.
2. **Nothing says that a year is 12 days, with seasons of 3**, or that winter needs 1.5 times the coal (three). Two testers ran out of coal in their first winter. Suggested: stop `advance` at a new season, and show "Winter in 3 days (coal ×1.5)".
3. **The game stalls after about 60 days** (win, new player). The population hardly grows (+0.06% a day), research has no source after the first 1000, the neighbour runs dry, and gold has no use. "From day 120 there was nothing left worth doing except advance 12."
4. **Soldiers are free** (exploit, odd, win). Armed soldiers keep their jobs, have no upkeep, and don't come out of the population. In the bandits scenario, 62 soldiers out of 80 people with everyone still at work.
5. **Hunting beats farming** (all four): 1.45-1.53 food per hunter against 0.9-1.0 per farmer, no harvest effect, no diminishing returns.
6. **Inputs are hidden**: the tavern needs beer (and food), the brewery food; nothing in the build or research text says so. The new player built a tavern that made nothing.
7. **Trade agreements are cancelled without warning** on Spring Day 1, after winter, if you are a little short; no partial delivery (three).
8. **Rebellion support never goes down** (odd, new player): open question 29.
9. **The harvest has two names** ("Great" and "Excellent"): being fixed.
10. **Crop blight's "destroy fields" is free** (exploit, new player): rebuild at once for 5 labour and 5 wood, or nothing at all if the farm has empty jobs.
11. **Event durations don't count down** in their text ("lasts 6 days", three days later).
12. **Garbled tooltip text**: unnamed modifiers ("scaled by  with scale 0.1"), developer words ("Exponentiated demand prop", "S curve"), two lines with the same name ("Happiness from coal" +0.13 and ×0.89). Partly being fixed.

## Bugs, to check and fix

Each to be reproduced on the current master before fixing.

- **Buying with no money** (odd): with 10 gold, buying several goods at once took the treasury to -123.76, and everything arrived. You decided that overspending for a day is fine, but this is a lot for one day: see question 35.
- **Upgrading Mud Huts makes workers unemployed** (odd, CLI agent): already being fixed (B1). The odd tester's game is `games/odd_upgrade_unemployed.json`.
- **Army strength 27, but the battle uses 21.6** (odd).
- **Happiness and health tooltips**: the lines add up to the target, but the total shown is the current value; the trend arrow points the wrong way ("0.44 (↑0.437)") (odd).
- **Court intrigue**: a major success has no cooldown, a plain success has 84 days (exploit).
- **The rats ate "0 units of food"** and listed no effects (odd).
- **Demolishing a storage of size 1** sold iron, bricks and weapons that the market doesn't list: 10 gold became 144 (odd).
- **Preset "Centurion" did nothing** in the bandits scenario (exploit; found by the automatic checks).
- **The test scenario** has a brewery and an apothecary, but Brewing and Apothecary aren't researched (exploit).
- **The wolf attack** says "There is a 70% of success", and doesn't describe a plain failure or a major success (new player, odd).
- **Float noise in costs**: "need 290.3560000000001 more" (win).
- **Typos**: "Pesant upbringing", "Succesful merchant", "instantanousely", "Some variables they drift", "outmaneouver".
- Two automatic-check warnings that look bigger than the known cause (exploit): day 61, charcoal kiln wood; day 118, construction site labour.

### In the command line itself
- `status` shows, for each building, the change of its whole good instead of its own output.
- `assign X 2` with one free person places one and says "Done."
- `buy X 0` and `sell X 0` are refused, so you can't stop a trade directly.
- Raw JSON in some errors; `choose 1.5` is taken as 0.5.
- Web text in the battle view ("drag · resize from corner"), and fields run together.
- Internal names show through: "Wooden Huts (Mud Huts)", "Roads's".
- HTML in a name is printed as it is (the web game escapes it).

## Balance and design: for you

New questions 35-44 in `plans/open_questions.md`.

## What the testers liked

- Working things out with `inspect` paid off: "the game rewarded every decision I worked out in the first ~60 days" (win).
- The NPC's refusal with numbers ("worth 13.67 to it, and what you ask for 38.41") taught the trade rule (new player).
- Previewing faction privileges before confirming (new player).

## Best strategy found (win)

Scholar preset; peat bog instead of the charcoal kiln (needs no wood); research Wooden Huts, Stone Tools, Basic Administration and Larger Axes on day 1; 2 workers in the toolmaker (+0.15 productivity); fill the hunting cabins; a small beer ration (happiness 0.2·r^0.5); food 0.6-0.75, coal 1; noble privileges for support early, dropped later; gravel paths early.
