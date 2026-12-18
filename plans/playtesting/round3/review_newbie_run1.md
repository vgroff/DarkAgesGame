# Review 1 - newbie, seed 909, Farmlands, easy, Chieftain (first run, 88 days)

## 1. Story
I picked the Chieftain (the README example uses it, and its text says "good all-rounder for early game"; the tutorial itself suggests no character). I did what the tutorial said: researched Wooden Huts, upgraded the huts, set food and coal to 0.6. Then I spent 88 days firefighting: out of wood from day 1, short of coal every autumn, a fire that burned my library and killed 2, a blizzard that emptied the coal on the first day, two poor harvests with blight. I never lost, but nothing grew: 37 people on day 1, 40 on day 88, happiness flat at ~0.41. Not hard to survive, hard to progress, and after day ~30 rather boring.

## 2. Potential bugs, issues and exploits
- **"paused while bankrupt" shown when not bankrupt.** Seed 909, Y4 D11 (day 47), during the "blizzard" event (trade factor -0.5), after `buy wood 0.3`. The market line said `Purchases of wood per inhabitant per day: 0.25/0.25 (0.3 chosen, paused while bankrupt)` with a treasury of 27 gold. The tooltip says only "Max value is 0.25". The cap comes from the blizzard, not from bankruptcy. Expected: "capped by the trade factor (blizzard)" or similar. The game is in this folder's game.json.
- **The fire message leaves out the library worker.** Y4 D10 (day 46): "fire!" (no choice) set the library from size 1 to 0 and took 2 people. The only message was "1 worker lost their job at the farm". My library worker disappeared without a word, and nothing said the library had burned. I found out from the buildings list.
- **Names that weren't updated:** after upgrading to Wooden Huts, `inspect --list` still says `buildings/mud huts/...`, and the Housing research says "Brick Houses: Unlock the upgrade of the Mud Huts to Brick Houses".
- Tooltip of general productivity: "S curve with speed 4 and midpoint unnamed variable with scale 0.25". "unnamed variable" leaks out.
- Y6 D10-11: "hunting game surplus" (+30% hunting) and "dry hunting lands" (-50% hunting) ran at the same time. Not a bug as such, but it reads as nonsense.

## 3. Difficult, unclear or annoying things
- **The tutorial's first advice ruins you.** "Research Wooden Huts and upgrade Housing" costs 100 wood, which is all the wood there is. After that wood grew +0.42/day, and every building (kiln 30, lumberjack 40, library 35, brewery 50, storage 50) needs wood. I was stuck from day 1 to day 4 and only got out by selling stone bricks (3.6 gold each) to buy wood. The tutorial never says wood is the bottleneck, or that the kilns burn wood.
- **The first screen is frightening:** food 22.6 with -14.4/day and coal 15.8 with -21.2/day. Then I changed the rations and the food stock jumped to 38 and health from 1.3 to 0.96, before any day had passed. I still don't know whether "stock" means now or the end of today. Every reassignment also changed the stock shown (coal 28.55 -> 33.96 after assigning 2 workers), so the stock looks like a forecast.
- **buy/sell add, ration sets.** `sell iron 0.1` and later `sell iron 0.3` gave 0.4 wanted. The help says "sell more", but `ration food 0.6` sets the value, so I expected the same. I only noticed after two seasons.
- **Population barely grows.** Growth is 0.00035 x health terms, about 0.0006/day, so 37 people make one new person every ~45 days. The only real growth in 88 days was the nomads event (+3). The tutorial doesn't say how a settlement grows. As a new player I didn't know what to aim for.
- **The library looks useless at first.** 1 worker = 1.04 research/day, and the next techs cost 150-250. With 1000 starting research the library seems pointless. I only staffed it from day 25.
- **Coal every autumn.** I was short of coal at the start of every winter (Y1, Y2, Y4, Y6, Y7) and had to buy some or move workers in a hurry. The top bar says "Winter in 3 days (coal x1.5)", but nothing says "your coal will run out in winter".
- **Typing names:** `inspect "coal stock"` fails although the screen says "coal stock, daily change". I had to use `inspect --list` and find `resources/coal/demand`.
- The Apothecary showed "Production 12.18" with a stock change of 0, and I thought the herbs vanished. The tooltip of the ration explained it: 12.4 of the 40 needed. Fine once you look, but the status line could show the herbs being used up.
- Days 1-25 had no event at all. 25 days of "advance" with nothing to decide.

## 4. Things you learnt that should have been clear from the start
- The kilns use wood (0.81 per worker), so wood limits both building and coal. If wood runs out, the kilns stop (Y6 winter: 9/9 workers but 18 coal, limited by wood).
- Buying wood (1.28) for the kilns gives coal at ~0.39 gold each, half the price of buying coal (0.81).
- buy/sell add to the current amount.
- A disaster can take a whole building ("fire!" took the library). Nothing warned me that this could happen.
- What makes the population grow.

## 5. Things you learnt by playing that shouldn't be spelt out
- Hunting gives more food per worker than farming (already known).
- Moving workers between kilns (autumn/winter) and lumberjacks/hunters (spring/summer) with the seasons is the main thing you do.
- Selling the starting iron, stone and stone bricks is a cash reserve for buying wood.
- Happiness from food/coal saturates. Wooden huts were the biggest single jump in happiness (+0.15).

## 6. Suggestions and recommendations
- Tutorial: warn that the hut upgrade uses all the wood, or give enough starting wood for one more lumberjack's hut afterwards. Say "kilns burn wood".
- Show a winter coal forecast ("at this ration, coal lasts until winter day 2").
- Say in the tutorial how the population grows (events? health? housing?), or make growth visible.
- Make `ration` and `buy/sell` behave the same way, or print "now 0.4 (was 0.1)" after a buy/sell.
- Report destroyed buildings in a message.
- Fix the "paused while bankrupt" label.

## 7. Mistakes and a second run
- Spending all 100 wood on the hut upgrade on day 1 without a plan for wood. Next time: sell stone bricks at once to buy wood, or move the idle construction workers (labour stock was 800 and barely used) to the lumberjacks or the library on day 1.
- Leaving 2 workers in the construction site for 6 days and an empty library for 25 days. Put 1-2 in the library from day 1.
- Not saving coal in spring/summer. Next time: lower the coal ration in summer and keep the kilns staffed so the stock is high before autumn.
- Spending research on Brewing (the brewery I built was empty most of the game) and Apothecary early. Better: Larger Kilns/Axes/Plough and Basic Administration.
- Not keeping a cash reserve. The blizzard came while I had 27 gold.

## 8. Automatic checks
Only 4 warnings on day 18 (resources/food, coal, wood and stone bricks amounts "already used numbers of the new day"), all marked "(known: population changes first)". Nothing new.

## 9. Numbers
Day 88 (Y8 D4, summer): population 40, happiness 0.40, health 0.98, treasury 32.47, popular support 0.20, research 244. Settlement not lost.
