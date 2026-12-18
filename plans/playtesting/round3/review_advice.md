# Review: seed 1010, Woodlands, intended difficulty, preset The Scholar, 157 days (Day 1 Spring Year 14)

## 1. Story
My Celtic scholar ran a village of 37 that never grew. It ended with 37 people after 157 days: births added a few, fire and wolves killed 5 and nomads brought 3. I tried to win by the developer's advice. I had 2 library workers on day 1 and 10 by day 145, kept popular support between 0.1 and 0.25, and banked coal in summer for winter. Nobody starved or froze and there was never a rebellion. Productivity went from 1.07 to 1.48. Apart from that, nothing happened for about 100 days. It was easy once the first winter was over, and dull after about day 40: each step forward took 20 to 30 days of waiting.

## 2. Potential bugs, issues and exploits
- **`history` records one `choose` twice.** Seed 1010, Day 10 Winter Year 10: I typed `choose "crop blight" 1` once, and `history` shows `choose crop blight 1` twice. The same happened for pestilence (Day 8 Autumn Year 7), crop blight (Day 11 Winter Year 7) and the wolf attack (Day 8 Autumn Year 8). The rats event (Day 11 Winter Year 6) shows only once. If the replay really runs the command twice, replays could drift. If it's only the display, it makes reading the log harder.
- **Upgrading the toolmaker gives a one-day productivity spike, then a smaller gain.** Day 2 Spring Year 12: `research iron tools`, `upgrade toolmaker`. That day general productivity showed **1.62**. The tooltip listed "Productivity from stone tools 0.15" and "Productivity from iron tools 0.22" together, while the stone tool stock was already destroyed. The next day it was **1.48**: stone tools 0 and iron tools 0.25. So the real gain is +0.10 (0.15 to 0.25), not the +0.24 shown on the first day. I expected either that the two kinds of tools add up (then I need a way to keep making stone tools) or that the tooltip never shows them added together.
- **You can't build a stone toolmaker after the upgrade, and you can't buy stone tools.** `options` only offers `build blacksmith (iron)`. Iron can't be mined or bought, so the blacksmith runs on the starting 100 iron. With 1 worker that lasts about 45 days, and my stock ended at 36. After that the only way to get tools is to buy iron tools for gold, about 1.4 gold a day for a partial ration. Unless iron mining comes later, the iron tools research leads to a dead end.

## 3. Difficult, unclear or annoying things
- **`buy` and `sell` add to the current amount, but `ration` sets it.** I knew this from the help text and still got it wrong twice. On Day 1 Spring Year 2, `buy coal 0.1` on top of 0.3 bought 0.4 and emptied the treasury. In Summer Year 3, `sell food 0.15` twice meant selling 0.3. Please use the same meaning for all three, or accept `=0.1`.
- **Status shows stocks as they will be at the end of the day, but buttons use the stock as it is now.** Day 1 Spring Year 12: status said "Research: 359.31", but `research iron tools` (cost 350) was refused: "You need 1.686 more research". `research` said the pool was 348. The same happens with treasury and coal when you change orders (the treasury once showed 0, then 11.9 after cancelling a purchase). The label should say "tonight" or similar.
- **The toolmaker needs micromanaging.** 1 worker makes 25 tools against a need of 37 to 38, and 2 workers make 50. To keep the ration full I had to switch between 1 and 2 workers every 8 to 10 days, and I let tools run out twice (Day 7 Autumn Year 7 and Day 1 Spring Year 8). Buying cheap tools (0.19 each) to top up 1 worker finally fixed it.
- **One fire did serious damage.** It knocked Wooden Huts from 4 to 3. That left 8 homeless, the happiness target fell from 0.45 to 0.27, and population fell 0.7% a day. Rebuilding took 4 days with 9 people in construction. A second fire (Day 3 Spring Year 11) killed 3 and destroyed the brewery. With 37 people and almost no growth, these are the biggest swings in the game.
- **Bandit raid with no army.** The only sensible choice was to pay 30 gold of my 78. Without saved gold, my options would have been to lose all my stock or 5 to 8% of the people.

## 4. Things you learnt that should have been clear from the start
- **Selling the starting stone bricks blocks iron tools later.** The toolmaker upgrade needs 25 bricks. I had sold all but 24.8, and bricks can't be bought, so I needed 100 research and a stonecutter's workshop to get 0.2 bricks. A short note that bricks are used for upgrades would help.
- **Population does not grow in practice.** Growth is about 0.0005 a day, which is +1 person in 45 to 50 days at health around 1. The tutorial says "grow your settlements", but the only growth available is productivity.

## 5. Things you learnt by playing that shouldn't be spelt out
- Tools and roads give much more than the Productivity research line:
  - 1 toolmaker worker plus 100 research: +10% productivity; a second worker: +15%.
  - Building a second Dirt Paths (20 labour): +2%.
  - Gravel Paths (150 research, 100 labour, 50 stone): +8%.
  - Productivity Incentives (400 research): +3%.
- Beer works very well: 1 brewery worker and about 1 food a day gives +0.07 happiness, as much as raising the food ration from 0.6 to about 0.85.
- In summer the coal need halves, so the stock rises fast. A blizzard raises coal demand to 2.5 times the base.

## 6. Suggestions and recommendations
- **The seasonal coal advice works against the formulas.** Happiness and health use the coal ratio, `actual coal ration / ideal coal`, and the tooltip shows exactly that ("Actual coal ration 0.35, Division with Ideal Coal 0.5"). Happiness moves only 10% of the way to its target each day, so a 3-day season averages out. A ration point therefore costs 0.5 coal per person in summer and 1.5 in winter.
  - So cutting the ration in winter saves 3 times as much coal for the same happiness as cutting it in summer.
  - In Winter Year 9 I raised coal to 1.0. It cost about 100 coal (172 to 60), and happiness rose only from 0.48 to 0.54 before going straight back.
  - If you want players to bank coal in summer, give winter cold a non-linear penalty, for example on health or deaths, when the actual ration in winter is low.
- **Productivity is never the constraint.** The happiness effect on productivity is an S-curve with midpoint 0.15, and the health effect one with midpoint 0.2. Popular support turns negative near happiness 0.33, which is long before productivity drops. In 157 days my health went as low as 0.53 (pestilence) and happiness as low as 0.33, and the effect stayed at 1.0 the whole time. The death spiral the developer warns about can't happen before the rebellion limit is reached.
- **Library output is too small next to its cost in workers.** 1 library worker makes 1.07 research a day at the start and 1.47 at the end. One research costs 100 to 500. With 2 workers, a 400-research upgrade takes 190 days.
- Show both tool kinds or neither on the day of the upgrade. Let players keep a stone toolmaker as well, or let iron be found or traded.
- Population growth is so slow that it feels like there is none. Either show the time until the next person, or make growth large enough to plan around.
- Gold has almost no use. After the starting bricks were sold my income was about 0 to 3 a day. I spent gold on wood, coal, tools and a single tribute.

## 7. Mistakes and a second run
**Mistakes:**
- I sold 75 starting bricks for about 270 gold. That cost me a stonecutter detour later.
- I set buy and sell amounts twice by accident.
- I let tools run out twice.
- I built 2 extra wooden huts (housing 60 for 37 people), which wasted about 100 labour.
- In two autumns I set the winter coal ration a few days early, before winter began.
- I researched Selective-Breeding-type things first (Larger Plough) and then moved everyone off the farms within 10 days.
- I didn't research Stone Tools until day 27.

**In a second run of seed 1010:**
- Day 1: research Stone Tools, Quarrying, Wooden Huts and Gravel Paths (that's 375 of the starting 1000). Put the 2 construction workers in the library and move farmers into hunting.
- Build a second Dirt Paths at once, and the toolmaker as soon as wood allows.
- Keep 25 bricks.
- Build a brewery early and use beer happiness to hold food and coal at 0.5.
- Give coal a high ration in summer and a low one in winter, which is the opposite of the advice.
- Keep 40 gold for bandits.

I think that would reach productivity 1.4 by day 40 instead of day 100. It would still not grow the population.

## 8. Automatic checks
Nothing new. All 7 warnings (day 16, 62 and 63) were marked "(known: population changes first)".

## 9. Numbers
Day 1 Spring Year 14 (day 157). Population 37 (37 at the start, peak 38). Happiness 0.56, health 0.87, general productivity 1.47, popular support 0.25, treasury 29.2 (-1.4 a day). The settlement was not lost, and there was never a rebellion: total rebellion support reached at most 0.03, for one day.

## Following the advice
- **When and how I staffed the library:**
  - Day 1: 2 workers, taken from the construction site. There were 500 labour in stock, so nothing was lost.
  - Day 26: 4 workers. I built Library 2 and took the workers from the farm after moving farmers into hunting.
  - Day 61: 5. Day 75: 6.
  - Day 115: 8, paid for by cutting food and coal to 0.5 (support went from 0.21 to 0.19).
  - Day 145: 10.
  - That was possible only because hunting (2.0 to 2.5 food per worker) freed about 10 farmers.
- **Research made:**
  - About 1,160 research in 157 days, about 7.4 a day on average (2.1 a day at first, 14.7 at the end).
  - Spent 1,845 in total: the starting 1,000 plus about 845 from the library. 317 were left unspent.
  - From the library's research I bought:
    - Productivity Incentives (400): +3%.
    - Gravel Paths (150): +8%, the best value.
    - Stonecutting (100): only to make 0.2 missing bricks.
    - Iron Tools (350): +0.10 net, using up iron that can't be replaced.
  - The starting 1,000 paid for Stone Tools (+15%, the biggest gain in the game), Wooden Huts, Basic Administration and a few +3% to +10% building bonuses.
  - In short: the library's 845 research gave about +13% productivity, and the starting 1,000 gave about +20% plus wooden huts.
- **How saving for winter went:**
  - Winter Year 1: I had to buy coal and sell bricks to get through.
  - Year 2: a blizzard (ideal coal 2.5, -39 a day against a stock of 32) forced an emergency cut to 0.5 and coal purchases.
  - From Year 3 on: summer and spring at 0.6 to 0.7, winter at 0.8 to 1.0. Coal at the start of winter was 102 (Year 3), 133 (Year 4), 133 (Year 5), 200 at the cap (Year 9, before winter) and 110 (Year 12). I never ran short after Year 2.
  - Food is not seasonal (harvests only affect farms, and I used none), so I simply kept 160 to 200 food in stock.
- **Did the advice work?**
  - "Positive, not high" support: yes. Support between 0.1 and 0.25 was enough, and lower rations paid for more library workers.
  - "Don't let productivity drop": yes, though it was never at risk (see section 6).
  - "Library early": yes, it compounds slowly. But the library was not where the progress came from. Most of my productivity gains came from tools and roads, paid for with starting research and labour, not from the library. In this build, library research is too slow to be the main engine.
  - "Save coal in summer for winter": it works as a stockpile plan, but it's the expensive way round (see section 6).
- **Where it was hard to follow:**
  - Staffing the library means taking workers from food, coal or labour, which are short in the first 30 days.
  - Labour (construction) was my real bottleneck from day 30 to 110.
  - Events (2 fires, a wolf attack, 2 pestilences, a bandit raid) erased several weeks of margin each time.
- **Did it still slow down?** Yes.
  - After the tools spike (day 27) and Wooden Huts, nothing visible changed for about 75 days except slowly growing stocks.
  - Population was flat the whole game (37 to 38 to 37).
  - Productivity rose in three steps: 1.25 on day 27, 1.38 on day 104 and 1.48 on day 134.
  - From about day 40 the game is mostly `advance --until-event`, with chores in between: switching toolmakers, changing winter coal and answering events.
