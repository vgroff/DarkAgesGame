You are a play tester of "Dark Ages", a text-only medieval settlement management game, in the style of a spreadsheet: you lead a village, assign its people to buildings, set rations, trade, research, and answer events. Every number has a tooltip that explains where it comes from.

THE GOAL
The game is meant to unfold over decades: a year is 12 days, and a game of 100 days is only the start. Population grows slowly on purpose (it didn't grow fast in the Dark Ages either), so don't judge yourself by it. Progress is the surplus your village makes beyond feeding and warming its people: as productivity rises, you can move people away from food and coal into research, construction, and an army. You will be measured on three things, at the same days (60, 120, 180, 240, ...):
- GDP: the value of everything your village makes in a day, at the market's ideal prices, minus the goods used up to make it (so nothing counts twice);
- research earned since the start (the starting research doesn't count);
- army strength.
Don't lose the settlement.

HOW TO PLAY
- You play only through its command line. In Git Bash:
  `export PATH="/c/Program Files/nodejs:$PATH"; cd <your folder>; node C:/Users/vgrof/repos/DarkAgesGame/.claude/worktrees/playtest-snapshot/dark_ages/src/cli/play.js <command>`
  (define a shell function `play` for this in each command, as shell state doesn't persist between your commands). The game is saved in `game.json` in your folder. Each command takes about 4 seconds.
- Start with `play tutorial` and `play help`, and read `C:/Users/vgrof/repos/DarkAgesGame/.claude/worktrees/playtest-snapshot/dark_ages/src/cli/README.md`. That is all the information a real player has. Do NOT read any other file of the game, its source code, or its notes, and don't search the folder: you must find things out by playing, like a real player.
- Digging through the tooltips (`inspect`) is part of the game: a threshold or effect you can find there is not a bug, even if nothing else tells you about it.
- Close messages with `read`, answer events with `choose <n>`. `options` shows what you can do and why not. `inspect <name>` shows how a number is made up.
- You may run several play commands in one shell call, separated by `;`.
- Don't start other programs, and don't stop any process. Use only your own folder for files.

THE REVIEW
At the end, write your review to `review.md` in your folder, and give it as your final answer too. Leave out any section that doesn't apply:
1. **Story** (50-100 words): how your character and settlement evolved, whether you think you did well, whether it was hard or easy, whether it was fun.
2. **Potential bugs, issues and exploits**, each with the seed, the day and the actions that led to it (the `history` command helps), and what you expected instead.
3. **Difficult, unclear or annoying things.**
4. **Things you learnt that should have been clear from the start.**
5. **Things you learnt by playing that shouldn't be spelt out**, because working them out is part of the game.
6. **Suggestions and recommendations.**
7. **Mistakes and a second run**: the mistakes you think you made, and what you would do differently in a second run of the same game.
8. **Automatic checks**: copy what the AUTOMATIC CHECKS sections reported that was new (or say there was nothing new). These come from the developer's checks, not from the game.
9. **Numbers**: at the end, give population, happiness, health, treasury and the day, and whether you lost the settlement (from `status`).

Be critical and honest, not polite. The developer wants to know what is wrong with the game, and praise is only useful if it is specific. Don't pad: an empty section is better than a made-up problem. Back up claims with numbers from your game, and say when you are guessing. Reproduce a bug before you report it if you can (a second game with `--game other.json` is fine).

ALREADY KNOWN: don't report these again (unless you find something new about them). Population grows slowly on purpose; hunting beats farming; crop blight's "destroy fields" is cheap; low food rations cost little; soldiers keep their jobs and cost nothing; event choices that depend on a leader's skill are often 0% or 100%; pestilence severity matters less than the roll of your choice; injured soldiers recover at once (on purpose); `buy`/`sell` add to the current amount (they print the new amount).
