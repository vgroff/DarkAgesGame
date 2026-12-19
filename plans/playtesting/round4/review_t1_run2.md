# Review run 2 (seed 1212, farmlands, Chieftain, default difficulty, 241 days)

## 1. Story
Same village, but I went for the free army first: three hunting cabins on day 1, a bowyer by day 6, long bows for every soldier. Army 29 at day 28, 89 at day 66, 152 from day ~120. Two bandit raids were beaten without losses. But the economy stayed at subsistence: treasury 0 almost all game, wood 0 from year 7, support around 0 to 0.1. Safer than run 1, still not fun after the army was capped.

## 2. Potential bugs, issues, exploits
- Soldiers cost nothing and keep their jobs, and soldier count is capped by population, so army strength is just 4 x population (long bows). Cheap to the point of making the army score trivial (known: soldiers cost nothing).
- Bows: disarm short bow returns the bow, so upgrading short -> long bows is free apart from bow count. Works as intended but exploitable for scoring.
- Auto-assign is off by default, so 3 nomads taken in (day ~86) sat unemployed for ~40 days without any warning except the "Unemployed" count in status. A warning/default-on would help.
- Checks day 118 (below).

## 3. Difficult, unclear or annoying
- As in run 1: commands got slow (~25 s each by year 10), the game runs out of any gold source once stone, iron and bricks are sold, and wood is the hidden bottleneck (kiln, lumberjack jobs capped at 6 until you build another size).
- Treasury "0(0)" hides that income and spending cancel out: spending is capped by gold, so a buy setting silently does nothing.

## 4. Should have been clear from the start
As in run 1 (stone/iron/bricks are the only early gold; labour time and wood limit building; soldiers capped at population).

## 5. Learnt by playing, should not be spelt out
Long bows (4 per soldier for 5 bows) are the best use of bowyer output; battle: skirmish, move in, clash x3 won easily at strength 89 vs 5 bandits.

## 6. Suggestions
- Add a way to earn gold or surplus beyond the starting stock; after the stock is sold nothing grows. Productivity techs cost 150-400 and the library gives 1.7/day.
- Cap or price the army: 38 soldiers = 153 strength for 2 bowyer workers is too cheap relative to GDP and research.
- Warn when workers are unemployed.

## 7. Mistakes and second run
Compared with run 1 (day 241 numbers):
- Army 153 vs 87 (day 60: 89 vs 0; day 120: ~125 vs 0; day 180: 153 vs ~40). Worked.
- Research earned (stock minus start 1000, plus what I spent): I spent ~630 early, so stock 734 means ~365 earned, versus ~290 in run 1. Slightly better.
- Population 39 vs 35; treasury 0 vs 0; support -0.01 vs 0.09 (worse); happiness 0.23 vs 0.30 (worse).
- Did differently: ration 0.8/0.7, no upgrade of huts, 3 hunting cabins on day 1, bowyer early, spent the starting research on useful lines, fought raids, took nomads. 
Still wrong: sold the stone and iron for bread/wood within 30 days again and ended with 0 gold; never built the lumberjack's third size, so wood stayed at 0 and the kiln starved (coal short, low happiness); forgot auto-assign; never built a second library or reached any productivity tech, so GDP stayed flat (about 38 people at 0.85 productivity). Next time: keep gold reserve, second lumberjack size first, auto-assign on from day 1.

## 8. Automatic checks (new)
- [error] day 118: shares of goods: food for citizens is 0.05 left over, expected nothing, as they did not get everything (want 25.90, 14.90 available).
- [error] day 118: same for coal for citizens (0.06 left over; want 29.14, 18.58 available).
Nothing else new (same "population changes first" style warnings as run 1).

## 9. Numbers
Day 241 (Year 21, Spring day 1). Population 39, happiness 0.23, health 0.81, treasury 0, popular support -0.01 (below zero, no rebellion seen), army strength 152.9 (38 soldiers), research stock 734. Settlement not lost.
