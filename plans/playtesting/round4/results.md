# Play test round 4: results

19 December 2026, night. Three testers (Sonnet, low effort, to save usage) played the same game (seed 1212, Farmlands, intended difficulty, The Chieftain) three times each, at least 240 days per run, on master at 3b6883a. The brief (`brief.md`) told them the goal: the surplus beyond feeding and warming the people, measured by GDP, research and army; slow population growth is intended. Between runs each got one kind of feedback, drawn at random, each kind once per run (`draws.md`): nothing, their measures against the others', or their measures and the others' reviews and notes. Measures: `measures.txt` (from `node src/playtest/measure.js`); reviews and notes per tester and run; games in `games/<tester>/run<n>.json`.

## Measures at day 240

GDP/day (value added per day, averaged over a year) / research earned by the libraries (research bought from the neighbour is not counted) / army strength. "Lost" is the day of the rebellion.

| Tester | Run 1 | Feedback | Run 2 | Feedback | Run 3 |
|---|---|---|---|---|---|
| t1 | 32.0 / 210 / 87 | nothing | 39.3 / 363 / 153 | measures + reviews | 34.2 / 320 / 120 |
| t2 | lost day 227 (14.0 / 276 / 3 at the end) | measures | 31.7 / 261 / 34 | nothing | lost day 137 (30.0 / 202 / 37 at day 120) |
| t3 | 32.8 / 519 / 89 | measures + reviews | 37.7 / 664 / 130 | measures | 29.9 / 970 / 119 |

## What the feedback did

- **From run 1 to 2 everyone improved**, the control (t1, nothing) as much as the others. Most of the gain came from having played once.
- **From run 2 to 3 GDP fell for everyone**, and t2 (nothing) lost earlier than in run 1. Testers chased what scored: t1 copied t3's mining/bow line and brick-for-research trades; t3 put 6-8 people in libraries (research 664 → 970) at the cost of GDP; t1's army fell as fires and pestilence cut the population.
- **With 3 testers and this much noise** (one fire or a lost raid swings a run by 10-20%), no effect of the feedback is visible. Testers do copy each other's strategies when shown them (t1 and t3 both said so), and the measures steer what they optimise.

## What the measures show

- **GDP never grew.** In all 9 runs GDP/day stayed between 30 and 47, and was often lower at day 240 than at day 60. Research and army grew; the economy didn't. Nobody found a way to turn research into more output per person over 20 years.
- **The army is the cheapest score**: soldiers keep their jobs and long bows give 4 strength each, so everyone armed the whole village (army 87-153 in villages of 30-39). Question 93.
- **Sonnet testers played worse than the Opus testers of round 3** (GDP 30-40 against ~50 in shorter games), and twice lost to a rebellion.

## What they said

- **Fire, pestilence and raids cancel decades of slow growth**: one bad year took 5-9 people (36 → 29), and a fire can destroy most of the housing.
- **The neighbour's research supply runs dry** (100 a year, then 75, 25, 0) and the deals end, which some testers read as silent.
- **No warning when food or coal will run out**; only gold has a countdown.
- **Wood limits everything early**; coal runs out every winter for weaker players.
- **Court intrigue**: a major failure takes legitimacy for 15 years (180 days), which a tester called out as far longer than anything else.
- Commands took 30-60 s late in a game on the tester's copy (since fixed on master, ~3.3 s).

## Bugs

Already fixed on master after the snapshot: the "shares of goods" check errors (the check didn't know about owed building costs), disarming into a full store, the raid report looking pending, slow commands. New, to check:
- Bows stock is shown rounded, which makes arming exactly awkward (t1).

## Questions

94-97 in `plans/open_questions.md`.
