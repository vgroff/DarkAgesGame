# Review: newbie tester, seed 404, Farmlands, easy (156 days / 13 years)

## 1. Story
I took the Chieftain preset, followed the tutorial (rations 0.6, Wooden Huts), and spent the whole game in a subsistence loop. I kept moving the same ~37 people between the farm, the hunting cabins, the kilns, the lumberjacks and the brewery to keep up with harvests, winters and events. The population went 37 -> 39 -> 36 (fire -2, wolves -2), happiness stayed at about 0.35-0.45 and the treasury fell from 30 to 13. I never lost control, but I never grew either. It was not hard after the first two winters. It was not very fun: from about day 60 on, every 12-day year was the same reshuffle, and I could not see how to break out.

## 2. Potential bugs, issues and exploits
- **The stock shown is not the stock you can spend** (seed 404, Y4 D8 = day ~44). The screen showed `Wood: 53.39`, but `build tavern` (50 wood) was refused with "You need 0.528 more wood". The tooltip shows that 53.39 = turn start 49.47 + today's production. Builds use the turn-start figure. I expected to be able to spend what the screen shows, or for the screen to show the spendable amount. It also confused me on day 1: setting rations changed the "stock" (food went from 22.6 to 39.1) without any time passing.
- **`assign X N` says "Done." when it only partly works** (Y3 D8, `assign apothecary 2` with 1 free person). It placed 1 person and reported success. I only noticed a year later.
- **Exploit: the crop blight "destroy fields" choice is free** (Y13 D4, day ~148). Choice 2 takes 2 farm levels and halves the blight. I rebuilt both levels straight away for 5 labour + 5 wood each, while the blight was still active. So choice 2 is always correct. Blight came 4 times in 13 years.
- **Balance: hunting cabins beat farms on Farmlands.** Hunting is 1.45 base x 1.1 (Foresters) = 1.47 food per worker, with no harvest effect and no limit I could find. A farm gives about 0.95-1.0 per worker, and less in Poor or Very Poor years (I had 5 of those in 13). Moving farmers into extra cabins always raised food. The only counter was a "dry hunting lands" event (-50% for 8 days).
- **Wolf event text** (Y11 D3): "There is a 70% of success" (the word "chance" is missing). The success effect is followed by an empty line. Only success (70%) and major failure (9.9%) are described. I rolled plain "failure" and never learnt what it did.
- **Garbled tooltip text**:
  - "Added diplomacy scaled by  with scale 0.1 0+0.06 -> 0.06" (popular support).
  - "S curve with speed 2.5 and midpoint unnamed variable and  with exp 0.75: 0.4 -> 1 0.4" (happiness, general productivity).
  - Unnamed lines such as "Addition with -0.35" (health).
- **Event durations do not count down.** "Warm spell will last for 6 days" still said 6 days three days later. The same happened with "dry hunting lands".
- **Two names for the same harvest:** the top bar says "Great", the message says "Excellent (+15%)".
- **Typos:** "Pesant upbringing", "Succesful merchant", "instantanousely" and "they drift" ("Some variables they drift") in the tutorial, "maneouver" in the README example.

## 3. Difficult, unclear or annoying things
- **The calendar.** Nothing says a year is 12 days with seasons of about 3 days. On day 6 it was already Summer, and on day 11 Winter. Because I used `advance 5`, I skipped autumn entirely in year 1 and thought there was none. The date restarts at "Day 1" each year, so I could not tell how many days had passed (`inspect game clock` does tell you).
- **Winter coal with no warning.** Ideal coal is 0.5 in summer, about 1.0 in spring and autumn, and 1.5 in winter. In summer the coal surplus made me move kiln workers away. Five days later it was winter and coal was at 0 (Y1 D11). `advance 5` did not stop when the season changed or when coal ran out, and no message was posted. Health fell towards 0.55 and happiness towards 0.26. The same thing nearly happened again in Y2 D10 and Y9 D10. A "Winter starts in N days" line, or stopping at the season change, would fix this.
- **The start is a starvation trap.** You start with exactly one day of full-ration food (the tooltip says "One day of food to start with") and coal at -21/day. At full rations you starve on day 2. The tutorial presents 0.6 rations as advice for the "struggling" player, but on easy it is required from minute one.
- **The building rows on the main screen show the stock's total change, not the building's output.** "Farm 20/20 · 🌾 daily change: -14.383" and "Hunting cabin 3/3 · 🌾 daily change: -14.383" are the same number. At first I thought my farm made negative food.
- **The tavern needs beer, and nothing says so.** Research says "Unlock tavern". The buildings list says "Output resource: entertainment" and gives a cost. For kilns it says "Need 0.815 of wood per worker", but for the tavern it lists no input. I built and staffed it, and it produced 0. Only three levels down the tooltip did I find "Needed Beer demand from tavern: 7.33". That wasted 50 wood, which was a quarter of my wood for the whole early game. The brewery's food use is hidden the same way (about 2.2 food/day, visible only as higher food demand).
- **"Ration" means two scales.** "Coal ration (% of ideal): 0.45 · Actual coal ration: 0.68". I set 0.45 and "actual" was higher, because "actual" is ideal x ration, not a fraction. The two words read as if they were the same quantity.
- **Wood is the real bottleneck, and the tutorial's first tip spends all of it.** Upgrading to Wooden Huts costs 100 wood, all the wood you have. Wood production exactly equals kiln demand, so wood then sat at 0 and I could not build even a farm (5 wood) for days. Nothing warned me.
- **"Excess dirt path access: 0" looks like "fine", but it means "short".** I had 37 people and 20 path access for 130 days. One more Dirt Paths costs 20 labour, no wood, and gave +2% general productivity. Meanwhile 700-1000 labour time sat unused all game.
- **There is no "stop buying" command.** `buy wood 0` is refused ("has to be a number above 0"). You must `sell wood 0.03` to cancel a purchase. I found this from the help line "Buying more first sells less".
- **Trade agreement timing.** "Each year you deliver..." does not say when. It turned out to be Spring Day 1, right after winter, which is exactly when coal is lowest. My 60-coal deal was cancelled on the first delivery: "could not deliver 60 coal", with 46 in stock. There was no warning beforehand and no partial delivery.
- **Population barely grows.** The growth rate was +0.05%/day with health at 0.85-1.0. In 156 days, births made up for only about 1 death. Events took 4 people. I could not tell what lever grows the village, so growth felt impossible rather than hard.
- **No message says who died.** Fire (-2 people) and wolves (-2) quietly took people out of jobs: my hunting cabin went from 3 to 1 workers. I only found out by reading the building list.
- **Diplomacy, strategy and administration have no visible meaning** at character creation. I picked the Chieftain only because it said "good all-rounder".
- **The tooltip vocabulary is for the developer, not the player:** "Exponentiated demand prop", "S curve demand prop", "Mult offset", and two different lines both named "Happiness from coal" (one +0.13, one x0.89) in the same tooltip. The same applies to "Health from food".
- `inspect ideal coal` (the label on the screen) is ambiguous, although the README says screen names work.
- The "merchant boom: Increase trade factor by 0.3" event: "trade factor" is never explained.
- Event effects shrink over time (the miracle's "+0.2 happiness for up to 18 days" was 0.11 after 8 days), but the event text reads as a flat bonus.

## 4. Things I learnt that should have been clear from the start
- A year is 12 days, there are four seasons of about 3 days, and the harvest is rolled once a year on Spring Day 1.
- Coal demand per season: ~0.5 summer, ~1.0 spring and autumn, 1.5 winter. You must stockpile coal in summer and autumn.
- 0.6 rations are mandatory on day 1, not optional, because starting stock is one day of food.
- The stock on the main screen includes today's production. Spending uses the turn-start amount.
- Building rows on the main screen show the whole stock's change, not the building's output.
- Each building's inputs: the tavern needs beer, the brewery needs food, the apothecary needs nothing. These should be in the build and research text.
- Path access below population costs productivity. "Excess 0" means you are short.
- Trade agreements are delivered on Spring Day 1, and the whole agreement is cancelled if you are short.
- How to cancel a market purchase (sell the same amount).
- Rough output per worker: farm ~1 food, hunting ~1.45 food, kiln ~2.7 coal using ~0.8 wood, lumberjack ~0.9 wood, brewery ~3.7 beer. The buildings list shows this per worker, which is good, but the main screen does not.

## 5. Things I learnt by playing that shouldn't be spelt out
- Brewing (35 research) gives +0.11 happiness directly through beer. It is a better first happiness step than the tavern.
- You need to shuffle workers between seasons: kilns before winter, farm and hunting after a bad harvest.
- Neighbours accept trades only at about equal market value. The refusal message ("worth 13.67 to it, and what you ask for 38.41") was clear and a good way to learn this.
- Cutting noble privileges is a trap early: it drops legitimacy by 0.15 and pushes happiness + legitimacy below 1. Previewing before you confirm is a nice design.

## 6. Suggestions and recommendations
- Make `advance N` stop when the season changes, or at least before winter, and post a message when a stock hits 0.
- Show the season length and the coal need per season on the main screen, for example "Winter in 3 days (coal x1.5)".
- Show the spendable (turn-start) stock, or let builds use what the screen shows.
- Show building inputs in research unlock texts and in `buildings`. For example, "Tavern: needs 3.7 beer per worker".
- On each building row, show its own output instead of the stock's total change.
- Make `assign` report how many people it actually placed.
- Give the market an explicit "stop" (`buy wood 0`).
- Trade agreements: say the delivery day, and warn a few days ahead if you cannot deliver.
- Rebalance the crop blight "destroy fields" choice (make rebuilding expensive, or block it during the blight), and look at hunting vs farm output on Farmlands.
- Rename the tooltip terms into plain language, and give the additive and multiplicative halves different names ("Happiness from coal (base)" / "(multiplier)").
- After "Rolled failure", describe what the failure did.
- Make the tutorial more direct for easy mode: state that the starting stock is one day's food, say that the hut upgrade uses all your wood, and point to Brewing and Dirt Paths as cheap early wins.

## 7. Automatic checks
Nothing new. The 5 findings (food and coal day-change warnings on days 19 and 66, event effect sizes on days 32 and 84) are all marked "known".

## 8. Numbers (from `status`, game day 156 = Year 14 Day 1, Spring)
Population 36, happiness 0.40, health 1.0, treasury 13.86, popular support 0.21. I did not lose the settlement.
