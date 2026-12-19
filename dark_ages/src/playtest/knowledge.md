# Playtest checks

Checks that look for anything wrong while the game is played without its UI, by random moves or by an LLM. Nothing here is part of the game, and nothing here changes it. The plan behind this is in `plans/playtesting/design.md`.

## Playing with checks

```js
const checker = new GameChecker(game);
checker.act(move, move.run);  // move = prepareMove(game, { type: 'build', building: 'farm' })
checker.nextDay();                  // or nextDay(tick): the command line ticks the clock itself
checker.detach();
```

`act()` and `nextDay()` return the problems that just started: `{ check, severity, about, actual, expected, explanation, day, known }`. `formatProblem()` makes a line of text of one.

Severities: `error` should never happen, `warning` probably shouldn't, `text` means that the game tells the player something untrue or unclear.

## Files

- `gameChecker.js`: runs everything below after each action and day, and reports each problem when it starts
- `stateChecks.js`: the game as it is now
  - numbers: NaN or infinite, outside their limits, different from their own base value and modifiers
  - people, workers, jobs, homes, soldiers, army strength
  - stock: negative, more than fits, used without being there (a building cost that what is there today no longer covers is owed the next day, not used: `ResourceStorage.unpaidAtTheEnd`), not shared out as `settlement/allocation.js` says (what is owed for building first, then in rounds, the same part for everyone in a round, nothing left if someone gets less; play test round 4 found the check forgot the owed part)
  - buildings: where the output goes, inputs that don't match the output
  - prices, tooltips with old lines, a clock that is stopped by nothing
- `changeChecks.js`: what a day or an action changed. A building cost that the stock at the start of the day can't pay is owed and paid from what is added today (`ResourceStorage.owedToday`, open question 37): the goods conservation counts what of it was paid that day as used (the rest, `unpaidAtTheEnd`, is owed the next day), and the promised cost of an action as part of the change of the stock. Disarming promises only the weapons that fit in the storage (`describeDisarm`), the rest is overflow
  - the new day starts with what the evening before promised
  - goods and money only change by what is produced, used, traded, or one-off; overflow is sold up to the trade limit and the rest is lost
  - an action costs what its text says. If refused it changes nothing, if allowed it changes something.
- `effectChecks.js`: effects of traits, research and events are as big and last as long as their text says, and are mentioned at all. An amount "(before multipliers)" is measured at its own place among the modifiers of the Variable, a percentage on the total
- The check that an allowed action changes something (`changeChecks.js` `readOtherState`) also looks at unread messages, which events are read, and names, for the read and rename actions.
- `textChecks.js`: every screen, tooltip and event text, for `undefined`, `NaN`, `[object Object]` and impossible chances
- `knownProblems.js`: **problems that were looked at already**. They are still found, but marked. Remove an entry once it is fixed. Don't add one to get a test to pass without working out what it is.
- `gameObjects.js`: finds all Variables of a game, and works out again what they should be
- `tooltip.js`: the real UI components as plain text. `inspectVariable(variable, { depth })` shows a Variable with its tooltip and the tooltips inside it. `elementToText(element, visitor)` takes `onTooltip`, `onVariable`, `onButton` (buttons are then left out of the text) and `blocksOnOwnLines`. Text with font size 0 is hidden, as on screen. The children of a flex box, and an element with a margin left or right, get a space between them, as the screen has a gap there. `EventComponent` is never rendered, as that marks the event read: use `event.getText()`
- `variablePaths.js`: names for Variables: `findVariable(game, 'buildings/farm/productivity')`, `searchPaths(game, 'farm')`, `listVariables(game)`, `followTooltips({ path, variable }, names)` (from a Variable on into its tooltips by the names shown). Buildings are listed by the name the player sees (`buildings/wooden huts/size` after the upgrade); their id (`buildings/mud huts/size`) is an alias that still finds them (play test round 3). Also the numbers of a battle's log by their names (`battle/your total attack (round 2)`) and the Variables in the text of an event that is going on (`bandit raid/bandits`)
- `moves.js`: `playerActions` with names instead of objects (buildings by their id, which is their name unless there are two of a kind), so that a list of moves can be saved and played again. A new player action needs an entry here, or it is never tried. `prepareMove()` also returns the `reason` when a move isn't allowed. Moves that only the command line uses (`choosePreset`, `rename...`, `readMessage`, `readEvent`) have no weight in the random player.
- `randomPlayer.js`: plays a game from a seed, plays it again, and shortens a list of moves to those that are needed for a problem
- `problemReport.js`, `randomPlay.test.js`, `run.js`: many games and their report
- `measure.js`, `measureGame.js`: the progress of games of the command line (GDP, army, research...), see below

## Playing many random games

```sh
node src/playtest/run.js --seeds 40 --days 60
```

This takes about 5 seconds per game of 60 days, and then up to a few minutes per new problem to find the shortest list of moves. The result is in `src/playtest/tmp/report.txt` (not in git). It uses one process at a time, with a new one for every 10 games. Memory stays at about 300 MB: finished games are cleaned up.

The same seed always gives the same game, until the code of the game changes.

## Measuring progress

```sh
node src/playtest/measure.js <game.json> [more game files...] [--every 60] [--json]
```

Plays each game file of the command line again (about 3 s each) and shows, at days 60, 120, ... and at the end: GDP (per day, averaged over the last 12 days; in all; per inhabitant), labour time made, research earned and bought, army strength and its peak, population, happiness, health, popular support, treasury, and whether the settlement was lost. The definitions are printed at the top. With more than one file, a comparison ranks the games at each day. `--json` gives one object per game with its `checkpoints`. Why: `plans/playtesting/design.md`, "Measuring progress".

- **GDP** of a day = Σ over buildings whose output has a market price of (`totalProduction` × ideal price of the output − Σ inputs `taken` × ideal price of the input), at `marketResource.idealPrice` of that day (before the buy/sell spread; the harvest changes the food price). Buildings whose output has no price (tavern, library, construction site, housing, church, roads) are left out, also their inputs: the tavern's food and beer count as used by the people. As the ideal price of a good includes its inputs (`getIdealisedPrice`), a kiln adds coal/3 with full efficiency.
- The flows of a day are read in a subscription to the clock between `stopSharing` and `storages` (`bankingOrder`): exactly what is banked. A checkpoint at day D is the state at the start of day D, with the flows of days 0 to D−1. The last row is the game as it was left (after the moves of its last day).
- Research earned = Σ `totalProduction` of buildings that make research. Research bought = items of the faction's tree that became researched, by day (those researched at the start don't count).
- A replay that fails (the game changed since) is measured up to there, with the error. Moves that were refused when played and allowed now, or the other way round, are listed: the replay is then not the game that was played.
- `measureGame.test.js` checks one day's GDP against the farm's and kiln's numbers by hand.

## Hints for testers

```sh
node src/playtest/hint.js <basics|helpful|advanced> [topic] --log <file>   # one hint, the next not given yet
node src/playtest/hint.js --list-topics
node src/playtest/hint.js --count --log <file>                             # hints used per level
```

Prints one hint at a time from `plans/playtesting/learnings.md` (the next one of the level, and of the topic if given, that is not in the log) and appends `time TAB level TAB topic TAB id` to the log, so a tester's folder shows which hints were used and when. The format of learnings.md (a list item per hint: `- **<id>** [<topic>] <text>`, under `## basics`, `## helpful`, `## advanced`) is described at the top of `hint.js` and of learnings.md. Test: `hint.test.js` (also checks the real file: unique ids, id letter matches level).

## Good to know

- **Variables that don't settle are fine.** Food, happiness, productivity and population change each other in a circle, and the game stops calculating after 10 rounds. Values up to 10% off are accepted when that happens, until they match again, and so are their tooltips, which belong to the old value. When the allocation gives up and plans for the worst (`cautiousAfter` in `allocation.js`), it may share out less than there is, so the shares are not checked then. A checker that comes after the game was played without checks (the command line plays it again for every command) is made with `{ joinsLate: true }`: it accepts the values that are still up to 10% off, as the checker of the command before did (play test round 4: "population size external" 32, expected 31, after the population flipped at 32 ten times in one day). Only an action or day of more than 2 seconds is reported.
- The numbers that the checks compare have a small tolerance (usually 0.1%), because `Variable` ignores changes below 0.002%.
- `GameChecker` wraps a few methods of the game's objects (`aggregate`, `oneOffDemand`, `activate`...) to see what happens in the middle of a day. `detach()` puts them back.
- The population goes to the next day before the storages (quirk 4.1). So on most days the stock, the treasury and the rebellion support start the new day a little differently from what was shown the evening before. That is reported as known, with the population change in the explanation; the check `day change` only stands out on days when the population stays the same.
- Cost (measured on 3 games of 30 days): an action takes about 1 ms without checks and 22 ms with them; a day 3 ms without, 25 ms with, and 65 ms when the screens are read as well.
- The screens are read once a day, as that is the slowest part. Use `new GameChecker(game, { checkScreens: false })` to leave them out.
- `checks.test.js` breaks the game on purpose, once for every check. Do that for a new check as well.
