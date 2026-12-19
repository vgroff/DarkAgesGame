# Playing Dark Ages on the command line

For testers: people and LLM agents who play the game and report what is wrong or unclear.

## Start

From the `dark_ages` folder (Node.js must be installed, and `npm install` done once):

```sh
alias play='node src/cli/play.js'
play tutorial          # how to play
play help              # all commands
play new --seed 42     # a new game, saved in game.json in the folder you are in
play status            # the main screen
```

Every command reads the game file, plays the game again from the start up to where you are, does the command and saves.
That takes about 3 seconds. Use `--game <file>` to keep more than one game.

## How a game goes

- **Looking** changes nothing: `status`, `buildings`, `market`, `army`, `character`, `research`, `neighbours`, `events`,
  `messages`, `history`, `options`.
- **Numbers**: `inspect <name>` shows a number with its tooltip, as when you hover over it in the game.
  `--depth 2` opens the tooltips inside it. `inspect --list` shows what can be inspected.
- **Doing**: every button of the game is a command, for example `build farm`, `assign farm +2`, `ration food 0.8`,
  `sell coal 0.05`, `research larger plough`. `options` lists what you can do now, and why the rest isn't possible.
  `buy` and `sell` add to what you buy or sell already, and say what it comes to.
  `sell coal 0` stops selling coal, `buy coal 0` stops buying it.
- **Buildings** in `status`: each line shows (as its card in the game does) the building's workers, its own
  production, and the daily change of the whole stock of its good ("food stock, daily change"), which is the same for
  every building that makes that good.
- **Time** only passes with `advance` (one day), `advance 5`, or `advance --until-event`.
  It stops when a message or event comes up, or a new season begins. Close messages with `read`, answer events with `choose <n>`.
  Battles: `battle <move>`, then `battle close`. `options battle` says what each move does, and its chances. The numbers of a battle can be inspected too, e.g. `inspect "your total attack (round 2)"`.
- **Seasons**: a year is 12 days, each season 3 (spring, summer, autumn, winter). People need 1.5 times the coal in
  winter and half of it in summer. The top bar says when the next season begins and how much coal it needs.
- Names can be shortened as long as only one thing fits: `build lumber` is "build Lumberjack's hut".

There is no undo, as in the game.

## Example

```
$ play new --seed 11 --terrain woodlands
$ play read
$ play preset chieftain
$ play build farm
Done.
Day 1, Spring, Year 1 · Harvest this year: Good · Summer in 3 days (coal ×0.5) · 🪙 Treasury: 10(0)
...
$ play advance --until-event
3 days passed. Stopped: summer began (coal ×0.5).
...
$ play advance --until-event
1 day passed. Stopped: the event "court intrigue" came up.
...
Event: court intrigue (new)
  Choice 1: Do nothing
  Choice 2: Negotiate with them
  ...
  Choose with: choose <1-3>
$ play choose 3
...
  You chose to: Use the law to outmanoeuvre them; Rolled success; ...
```

## Automatic checks

While you play, checks look for bugs (numbers that don't add up, tooltips that are out of date, buttons that do
nothing, ...). What they find is shown under the heading **AUTOMATIC CHECKS**. That is not part of the game:
please copy it into your report. `checks` shows all of them. Start with `--no-checks` to turn them off.

## Reporting

Give the game file (or its seed and the output of `history`): with it, the developer can play your game again
exactly as it went.
