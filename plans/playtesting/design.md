# LLM playtesting

Agreed with Vincent, 2026-12-17. Not built yet.

**Goal:** LLM agents play the game through a command line, to find bugs, exploits and confusing bits, and to collect data on how well different players do.

## Order of work

1. Gameplay bug fixes
2. Resource system: extensive unit and end-to-end tests on the current code first, then the two approved changes (see below)
3. Job priority experiment (done, see below)
4. Events cleanup, then `settlement.js`
5. Shared player actions, CLI and automatic checks
6. LLM playtests
7. Settlement AI cleanup and retraining. This is last because earlier steps change the rules it learns from

### Resource system (approved changes)

- Bank every storage first, then share out resources. Today, output made from an input that runs out can be lost.
- Share out in one pass, producers before consumers, so the result doesn't depend on click order. Today, tavern and brewery can settle on different answers for the same setup. This gives the brewery scarce food before the tavern.

### Job priority (done: leave it alone)

The odd 0.1x in `Settlement.calculateBuildingJobPriority` helps by accident, and the obvious fixes make some villages worse: see [the results](job_priority_experiment.md). Vincent: auto-assign was mostly a debugging feature, and the settlement AI will replace it at some point. So don't spend time on improving the formula.

## Shared player actions

One module holds everything a player can do, along with the rules for when it is allowed. The UI, CLI and AI all use it. Today some rules live only in button code, which is how upgrades came to ignore their cost.

## CLI

Rough shape:

```
new --seed 42
status
inspect happiness --depth 3
assign farm +3
build housing
advance --until-event
```

- A game is a **seed plus a list of actions**, and is replayed from the start for each command. No save/load is needed, and every bug report can be reproduced exactly.
- The seed also generates the start: character, culture, religion, traits, terrain, settlement and scenario.
- Use a separate random stream for harvests and for each event type. Otherwise one different choice changes every later roll, and players on the same seed can't be compared.
- `inspect` works on any Variable the player could hover over, and shows the same breakdown as its tooltip.

## Automatic checks

Run after every action and every day. Worth spending time on. First ideas:

- No NaN or infinite values
- No negative population, stock or workers
- Every Variable matches its own base value and modifiers
- Goods are conserved: stock changes equal production minus use, sales and losses
- Workers never exceed population or jobs, and army strength matches the units
- Nothing throws or logs an error, and the clock is never left stuck
- The number of subscriptions doesn't keep growing
- Text matches reality: promised costs, effects and durations are what actually happens

## Testers

- **Plays to win**
- **Exploit hunter**
- **Odd inputs:** strange orders, extremes, doing and undoing things
- **New player:** reports what is confusing

Testers get only what a real player would: a CLI version of the in-game tutorial. They don't see the source code or these notes. Reproduce a reported bug before treating it as real.

### Review

Each tester writes a review at the end, with the sections below. Leave out any that don't apply.

1. **Story** (50-100 words): how their character and settlement evolved, whether they think they did well, whether it was hard or easy, whether it was fun.
2. **Potential bugs, issues and exploits**, each with the seed, the day and the actions that led to it, and what they expected instead
3. **Difficult, unclear or annoying things**
4. **Things they learnt that should have been clear from the start**
5. **Things they learnt by playing that shouldn't be spelt out**, because working them out is part of the game
6. **Suggestions and recommendations**
7. **Mistakes and a second run**: the mistakes they think they made, and what they would do differently in a second run of the same game

Tell them that digging through tooltips (`inspect`) is part of the game: hidden thresholds and effects that are found in the tooltips are not bugs.

Tell them, roughly: "Be critical and honest, not polite. The developer wants to know what is wrong with the game, and praise is only useful if it is specific. Don't pad: an empty section is better than a made-up problem. Back up claims with numbers from your game, and say when you are guessing."

Sections 4 and 5 show what belongs in the tutorial and tooltips, and what should stay a discovery. Compare them between testers: what several of them list in 4 is probably a real gap.

### Measuring progress (from round 4)

Population growth is slow on purpose, so progress is the surplus a village makes: what is left after feeding and warming its people. Three measures, computed by a playtest script from the game file (not shown in the game):
- **GDP**: the value added per day: everything made, at the market's ideal prices, minus the goods used up to make it (wood burnt in kilns, food in the brewery...), so nothing is counted twice. Labour time and research have no price, so they are reported next to it, not in it. Reported per day and summed over the game.
- **Army**: army strength at the end (and its peak).
- **Research**: research earned since the start (not counting the starting 1000), and what it was spent on.

These are measured at the same days (e.g. every 60 days) so runs of different length can be compared.

Run it from `dark_ages`: `node src/playtest/measure.js <game.json> [more game files...] [--every 60] [--json]`. It prints the definitions (one line each, fit to show a tester), a table per game, and with several files the rank of each game per measure at each day. GDP/day is averaged over the last 12 days (a year), as production changes with the seasons. Details: `dark_ages/src/playtest/knowledge.md`, "Measuring progress".

### Runs with feedback (from round 4)

Each tester plays the same seed up to 3 times (no more). Games are long: at least 240 days (20 years), as the game is meant to unfold over decades. Between runs a tester is told, at random:
- **Nothing more** than their own review (control);
- **Their measures against the other testers'** (rank and numbers on GDP, army and research at the same days);
- **Their measures and the other testers' reviews and notes** of the previous run.

The draw is made per tester and run, and recorded, so we can see how much each kind of feedback helps (improvement from run to run against the control). With few testers it gives a first idea, not a proof.

### Learnings for future testers

After each round, what the testers worked out by playing is distilled into `plans/playtesting/learnings.md`, in three levels:
- **Basics**: how to play at all; roughly what the tutorial should cover (and a gap there is a finding about the tutorial).
- **Helpful hints**: what a player who has played once or twice knows (e.g. sell the starting bricks for wood; keep a gold reserve for raids).
- **Advanced hints**: strategies and numbers from the best runs (openings, build orders, what scores well).

Each round keeps a mix of testers by what they get at the start: none (tutorial only, a true newbie), basics, helpful, or advanced. So the game is still checked for a newbie while the testers learn, and comparing the levels shows how much each one helps. It stays out of the game itself: it is for testers, not players.

**Hints on request.** Some testers start without a level but can ask for it, like a help menu: a small script (`node src/playtest/hint.js <basics|helpful|advanced> [topic] --log <file>`) prints one hint at a time, the next one from `learnings.md` not yet given (for that topic, if given), and logs the time, level, topic and hint id in the tester's folder (`--list-topics` lists the topics, `--count --log <file>` counts the hints used per level; see `dark_ages/src/playtest/knowledge.md`). They are told to use it if they are struggling, and that their score is better the fewer hints they used (the hints used are reported next to the measures). This shows which hints players reach for, when, and whether the game is playable without them.

### Second runs

Some testers play the same seed twice in a row. After the first review, they start again on the same seed (same start, same character), play a second game, and write a second review: what they did differently, whether it worked, what they still got wrong, and anything new they found. Compare the two runs: what changed shows what the game teaches through play, and what they still get wrong after a full game shows what it doesn't teach.

Later, a tester may also get the developer's own advice (`dark_ages/knowledge.md`, "How the Game Is Meant to Be Played") before a run, to see whether that way of playing still stalls.

## Data

There is no single score yet: collect data and see. Record per day: population, happiness, health, support, treasury, stock, research, army, events, and whether the settlement was lost.

Useful comparisons on the same seeds are LLM players, doing nothing, and simple auto-assign. The existing AI only assigns workers, so include it only where the comparison is fair, for example worker assignment alone.

## Settlement AI ideas

- Find the ceiling: move one worker at a time while the score improves, and compare that with the trained AI
- Score over time rather than on day 0 only, so stockpiles and winter matter
- Remove duplicated scoring formulas, and make training a script rather than a Jest test
- Retrain: the support reward had a typo, and the rules have changed
