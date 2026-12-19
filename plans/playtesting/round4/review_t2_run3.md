# Review run 3 (seed 1212, Farmlands, Chieftain, run3.json): LOST at day 149 (Year 12, summer day 6) to rebellion

## 1. Story
I opened with the best start of the three runs: kept the 100 wood, built hunting cabin and lumberjack, researched shavings, bowyery and quarrying on day 1, staffed a library, armed 5 iron spears, built a stone weapon maker and a bowyer. By day 70 I had 37 soldiers and army 39.8 (long bows 4 each), and 194 research earned by day 58. Then a fire halved the huts (Y9), a court intrigue "major failure" cut legitimacy by 0.09 (Y10), and happiness stayed about 0.25. Total rebellion support climbed past 1 and the village rebelled at 103%. I did worst on survival and best on army. Not fun: the rebellion came with no way to fix it.

## 2. Potential bugs, issues, exploits
- Court intrigue choice 2 "Negotiate" (50% success, 8% major failure) rolled major failure at Y10 d11: legitimacy -0.05 for up to 180 days and productivity -4%. With support already near 0 this decided the game. The legitimacy loss lasts 180 days, much longer than the 60-day effect of the event itself ("Decrease local legitimacy by 5% for up to 60 days"). Expected the loss to be short.
- Rebellion triggered at 103% only after total rebellion support exceeded 1 for 5 days (it sat at 1.00 to 1.04, no rebellion for 4 days, then rebelled): no clear warning how long you have. The only message was "at risk of rebellion" 40 days before.
- Fire (Y9 d4): mud huts 40 to 20, 10 homeless, pop 37 to 29 in a few days. Same as run 2 and 1: fire can destroy half the housing; `build mud huts` with labour time fixed it.
- Soldier cap: army shrinks when pop drops ("1 soldiers handed in their weapons"). Also soldiers cannot exceed population.
- Privileges: swapping noble -1 for citizen +1 cost -0.15 legitimacy and made support -0.2, and clergy +1 (with noble -1) -0.18. So noble privileges are the only lever, and they are already maxed: there is nothing to do when support is low except raise rations, which the village can't afford.
- Automatic checks: nothing new reported.

## 3. Difficult, unclear, annoying
- Same as before: wood limits everything; coal at 0 every winter; treasury ~0 after Y4; food stock stays 0 all game (actual food ration 0.6-0.7 while I asked for 0.7-1.0).
- I could not see the rebellion clock: "Total rebellion support" shows +0.05/day but the risk threshold behaviour (random? at 100%?) is not explained.
- There is no way to raise happiness other than rations (and wooden huts, which cost 100 wood I could not afford, +0.15).

## 4. Should have been clear from the start
- Happiness of ~0.25 with legitimacy 0.65 means support is barely positive; any event that drops legitimacy by 0.05 starts a rebellion countdown.
- Wooden huts give +0.15 happiness, which is the only cheap structural support source, and costs 100 wood at the start when I had it. In run 2 I bought it and kept support above 0.13 for 20 years. In run 3 I skipped it to save wood for buildings, and that killed me.

## 5. Learnt by playing, should stay hidden
- Stone spears, bows and long bows: with all 37 villagers armed (soldiers keep jobs), army 40 by day 70.

## 6. Suggestions
- Show a rebellion countdown ("N days at this rate") and what raises support.
- Give some way to recover support at low gold (e.g. a festival costing labour or food).
- Court intrigue major failure lasting 180 days is harsh at a 8% chance; consider shorter.

## 7. Mistakes and what I did differently
- Different from run 1: kept wood, built hunting/lumber first, did not lose gold early, armed early, paid for nothing. Different from run 2: weapon maker and bowyer already on day 7 and day 46; armed everyone by day 70 (army 39.8 vs run 2's 20.9 at day 120); researched shavings/bowyery at day 0 (not day 75-130); did not buy wood for the huts.
- Result at the same days (pop, research earned, army): day 60: 36, ~195, 18; day 120: 33, ~290, 47.8 (run 2: 35, 165, 20.9); day 180: lost at 149 (last: 33, 295 earned, army 37.3); day 240: n/a. So army and research were the best of my three runs by day 120, but survival was the worst (run 2 survived to 241, run 1 to 228).
- What I got wrong: (1) skipping the Wooden Huts upgrade (happiness +0.15) to save wood; (2) letting happiness sit at about 0.25-0.29 for 80 days, with support 0 to 0.07; (3) putting all workers on production (library to 0, weapon maker to 0) instead of keeping a gold and ration buffer; (4) trusting the court intrigue "Negotiate" at 50% when I was on the edge; (5) selling the weapon surplus too late, when the rebellion was already at 100%. Better plan: run 2's opening plus run 3's military timing: buy wood and upgrade huts by day 40, then weapon maker and bowyer, then keep support above 0.15 at all times.

## 8. Automatic checks
Nothing new.

## 9. Numbers (day 149, Year 12 summer day 6)
Population 33, happiness 0.25, health 0.84, treasury 0, popular support -0.09, research about 295 earned (stock 76), army strength 37.3 (33 soldiers). Settlement LOST: rebellion at 103% on day 149.
