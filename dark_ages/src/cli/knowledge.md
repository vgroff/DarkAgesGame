# Command line (cli/) - for developers

The command line lets testers (mostly LLM agents) play the game. See README.md for how to use it.

## Files

| File | What it does |
|---|---|
| `play.js` | The entry point. Loads `node.js`, silences console.log, runs `main`, prints. `--timing` prints the replay time and memory. |
| `node.js` | Makes the game's source run in plain node: @babel/register with babel-preset-react-app (cache in `cli/tmp/`), and a tiny fake `window` instead of jsdom (jsdom took 1 s to load). |
| `main.js` | One command: read the game file, replay, do the command, save. `advance`, `doAction`, the AUTOMATIC CHECKS block. |
| `session.js` | `createGameFile`, and `Session`: builds the game from the file and plays its steps again. Moves go through `playtest/moves.js` (`prepareMove`) and `playerActions`. |
| `commands.js` | The commands: `ACTIONS` (turn typed words into moves), `SCREENS` (show something), `inspect`, `options`, `help`. |
| `screens.js` | The text of the screens. Reads the real React components with `playtest/tooltip.js` `elementToText`, so the texts are the UI's. |
| `names.js` | Matching typed names to options (exact, then start, then part), and reading numbers. |

## The game file

`{version, gameVersion, setup, checks, day, steps, problems}`. `setup` is what `playtest/randomPlayer` `createGame`
takes (scenario, changes, seed). `steps` are `{day, move, refused?}` with moves in the `moves.js` format (names, not
objects), the same as the random player's, so `ReplayPlayer` and `shortenSteps` work on them. Refused moves are kept
so that the history shows them; replay skips them. `problems` are what the checks found, kept apart from the game.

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

Most of a command is loading the modules (about 2.3 s). Replay: 300 days with 842 moves takes about 1.2 s,
100 days with 67 moves about 0.45 s. Memory about 250 MB.

## Things to know

- `updateWarnings` (game_logic/warnings.js) sends first-time warning messages. The UI calls it when it draws the
  banner; the session calls it after every step, also on replay, so that messages come on the same day.
- Unread messages and events stop `advance`, as pop-ups do in the UI (`Session.whyNotAdvance`).
  Reading an event is `playerActions.readEvent`; the UI's EventComponent still sets `event.read` itself.
- There is no undo, on purpose: the game has none.
- Buy/sell amounts can be larger than a click (0.01). The game clamps the setting to its maximum, so selling 1 when
  the maximum is 0.49 sets 0.49, and buying 0.8 then only takes it to 0.
