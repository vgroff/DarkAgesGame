# Review: military, raids and events tester

Games:
- `game.json` / `bandits_end.json`: seed 505 bandits, lost on day 81
- `b507.json`: seed 507 bandits, 139 days, survived
- `long.json`: seed 506 mountains, normal game, 138 days

I also made many copies to try different answers (r1a/b/c, huge, tiny, ci1-3, nom1-3, p1-3, ...).

## 1. Story
I played a Centurion (Strategy 1) every time. In both bandit games the raid on day 2 went the same way: a pile of free resources, 18 soldiers, then the raid. My general beats the bandit leader every time (85% vs about 20% success), so I won every fair fight. I lost seed 505 to starvation and then rebellion on day 81. The economy, not the bandits, was what beat me. Seed 507 limped to day 139, down from 80 to 55 people. The normal mountain game stalled at 37-41 people for 138 days. There was never a single military event, so my 26 spearmen just sat there. The battles are the most fun part of the game, but there are only about two of them every 130 days.

## 2. Potential bugs, issues and exploits

1. **Bandit armies scale with your own army, so arming more soldiers only gets more people killed.** Seed 505, day 2, from the same save (`raid1.json`), changing only how many soldiers I armed:
   - 1 archer (strength 1.2) → enemy 14.6
   - 23 soldiers (24.6) → enemy 22
   - 70 soldiers (66) → enemy 66.2

   Seed 507, day 66: 15 soldiers → enemy 14.6; 69 soldiers (64.8) → enemy 64.2. There seems to be a minimum of about 10-15, and above it the enemy matches you. The 70-soldier battle killed 12 of my people, the 23-soldier battle killed 3. Only Strategy matters, so the best army is just above the minimum. Expected: bandits of a fixed or growing size, so that a stronger army means fewer losses.

2. **You can pay tribute you can't afford.** Seed 507, day 66 (`b507raid2.json`), treasury 42.58, tribute 60. "choose 1" works and leaves the treasury at -17.42. Bankruptcy only turns off market purchases, so tribute costs nothing once you're broke. Expected: choice 1 is refused, as `options` refuses other things.

3. **Auto-assign "on" doesn't give jobs to people who lose theirs.** Seed 506 (`long.json`): a fire on day 49 (Y5 D1) made the farm one size smaller. 3 people then stayed unemployed until day 64, with auto-assign on and 11 empty jobs (library 0/4, construction 0/5, charcoal 3/6). Turning auto-assign off and on placed them at once. I reproduced it on a copy: `auto-assign on`, `demolish farm` → 5 unemployed, `advance` → still 5 unemployed. The same happened in seed 507 on day 1 (4 unemployed after my `assign` changes). Expected: the help text says "now and from now on".

4. **Raid texts use wrong building names.** "Buildings damaged: hunting cabin, Mud Huts" (seed 505, day 2, choice 3), when I have Wooden Huts (8 → 7). "toolmaker, lumberjack's hut, brewery" (seed 507, day 66, choice 3): the "toolmaker" is my Blacksmith (Iron), which went from size 1 to 0. `history` also says "removeWorkers toolmaker". "Damaged" also understates it: the hunting cabin and the blacksmith were destroyed completely.

5. **Deaths always come off the same jobs first: the library, then the lumberjack.** Seed 505:
   - Battle on day 2, 3 dead: library 2→0, lumberjack 6→5.
   - 70-soldier battle, 12 dead: library 2→0, lumberjack 6→0, farm 27→23.
   - Wolves on day 3, 5 dead: lumberjack →0.
   - Fire on day 10, 3 dead: lumberjack.

   Seed 506, fire on day 138: lumberjack 6→3. Research quietly drops to 0 and wood goes from -5.8 to -13.5 per day, and no message says which jobs are now empty. Expected: deaths spread over the jobs (or taken from the unemployed first), plus a line in the message saying which buildings lost workers.

6. **"Injured (will recover)" does nothing.** Every report has injured soldiers, but right after "battle close" the army is back to its count before the battle minus the dead. For example, 23 soldiers with 3 killed and 4 injured becomes 20 soldiers and full strength. There's no recovery time and no visible effect, except "Injuries from battle" in health after a defeat. Either injuries should mean something, or the label should go.

7. **Pestilence choice 2 says "Decrease event duration by 15%" but the event still lasts 5 days.** Seed 506, day 66 (`pest.json`): with choice 2 the event lasted days 6-10 of Y4 (5 days, the same as doing nothing). Choice 3 (-50%) gave 3 days. 5 × 0.85 = 4.25 seems to be rounded back up to 5.

8. **`history` counts event choices from 0, but `choose` counts from 1.** I typed "choose 3" on the court intrigue and history shows "chooseForEvent court intrigue 2". This confused me when I checked which copy I'd kept.

9. **On day 1-2, happiness and health jump straight to their target instead of trending.**
   - Seed 505, day 2, "Do nothing" against the raid: happiness 0.8 → 0.01 and health 1.38 → 0.03 at once. The village rebelled on day 6.
   - The same raid choice on day 66 of seed 507 trends as the tutorial says (0.51 → 0.48, heading for 0.35).

   This may be on purpose for setting up on day 1, but it makes the day-2 raid far harsher than any later one. In my game it was a certain game over.

10. **Small exploit with the military blacksmith upgrade.** The upgrade (and the downgrade) "destroys the stock of iron weaponry". If you arm everyone first, then upgrade or downgrade, then disarm, the weapons come back. Seed 505 copy `dg.json`: downgrade → 0 iron weaponry. Disarming 7 iron spears → 7 iron weaponry, even though nothing in the village makes iron weaponry any more.

11. **Disarming into a full store sells or loses weapons with no warning.** Seed 506, day 109: stone weaponry 50/50, `disarm stone spears 21` said only "Done.". Behind it, 19.92 gold of weapons were auto-sold and 2.18 lost. The stone weaponry tooltip also calls the disarmed weapons "Stone weaponry daily production: 22.75".

12. **You can "Fight them off" with 0 soldiers.** Seed 507, day 131 copy `z.json`: the battle opens with "Total 0" and is lost straight away. The choice should be refused or at least warn you.

## 3. Difficult, unclear or annoying things

- **The raid event doesn't say how strong the bandits are, or what "Do nothing" costs.** You only see the enemy after you choose "Fight". You can't go back from there; fleeing is the same as "Do nothing" with more dead (9-11 civilians instead of 5-6). "Do nothing (they will raid)" really means: all food, coal, wood, stone, iron, tools and weapons in stock are gone, plus 5-6 dead, plus a building or two. In seed 505 that was 749 food and 261 coal, followed by a rebellion 4 days later. Gold isn't touched, though, so paying 64 of 500 gold is obviously right. The choice text should give the stakes.
- **The battle screen has no tooltips.** "Attack: yours 20 vs enemy 16" can't be explained from the numbers on screen. My melee was 15, plus 8.4 bow, plus GA +50%. Is it melee plus 60% of the bows? I'm guessing.
  - The ground advantage from a "seized the high ground" major success was +45%, +30% or +8% in different battles, with no explanation.
  - GA seems to be capped at 50%.
  - The army screen shows strength ×1.25 for Strategy (30.75), but the battle screen shows "Total 24.6" without it.
- **Battle texts contradict each other.**
  - "Your archers hold their fire as your infantry advances" when I had 0 fighters.
  - "The enemy is pressing hard" with equal numbers.
  - Battle phase moves: in the skirmish phase "manoeuvre"/"clash" aren't allowed, and in the clash phase "move in"/"skirmish" aren't. `options battle` shows "You can't: -".
  - After the last clash the output was only "The battle is over. Close the report with: battle close", and the report itself only appears in `events`.
- **Bandit raids are rare.** In seed 507 they came on days 2, 66 and 131; in seed 505 only on day 2 in 81 days. The normal game had no military event at all in 138 days, and there is no other use for an army: no attacking the neighbour, no defence bonus. In the normal game I armed 26 people and nothing ever used them.
- **Every "Do nothing" choice is dominated by another choice.** Wolves: "Hunt them down" has 0% failure and blocks the event for 144 days, while "Do nothing" adds -0.05 happiness. Court intrigue: "Use the law" shows 0% success for my Centurion and Druid alike (the chances were the same with admin 0.1 in both games), but its worst case (-0.02 legitimacy) is still cheaper than "Do nothing" (-2% productivity for 240 days).
- **Stale warning after reassigning.** "Warning: N unemployed workers" pops up when I move workers in two steps (assign -3, then +3 elsewhere) and has to be closed even though nobody is unemployed any more.
- **Stock rows disappear.** After a raid the Stone, Stone bricks and Stone weaponry rows vanish from the stock, while Bows and Iron weaponry show 0/250.
- **The game-over screen shows the wrong rebellion support.** It showed Total rebellion support 0.33 (seed 505) and 0.19 (seed 507 copy), but the status line had said "rebellion risk 131%" the day before. It looks like it resets after the rebellion.
- **The bandit scenario starts with full rations and a deficit:** food -50/day on 750 stock and coal -39/day on 261 stock. The tutorial tells you to start at 0.6 rations, but the scenario starts at 1.

## 4. Things I learnt that should have been clear from the start
- What "Do nothing"/"Flee" in a raid costs (everything in stock), and that gold is never looted.
- That bandit strength copies your army, so more soldiers ≠ safer.
- That "Defended the settlement" (+0.05 legitimacy) and "Victory celebration" (+0.06 happiness) only come from winning a fight and fade over about 10 days. Tribute costs -0.05 legitimacy for 48 days. In seed 507, fighting took popular support from 0.09 to 0.2, so winning a fight is far better than paying tribute.
- That the tribute is about 0.8 gold per inhabitant (64 at 80 people, 60 at 75, 45 at 56).
- That iron swords (1.8 attack for 2 iron weaponry) are worse per weapon than iron spears (1.2 for 1). Soldiers are free, so the more expensive kinds are never worth it unless weapons are plentiful and people aren't.

## 5. Things I learnt by playing that shouldn't be spelt out
- Skirmish first with a good general: the archer duel strips the enemy's bows (4-8 enemy archers fell against 0-3 of mine), and the enemy then charges into your ground advantage.
- Manoeuvre in the clash phase is mostly a gamble on extra ground advantage, but it still fights a melee round.

## 6. Suggestions
- Show the enemy's size in the raid event, before you choose, and spell out what "Do nothing" loses.
- Don't scale bandits 1:1 with the player's army. Scale them with time, wealth or population, so that building an army pays off.
- Give the army a use outside raids, or more frequent military events, or upkeep and a job cost (I know that last one is already on your list).
- Add tooltips on "Attack", "GA" and the casualty split in the battle screen.
- Refuse tribute you can't pay, and refuse "Fight" with 0 soldiers.
- Take deaths proportionally from the jobs, and list which buildings lost workers.
- Make "injured" mean something (soldiers out for N days), or drop it.
- Make auto-assign also run when jobs disappear (fire, demolish, raid).
- Use the player-facing building names in event texts.

## 7. Automatic checks
Nothing new. Every check in my games was marked "(known: population changes first)". `huge.json` reported "The checks found nothing."

## 8. Numbers
- Seed 506 mountains (`long.json`), day 138 (Y12 D6): population 40, happiness 0.48, health 0.99, treasury 135.52, popular support 0.15. Not lost.
- Seed 507 bandits (`b507.json`), day 139 (Y12 D7): population 55, happiness 0.51, health 0.86, treasury 307.09. Not lost.
- Seed 505 bandits (`bandits_end.json`): lost on day 81 (Y7 D9) to a rebellion after a food shortage, with population 59, happiness 0.15, health 0.61 and treasury 4.13.
