# Newbie notes (seed 404 farmlands easy)
D1: Farm row and Hunting cabin row both say "food daily change -14.383" - looks like stock total, not the building's output. Farm with 20 workers producing negative food?? Confusing.
D1: Food 22.6 stock at -14.4/day, coal 15.8 at -21.2/day -> I'd run out in 1-2 days. Panic. Tutorial says "try to have stockpiles" but I start with nearly none.
D1: "Harvest: Good (farm productivity +0%)" - Good but +0%? 
D1: Labour time 1001, Research 1000 - huge numbers vs everything else; unclear what units.
D1: Mud Huts 40 "excess 3" but pop 37 -> ok guess that's housing.
D1 character: no idea what diplomacy/strategy/administration actually do in numbers. "Administration efficiency 0.9" - what is it? Typos: "Pesant", "Succesful". Picking Chieftain because "good all-rounder for early game".
D1: Noble privileges already 4/4 (tutorial said to begin with extensive - already done, nice), but "Decrease productivity by 10%" not mentioned in tutorial.
D1: Starting stock = exactly one day of full-ration food (tooltip shows it). So day-1 warning was real: full rations = starvation in ~2 days. Tutorial's 0.6 advice is mandatory, not optional, it seems.
D1: Setting rations instantly changed "stock" numbers (food 22->39) because stock shown includes today's change. Surprised.
D1: Happiness tooltip has two lines both called "Happiness from coal" (one +0.13, one x0.89). Confusing.
D1: Upgrading huts took all 100 wood; then "build farm" failed (needs 5 wood). Wood production exactly = kiln demand so wood stays at 0 -> I can't build anything! Nothing warned me upgrade would starve me of wood.
D1: Rations 0.6 dropped happiness 0.53->0.41 and health 1.3->0.96 instantly(targets).
D6: Already Summer on day 6! Seasons are 5 days?? Year = 20 days? Nothing told me. Ideal coal dropped to 0.5 in summer (only noticed by accident).
D6: "Population rate of change 1.00054" - is that per day multiplier? unclear.
D11: Winter on day 11 (no autumn?). Ideal coal jumped 0.5 -> 1.5 and coal stock hit 0. "advance 5" did NOT stop or warn me when coal ran out. No message at all. Health target dropped to 0.55, happiness target 0.26. Big gotcha: summer coal surplus made me move kiln workers away, then winter came 5 days later.
D11: Health tooltip: "Health from food: 0" addition AND "Health from food: 0.96" multiplication - same naming problem.
D13: Year 2 started at "day 13" - a year is 12 days (Spring 5, Summer 5, Winter 2?). Day counter resets each year so "Day 1, Spring, Year 2". Never explained. Harvest rolls once per year: Very Poor -25%.
D13: "Harvest this year: Good" in the top bar on D1 meant +0%, so "Good" is the baseline. Odd wording.
D13-22 (Y2 D1-10): Winter came again on Y2 D10 and I didn't notice; coal -10.6/day with 3.4 left. Nothing stopped "advance 9" at the season change. Note year-1 winter began on D11, year-2 on D10? Seasons maybe not fixed length.
Y2D10: "Actual coal ration: 0.68" while my ration is 0.45 -> "actual" is ideal*ration, not a fraction. Same word "ration" means two different scales. Confusing.
Y2D10: Top bar now "Bankrupt in ~11 days" - good warning. 1 unemployed appeared (pop grew 37->38) but advance didn't stop for it this time.
Y2D10: To stop buying wood there's no "buy wood 0"; you must "sell wood 0.03". Not obvious; found via help text "Buying more first sells less".
Y2D10: Lumberjack build cost went 40 -> 46 wood (scales with size?) - the cost on the buildings list changed silently.
Y3D1: popular support tooltip text "Added diplomacy scaled by  with scale 0.1 0+0.06 -> 0.06" - garbled.
Y3D1: Harvest message says "Excellent (+15%)" while top bar says "Great". Two names for one thing.
Y3D5: Event "rats in storage ... will last for 1 days and has following effects:" then nothing listed. Stock at 48 after it; did I lose 7? Probably.
Y3D8: Oh there IS an autumn. Seasons ~3 days each, 12-day year. In year 1 I jumped over it with advance 5 so never saw it.
Y3D8: Health tooltip has unnamed lines "Addition with -0.35" and terms "Exponentiated demand prop", "S curve demand prop", "Mult offset" - jargon, a newbie cannot read these.
Y3D9: "inspect ideal coal" (the exact label on screen "Ideal Coal") is ambiguous -> lists rations/coal/ideal and rations/coal/demanded. README said screen names work.
Y3D12: Warm spell still says "will last for 6 days" 3 days after it started - no countdown shown.
Y4D1: Population growth ~0.05%/day even with health 0.84 -> pop basically static (37->38 in 37 days). As a newbie I expected the village to grow; unclear what levers grow it.
Y4D8 (seed 404, game day ~44): Stock shows Wood 53.39 but "build tavern" (50 wood) says "You need 0.528 more wood". The shown stock already includes today production; builds use the turn-start 49.47. Displayed number is not what I can spend. Looks like a bug to a player.
Y4D9: Built tavern, staffed it: produces 0. Only by digging 3 levels into the tooltip I found it needs beer (7.33/day). Neither the research text ("Unlock tavern") nor the build cost nor the buildings list says it consumes beer (kiln shows "Need 0.815 wood per worker", tavern shows nothing). Wasted 50 wood + 2 workers. Also "Beer ration 1 / actual 0" appeared in rations - does lack of beer hurt?
Y3D8: "assign apothecary 2" replied "Done." but only 1 person was placed (only 1 was free). Found out 1 year later. Should say "only 1 placed".
Y5D8: Brewery: 3 workers -> 11 beer, uses ~2.2 food (only visible via food demand change). Beer gives +0.11 happiness directly. Brewing was cheap (35 research) and is a much better first happiness step than Tavern, which needs beer anyway. Tutorial suggests huts but not this.
Y5D10: Event "merchant boom: Increase trade factor by 0.3" - what is trade factor? Prices narrowed a bit, I guess that is it.
Y6D1: Everyone is employed in subsistence (farm/kiln/lumber); a Very Poor harvest forced me to pull brewery staff. No spare people for library/tavern, population static at 38. I do not see a way to break out; not clear what the intended growth path is.
Y7D1: buildings list said "Mud Huts: Build costs 30 labour time" (no wood). After upgrading to wooden huts, building more needs ~26 wood. Makes sense but was not shown until I tried.
Y8D3: Hunting cabin = ~1.45 food/worker vs farm ~0.95 (farmlands terrain!). Built a 2nd cabin and moved farmers: food went up. Surprising that the "farm" is the worse food building on Farmlands.
Y8D9: Miracle "+0.2 happiness for up to 18 days" is actually decaying (0.11 after 8 days) - "Duration factor". Fine once seen, but the event text implies a flat +0.2. Also "S curve with speed 2.5 and midpoint unnamed variable and  with exp 0.75" in tooltip - garbled.
Y9D6: "dry hunting lands" -50% hunting for 8 days right after I moved people to hunting cabins. Constant reshuffling of workers between farm/hunt/brewery each season is the main activity; it is tedious via assign, and there is no "what if" preview other than inspecting change after each assign.
Y9D10: Fire event: -2 population, -1 library size, no choice. It killed 2 of my hunters (3->1) silently; jobs changed without a message about which building lost workers.
Y10D1: Trade agreement "60 coal for 18 wood each year" accepted, but nothing says WHEN in the year it is delivered; nothing happened on day 1 or 2, no line in coal/wood change tooltips. Valuation (neighbour wants equal market value) only learnt from the refusal message - that was a nice clear refusal though.
Y11D1 (day ~121): Trade cancelled: "Village 1 could not deliver 60 coal". Delivery happens on Spring D1, i.e. right after winter when coal is lowest (I had 46). Nobody told me when delivery happens or warned me beforehand. Whole agreement just cancelled, not partial delivery.
Y11D3: Wolf attack event: choice 2 "There is a 70% of success" (missing "chance"), success effect is only "cannot fire for 144 days" + an empty line; 9.9% major failure; the other ~20% outcome not described. Also the "do nothing" malus (-0.05) - does hunting avoid it? Unclear. Also -2 population: who died / which jobs?
Y11D3: Rolled "failure" (not success, not major failure) - no effect was ever described for plain failure, so I do not know what it cost me.
Y11D3: Dirt paths: "Excess dirt path access: 0" on the main screen never told me I was short of roads (pop 37 vs 20 access). Building one more (20 labour only, I had ~690 labour idle the whole game) gave +2% productivity. Should have been obvious from day 1; "excess 0" reads as "fine". The huge labour stock was idle all game.
Y13D4 (day ~148): Crop blight choice 2 "Decrease size of farm by 2" halves the blight, and I rebuilt a farm level immediately for 5 labour + 5 wood while blight still active. Choice 2 is basically free -> always correct. Exploit/balance.
