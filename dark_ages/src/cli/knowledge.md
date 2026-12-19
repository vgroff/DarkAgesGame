# Command line (cli/) - for developers

The command line lets testers (mostly LLM agents) play the game. See README.md for how to use it.

## Files

| File | What it does |
|---|---|
| `play.js` | The entry point. Loads `node.js`, silences console.log, runs `main`, prints. `--timing` prints the replay time and memory. |
| `node.js` | Makes the game's source run in plain node: its own require hook (pirates) that translates only our files with babel-preset-react-app, kept in `cli/tmp/compiled/` by the file name and contents; Babel itself is only loaded when a file changed. Not @babel/register (see `src/ai/knowledge.md`): it asked its worker thread about each of the 800 files of node_modules too, 2 s per command, and a tiny fake `window` instead of jsdom (jsdom took 1 s to load). |
| `main.js` | One command: read the game file, replay, do the command, save. `advance`, `doAction`, the AUTOMATIC CHECKS block. |
| `session.js` | `createGameFile`, and `Session`: builds the game from the file and plays its steps again. Moves go through `playtest/moves.js` (`prepareMove`) and `playerActions`. |
| `commands.js` | The commands: `ACTIONS` (turn typed words into moves), `SCREENS` (show something), `inspect`, `options`, `help`. |
| `screens.js` | The text of the screens. Reads the real React components with `playtest/tooltip.js` `elementToText`, so the texts are the UI's. |
| `names.js` | Matching typed names to options (exact, then start, then part), and reading numbers. |

## The game file

`{version, gameVersion, setup, checks, day, steps, problems}`. `setup` is what `playtest/randomPlayer` `createGame`
takes (scenario, changes, seed). `steps` are `{day, move, command?, continues?, refused?}` with moves in the `moves.js` format (names, not
objects), the same as the random player's, so `ReplayPlayer` and `shortenSteps` work on them. Refused moves are kept
so that the history shows them; replay skips them. `command` is what was typed, without the options: `history`
shows it, as the move can say something else (`sell stone 0` is a `buy` move of what is sold). `continues` marks the moves after the first of one command (`choose` reads the event first, `read` closes several things): `history` shows one line per command, so a choice isn't listed twice (play test round 3; the replay always did each move once). Older files don't have it: there `history` takes a `readEvent` followed by a `chooseForEvent` of the same event, day and command as one. Older files have no
`command`; `history` then describes the move, with choices counted from 1 and buildings by the name the player sees now. `problems` are what the checks found, kept apart from the game.

Replay: the game is built from the seed, then for each step the clock is ticked up to its day and the move done.
A move that can't be done again on replay is an error: the game is not deterministic any more.

## Random numbers

The game gets `createRandom(seed)` (`playtest/seededRandom.js`) as Math.random. The checks and the screens can use
random numbers too (rendering, tooltips), so they run with `createRandom(seed + 1)`, swapped in by `Session.inGame`.
So a game with checks and the same game without them stay exactly the same (tested in `cli.test.js`).

The start of the game (terrain, neighbours, characters) comes from the same stream as everything after it. Separate
streams, so that e.g. the harvest doesn't change when an event is answered differently, would need the game to take
its random numbers from named streams (`random('harvest')`, `random('events')`, ...) in Game, the events and the
settlement. Not done: Game's start is being changed for the "start day 1 again" button.

## Speed

A command takes about 3.3 s on an idle machine, also late in the game (play test round 4: 240 days, 327 moves). About 1.8 s of that is loading the modules (5 s with @babel/register, before round 4), most of it finding the files of MUI. Replay: 240 days with 327 moves takes about 1.4 s, 300 days with 842 moves about 1.2 s,
100 days with 67 moves about 0.45 s. The checks don't run on replay, only for the days and moves of the command itself (about 0.15 s a day). Memory about 150-250 MB. A tester of round 4 reported 30 s per command from year 15 on: not reproduced; their scripts called play.js 5-6 times per step, with three testers at once on one machine.

## Things to know

- `updateWarnings` (game_logic/warnings.js) sends first-time warning messages. The UI calls it when it draws the
  banner; the session calls it after every step, also on replay, so that messages come on the same day.
- Unread messages and events stop `advance`, as pop-ups do in the UI (`Session.whyNotAdvance`). It names them (`Stopped: the event "bandit raid" came up`). `read` shows the events that it reads, as it closes an event without choices.
  Reading an event is `playerActions.readEvent`; the UI's EventComponent still sets `event.read` itself.
- There is no undo, on purpose: the game has none.
- Buy/sell amounts can be larger than a click (0.01). The game clamps the setting to its maximum, so selling 1 when
  the maximum is 0.49 sets 0.49. Buying 0.8 then crosses over: it stops selling and buys the remaining 0.31 (question 67;
  before, it stopped at 0, which a tester of round 1 took for "buy coal 0.25 had no effect").
- `buy <good> 0` / `sell <good> 0` stop it with the other button, by exactly the base value: the game has no "set to"
  action, but "selling more first buys less" (and only what is left of the amount crosses over). The base value, as the market does: while bankrupt, what you buy is 0
  but comes back later. Negative amounts are refused with that hint.
- `buy`/`sell` add to what is chosen, like the buttons, and say what it comes to: "Now selling 0.35 coal per inhabitant per day
  (was 0.3).", or "(was buying 0.07)" when it crossed over (question 82: they keep adding, unlike `ration`, which sets).
  The amounts are the base values, at most the maximum.
- `assign` and other actions can have a `report(game, moves)` in `ACTIONS`: it reads the game before the moves and
  returns a function that says afterwards what really happened (the game moves as many workers as it can, so
  `assign X 2` with one free person moves one). Without it the answer is "Done." After it come the messages that the action wrote only in the
  message log (no pop-up), as "Message log: ...", e.g. weapons that didn't fit in the storage when disarming.
- `disarm` has a `report` that says what comes back and what of it doesn't fit in the storage (`describeDisarm()`, as the tooltip of the button), and `options` says it for each `disarm <unit> 1` (play test round 4).
- `trade` has a `report` that adds the warning of the trade screen after "Done." when you give much more than you get (`getTradeWarning()`, question 65). The command line has no preview: you can end the agreement with `cancel-trade`.
- `market` lists `getMarketGoods()`, as the Trading tab: also goods you have but can't make (sell only), and without roads the goods whose overflow is sold.
- A typed building name is looked for among the unlocked buildings first, as the screen shows only those: on the
  Mountains "coal mine" is the mountain coal mine, not the locked plain one. Locked ones are found if nothing fits.
- After `battle close` the event is not shown again: closing the report closes the pop-up, as in the game, and the raid shown again with its numbers of now looked like a new one (play test round 4). An answered event that is still going on is "Event: bandit raid (answered, nothing more to choose)" in `events`, without the raid's stakes (question 91), and `choose` on it says why it can't (`whyNoChoice()` in `commands.js`), without saving a step.
- `choose` and `cancel-trade` take only whole numbers from 1 to the length of the list (`readListNumber`).
- `battle <move>` takes the moves of both phases, so that the game can say why one of the other phase can't be done now; `options battle` lists them as well, each with what it does and its chances: the text of its button's tooltip (`describeBattleMoves()`, numbers filled in with `fillInVariables`; question 86). `help battle` points to it.
- An event's choice that isn't possible now (a tribute without the gold, a fight without soldiers) has "Not possible now: <reason>" under it, as its button in the pop-up is disabled with that reason in its tooltip.
- `inspect` finds the numbers of the battle log by their names ("your total attack (round 2)", "village 1 fighters lost (round 2)"), the casualties of the report ("killed", "injured", "casualties"), and the numbers in the text of an event that is going on ("bandit raid/bandits", "bandit raid/tribute"), as the tooltips in the game show them.

## Faithful to the web game

The command line shows what the game shows, and adds no rules. Where it shows more, it is from a tooltip:

- `status`: each building's card shows the building's own production ("Production", `totalProduction`) and the daily
  change of the **whole stock** of its good ("food stock, daily change", the same for the farm and the hunting cabin), as
  in the web game (open question 52). The Variable's own name, which follows upgrades ("Wooden Huts production", set by
  `Building.setDisplayName()`), is only used where the building isn't said already (open question 75).
- `status` lists the same stocks as the Production tab: `isStockShown()` in `playerActions.js` (open question 72)
- The battle: only the title and contents of its `DraggableModal`, without the frame ("drag · resize from corner").
  The moves are listed, as the buttons are.
- `playtest/tooltip.js` `elementToText` puts a space between the children of a flex box and around an element with
  a side margin, as the screen has a gap there ("Phase: skirmish Round: 1", "2 killed · 3 injured").
- Names are printed as text: React escapes them too, so "<b>name</b>" is shown with its tags in the web game as well.
  The game renders no HTML from strings (no `dangerouslySetInnerHTML`), and tags of its own JSX become text.
- `inspect <name>` first looks for a number of your settlement on screen or in a tooltip whose name is (or starts with,
  if only one does) what was typed: "food ration" is "Food ration (% of ideal)". After the numbers with a path come those only in a tooltip (`listShownVariables()`, path = the tooltip's path, then the name: "happiness from food" is `happiness/Happiness from food`); if several are called exactly that ("health from coal" adds and multiplies), all are shown. The labels of the building cards find the stock: "food stock, daily change" is `resources/food/amount` (an alias in `variablePaths.js`). Play test round 3. A path can start with such a name and go on into
  the tooltips (`findInTooltip`): "food market sell price/market sell price factor". If the start is found but not the rest,
  it says which numbers the tooltip has.

Left for the game (not the command line): tooltip lines name the owner by its first kind ("Mud Huts's building size"
of Wooden Huts, "Roads's filled jobs", the fire's "Decrease size of Mud Huts"); two productivity lines called
"GeneralProductivity bonus" (the default name in `settlement/bonus.js`); "need 290.3560000000001 more" (unrounded in
`building.js` `upgradeText`).

`advance` stops at a new season (open question 38): "Stopped: winter began (coal ×1.5)." If the new season comes on the last day asked for, it is said without "Stopped". The top bar (the HUD) says when the next one comes.
