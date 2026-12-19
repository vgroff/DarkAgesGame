# Review run 2 (seed 1212, Farmlands, The Chieftain, played in run2.json, 241 days, survived)

## 1. Story
Same village as run 1, but I kept 100 wood by building a hunting cabin and lumberjack first and selling stock slowly. I kept treasury above 0 until Y6, paid one bandit off, then built a stone weapon maker and armed 29 soldiers, beating a 7-bandit raid with 1 loss. A fire burned the library (Y9), a winter famine at Y11 cost 4 people (my own mistake: I moved farmers to lumber), and wood and coal stayed the limits. I survived to day 241 with 35 people, about 34 army strength and little research. Better than run 1, still no surplus. Hard, not much fun.

## 2. Potential bugs, issues, exploits
- Fire (Y9 day 4) destroyed the whole library (size 1 to 0) and all workers there, and I could not rebuild it for 90 days because it costs 35 wood and wood was my bottleneck. Same pattern as run 1: fires wipe out single buildings and housing, at no cost and with no warning.
- Bandit numbers: at army 0 there were 5 bandits, at 6.15 they were 6, at 20.9 they were 7. They seem to scale with my army, so a bigger army does not make raids easier. (Guess.)
- Soldier cap: "There can't be more soldiers than people". Fine, but it means army strength is capped by quality per soldier, and I had no way to see this before it blocked me.
- Automatic check (error): day 186, shares of goods: wood for charcoal kiln is 0.22 left over, expected nothing, they want 4.75 and there is 2.83 for them (same kind as run 1's day 58).
- Same as run 1: events with no choice are hidden by `read` (merchant boom, fire).

## 3. Difficult, unclear, annoying
- Everything is zero-sum: food, coal and wood all sit at about 0 net, so every extra building has to take workers from food or coal. Wood is limiting (kilns burn what the lumberjack makes), so adding a library, bowyer or weapon maker means starving the kilns. Coal went to 0 each winter in every year.
- Auto-assign on meant my reassignments (e.g. `assign farm 20`) were undone, and off meant people sat unemployed for 12+ days without any message. Easy to waste 4 workers (I did, Y18).
- `assign` by exact number reports "Only 2 of the 5 people could be put to work" but then the others silently go unemployed.
- Weapon stock: 28 stone weaponry I could not use because soldiers can't exceed people.
- Treasury goes to 0 once start stock is sold: no income source. Selling surplus stone weaponry gave only 2.4 gold a day.

## 4. Should have been clear from the start
- That soldiers are capped by population, and that weapon quality (bows 2.5 and 4 per soldier) is what decides army strength.
- That you can sell weapons on the market.
- That buy/sell stay on until cancelled (I again left a purchase running and burnt 100 gold on wood in 5 days).

## 5. Learnt by playing, should stay hidden
- Arming everything before a raid and fighting: 21 stone spears (0.6 each) beat 7 bandits (strength ~9) with 1 loss.
- Using start stock (stone 100, bricks 100) as the gold source in the first 20 days.

## 6. Suggestions
- Give a slow income (tax, or neighbour trade) so a gold buffer exists for tribute and crises.
- Warn when workers are unemployed for several days, and when fire destroys a building, say which.
- Show the soldier cap on the army screen.
- Make wood less of a bottleneck for the first buildings (library, bowyer cost 25-35 wood each while the whole village makes 0.5 wood net per day).

## 7. Mistakes and what I did differently
- Different from run 1: I kept the 100 wood and built a hunting cabin and lumberjack first (bought food with the sold stock); I bought wood once with gold to upgrade the huts (happiness +0.15 from wooden huts, which let support stay above 0.1); I armed soldiers and paid tribute once; I did not lose the settlement; pop stayed 31-38 instead of falling to 16.
- Numbers (my own estimates, only research and army exact): day 60: pop 37, research ~490 stock (I had earned about 110), army 0 to 6.15 (armed at day 49); day 120: pop 35, research earned about 165, army 20.9; day 180: pop 31, research earned ~165 (the library burnt and was not rebuilt until day 187), army ~26; day 240: pop 35, research earned about 250 (stock 152 after spending 600), army 33.6. Run 1 at the same days: pop 36, 32, 27, rebel (lost day 228); army 0, 3.7, 3.7, 2.9. So better than my run 1 on survival, population and army; research about the same.
- How the others' measures influenced me: I saw that t1 and t3 had 87-89 army at day 240 and pop 34-35, and t3 had 519 research. That made me go for army (stone weapon maker at day ~88, bows at day ~207) and keep population up. But I still got only 34 army, versus about 88 for them.
- What I still got wrong: (1) I did not research Quarrying-to-Stonecutting or Bowyery early (t1 and t3 had Bowyery at day 135-181, I reached bows only at day 207, and I never made the weapon maker work with more than 1 worker for long). (2) I reduced the library to 0 for 90 days after the fire and did not prioritise wood for rebuilding it; research is where I fell behind t3 (519 vs my ~250). (3) I moved 4 farmers to lumber in Y11 and lost 4 people to a famine. (4) I left 4 workers unemployed in Y18 with auto-assign off. (5) I again had treasury 0 for most of the game. (6) I never raised GDP: it stayed about 33, same as everyone, since no research (Productivity Incentives costs 400) was affordable. What I'd do in a third run: start with 3 library workers and a second library, research Bowyery early and make long bows with wood only, keep auto-assign on, keep coal stock above winter need before anything else.

## 8. Automatic checks
Nothing new except the day 186 error above (wood for charcoal kiln 0.22 left over, expected nothing; want 4.75, there is 2.83). Others were known.

## 9. Numbers (day 241, Year 21 spring day 1)
Population 35, happiness 0.34, health 0.76, treasury 3.9, popular support 0.17, research stock 152, army strength 33.6 (34 soldiers). Settlement NOT lost.
