# Open questions for Vincent

To go through together at the end. Each has a suggestion, so "yes" is enough of an answer. Claude's replies start with an arrow. Clear bugs are in Known Bugs in `dark_ages/knowledge.md` instead.

## Rules of the game

1. **Trying out rations on day 1 can ruin a new village.** Set the rations to 0 and back to 1 before pressing play: productivity stays at about 0.25 instead of 0.78, because health and happiness jump to their final values on day 1, and then there is too little food to recover. - oooh good catch. Maybe all villages start with 1 days worth of food/coal? Your suggestion seems good too though, a reset option on day 1, do both, maybe, what do you think?
   **→ I think both. The day of food and coal should fix the cause: people then eat on day 1 whatever the farms make. The reset button is for changing your mind about anything else. I'll do both, and check that a day of food is really enough.**
2. **Traits, culture and religion can be changed at any moment**, also in the middle of a game, for free.
   *Suggestion: only before the first day.* - agreed
   **→ Will do.**
3. **Buying while bankrupt**: the Buy button accepts it, but nothing is bought until you have gold again. You can even end up buying and selling the same thing.
   *Suggestion: refuse it, and say why.* - agreed
   **→ Will do.**
4. **Upgrading a building of size 0 is free**, as the cost is per size.
   *Suggestion: only allow it from size 1.* - wait, I think that's fine though right? You shouldn't pay to refit a building that you don't have, you pay the research and hten pay the full build cost when you build it, nno?
   **→ You're right. After an upgrade, every new size costs the upgraded price, so nothing is skipped. It stays as it is.**
5. **"Surface Mining" does nothing in the Woodlands and Mountains**, but you need it for "Deep Mining".
   *Suggestion: leave it, but say so in its text.* - sound sensible, maybe make it dynamic
   **→ Will do: the text will look at which buildings you have.**
6. **Research after a rebellion**: the new faction starts with an empty research tree, and pays again for what the settlement already has. A settlement that joins a faction doesn't get the faction's earlier research either. Neither matters to the player yet.
   *Suggestion: leave it until the player can gain settlements.* - have them keep the research tree of the original faction. same with joiing the faction
   **→ Will do: rebels start with a copy of the research of the faction they leave. A settlement that joins a faction gets all of that faction's research.**

## Small oddities of goods and gold

7. People who arrive overnight have already eaten that day.
   *Suggestion: fine.* - fine
8. Buying goods that don't fit in storage buys them at the high price and sells them at the low one.
   *Suggestion: only buy what fits.* - sure
   **→ Will do.**
9. At exactly 0 gold, you stay bankrupt if you were, and not if you weren't.
   *Suggestion: fine.* - fine

## Texts and play testing

10. Texts can say "Increase productivity of farm by -15%".
    *Suggestion: "Decrease ... by 15%".* - I like this
   **→ Will do.**
11. Unread messages block the screen. Should an LLM that plays through the command line have to read them first too?
    *Suggestion: yes, so that it plays the same game.* - agreedXS

## New, from the rework of the resources (17 December)

12. **Weapons that don't fit in storage are lost** when soldiers are disarmed, and after a battle. Trade deliveries that don't fit are sold.
    *Suggestion: sell these too, up to the trade limit.* - yep
    **→ Will do.**
13. **Labour time and research can be traded** with another settlement, as they count as storable.
    *Suggestion: not allowed, as you can't put them on a cart.* - agreed for labour time, research i'll allow
    **→ Will do: labour time not allowed, research stays.**
14. **Who gets scarce wood or food first.** Buildings whose product is needed by other buildings go first. That now puts the smiths and the tavern after the ones that come earlier in a chain, also if they have nothing to do with each other.
    *Suggestion: fine. If not, we could let the player set priorities.* -fine, don't worry about player priorities yet, make a note to do it laterXS
    **→ Noted under "Later Builds" in `dark_ages/knowledge.md`.**

## New, from fixing the known bugs (17 December)

15. **Homelessness and health.** The homelessness multiplier on health was meant to come early, but its priority is never read. So it also scales every health bonus added later (events, traits). Making the priority work would change the balance a little.
    *Suggestion: keep it as it plays now, and just remove the setting that is never read, so the code says what happens.* - why isn't the priority read?
    **→ A typo of sorts. A modifier only reads `customPriority`, and these pass `priority: addition`: a key that nothing reads, with the name of a type as its value rather than a number. So each modifier gets the default of its type: additions (and scaled additions) come first, then multiplications. 8 modifiers in settlement.js have it. For the scaled additions nothing would change, as they come first anyway. Only the three scaled multiplications would move to the front: health on population growth (twice), and homelessness on health. Only the last one makes a difference today: the homelessness penalty would then no longer scale health bonuses from events and traits. Which do you prefer? (a) Leave it as it plays and remove the setting. (b) Make homelessness act first, as was probably meant.** - leave as it plays I think, maybe make a note of the oddity if you think it's worth it, but mightve been intetional
    **→ Done: the unread setting is gone, nothing plays differently, and the modifier has a comment that says what it does.**
16. **A character who moves to another faction** takes the settlements along, but their research and gold stay with the old faction.
    *Suggestion: fine for now, the same as question 6 when it matters: the settlements keep what they had researched.* - fine
17. **A faction whose leader leaves** keeps that leader, and a faction can end up with no members.
    *Suggestion: a faction without members disappears; otherwise the oldest member becomes the leader. Only matters once characters can change faction in play.* - yeah something like that, or maybe we auto-generate a new leader. Don't worry too much, just make a note of it
    **→ Noted under "Later Builds" in `dark_ages/knowledge.md`.**

## New, from the automatic checks (17 December)

18. **Effects multiply each other.** A bonus is applied in the order it was added, so later multiplications change it. A trait that says "Legitimacy changed by -8%" gave -2%, "Trade factor changed by 0.3" gave 0.24, and a fire's "Happiness changed by -0.08" gave -0.065. The tooltip shows the right total, but the text of the effect promises more than it does.
    *Suggestion: keep the maths, and change the texts to say what they really do, e.g. "-0.08 before other effects". Or should additions always come before multiplications, whatever their order?*
    - I'm confused, I thought there was a priority system? If the maths is right then yeah, just adjust in tooltip
    **→ There is a priority system, and it is what does this: within a Variable, all additions come first, then all multiplications. So a fire's -0.08 happiness is added, and then multiplied by everything that multiplies happiness, which made it -0.065. The maths is right in that sense. I'll find out exactly why the legitimacy trait's -8% gives -2% before changing any text, as that one is a multiplication itself; if it turns out to be a bug, I'll fix that instead. The texts will then say how big the effect is after the rest, or that it is scaled by the rest.**
    **→ Done. The -2% was not a bug: the legitimacy bonus of the difficulty (+2 in the random games, +0.05 on Easy) is added after all other effects, on purpose (`customPriority` 50, like the other difficulty bonuses), so that the multipliers of traits don't scale it. Legitimacy was (0.1 + 0.6 privileges) × 0.95 elected kings = 0.665, + 2 = 2.665. With the peasant upbringing: 0.665 × 0.92 = 0.612, + 2 = 2.612, which is 2.0% less. Texts of amounts that are added now end in "(before multipliers)", e.g. "Decrease happiness by 0.08 (before multipliers) for up to 18 days"; percentages are unchanged. The difficulty bonus is called "difficulty bonus (after all other effects)" in the tooltip.**
19. **Goods lost without a word.** A downgrade destroyed 281 iron tools, and disarming soldiers into full storage lost their bows (that last one is now sold, question 12). Neither text says so.
    *Suggestion: say it in the text of the button and in the message log, with the amount.* - sure
    **→ Will do.**
    **→ Done. Upgrade and Downgrade say "Destroys the stock of iron tools: 281, less what is used today" (the exact amount is only known afterwards), and the message log then says "Downgrading the Blacksmith (Iron) of Village 1 destroyed 279.5 iron tools", without a pop-up. Demolishing a storage says which goods no longer fit, and that they are sold as overflow up to the trade limit at the end of the day and the rest is lost. I found no other goods that disappear without a text: overflow is shown in red, rats and bandits have their own texts.**
20. **Research can unlock a building that your terrain doesn't have**, such as the coal pit.
    *Suggestion: the same as question 5: the text says so.* - sure
    **→ Already done with question 5: research that does nothing for your settlements says so in its text.**

## New, from building your answers (17 December)

21. **Research that only a settlement has, when it joins a faction** (question 6). It now stays on the settlement: the faction doesn't learn it, and if the faction researches it later, it isn't applied twice.
    *Suggestion: the faction learns it for free.* - sure
    **→ Will do.**
    **→ Done: the faction learns it for free, and its other settlements get it too. Each settlement remembers what it has, so nothing is applied twice.**
22. **Research has no market price, so how much is it worth in a trade?** For now, like other goods: the ideal price of the library's output, times the market's buy or sell factor.
    *Suggestion: fine as it is.* - agreed
    **→ OK.**
23. **Day 1 is now a bit easier**, as people eat fully on day 1: health starts at about 1.03-1.06 instead of a bit lower, at 37 people.
    *Suggestion: fine, that is what the stock is for.* - make the stock not too high, a reasonable amounnt for a days work, so that things are stable
    **→ It is one day at full ration for the population of the village, for food and coal only: what people would eat and burn on day 1. Nothing more.**

## New, from the settlement AI (17 December)

The AI is now about twice as good as before, and loses no settlement in the training scenarios (the auto-assign loses 12 of 36). A slow search still finds allocations about 30% better: mostly a matter of training it on the current rules, which is planned last. Details: `plans/AI_planning/ceiling_results.md`.

24. **The military part of the reward is always 0**: it counts armed soldiers, and the AI can't arm anyone. So `warlord` and `expansionist` miss part of what they are about.
    *Suggestion: leave the reward, and let the AI arm soldiers later, when it gets more decisions than jobs.* - sure
    **→ OK.**
25. **The economic reward counts inputs twice**: wood that becomes charcoal counts as wood and again as charcoal.
    *Suggestion: count only what is left over for people, the market and storage.* - sure
    **→ Will do.**
26. **The training scenarios without research have breweries, iron mines and stonecutters.**
    *Suggestion: make them respect research, like a real game.* - yes
    **→ Will do.**
27. **What does "playing well" mean for training?** One set of parameters for all rewards, or one per reward?
    *Suggestion: one per reward, so an NPC's character can choose its style; `balanced` for the player's helper.* - sure
    **→ Will do.**
28. **Don't reshuffle for nothing.** In the game, the AI should only move workers if it gains at least 5%. Measured: 2.9% of workers move per day instead of 3.7%, for almost the same score.
    *Suggestion: yes, once it is used in the game.* - probe this at least, I'm a bit concerned about the discontinuity there
    **→ Will do: I'll have it measured how often a settlement sits near the threshold and flips, and compare a smooth version (moving only some of the workers, in proportion to the gain).**

## Answered on the phone, 18 December morning: 29-75 (answers after the dash)

## New, from the command line and the bug fixes (18 December, night)

29. **Total rebellion support never goes down.** In one game it reached 0.7 by day 9, while support was negative, and then stayed there for 90 days with the "rebellion risk 70%" warning, although support was positive the whole time.
    *Suggestion: let it go down slowly while support is positive, e.g. by the same rule that makes it go up.* - (asked on the phone) it should decay over time; why does it only go up? → Because rebellion support is max(0, -support): the floor at 0 comes before the sum, so every day adds 0 or more. Decision: remove that floor, so positive support takes away at the same rate as negative support adds (the total stays floored at 0).
30. **Health can go above 1** (1.06-1.26 by day 100 in one game).
    *Suggestion: fine, if good food and an apothecary are meant to make people healthier than "normal". Otherwise cap it at 1.* - yes, fine; many numbers can go above 1, and 1 doesn't necessarily mean full or 100%, it's just a number
31. **The population barely grows**: 40-41 people for 100 days, with 9-10 free homes, at 1.0006 per day.
    *Suggestion: look at it with the LLM playtests first, as balance.* - let's talk more about this later, with 39
32. **Immigration in the population change.** The comment says immigration × (1 + growth) − decline, but the code does (1 + growth − decline) × immigration. The same while immigration is 1, which it always is now.
    *Suggestion: decide when immigration is used; until then, make the comment say what the code does.*
33. **The two coal mines in the Mountains look the same on screen.**
    *Suggestion: call the terrain's one "Mountain coal mine".* - yes, Mountain coal mine
34. **If your own village rebels**, its new NPC leader doesn't research; only Village 2 does.
    *Suggestion: every NPC-led settlement researches.* - yes, every NPC-led settlement researches

## New, from the first LLM play test (18 December, night)

Summary of the play test: `plans/playtesting/round1/results.md`.

35. **Buying with no money.** With 10 gold, buying several goods at once took the treasury to -124 in one day, and everything arrived. You said overspending for a day is fine.
    *Suggestion: allow it, but only buy as much as the treasury plus today's income can pay; the rest waits.* - can't spend past 0: buying stops at the treasury plus today's income (with 58)
36. **Soldiers are free**: they keep their jobs, cost nothing per day and don't come out of the population. 62 soldiers in a village of 80, all still working.
    *Suggestion: an armed soldier doesn't work (he leaves his job), so an army costs production.* - keep it for now (it is on the list for later)
37. **The stock on screen is the end of today, but building checks the start of today.** All four testers tripped over it.
    *Suggestion: building and upgrading may use what the screen shows, as long as the stock doesn't go below 0 at the end of the day. Or: show "available now" next to the stock.* - yes, building and upgrading may use the stock shown, as long as it doesn't go below 0 at the end of the day
38. **Seasons and winter are never explained.**
    *Suggestion: the top bar says "Winter in 3 days (coal ×1.5)", `advance` stops at a new season, and the tutorial says that a year is 12 days.* - yes, all three: the top bar countdown, advance stops at a new season, and the tutorial line - (Vincent, later: on dying in the winter, players need to set rations to save coal and food in the summer, so they can use it in the winter. → That's the intended play; the countdown "Winter in 3 days (coal ×1.5)" should make it visible ahead of time. Also a check for the AI and the next testers.)
39. **The game stalls after about 60 days**: little growth, research runs out after the first 1000, gold has no use.
    *Suggestion: a separate design document from me with options, for you to choose from (e.g. growth from free housing and food, a research source, things to spend gold on).* - let's talk more about this later. (Vincent: research comes from the library, no? → Yes; the testers meant it is slow: about 1.3 a day per library worker, so a 400 research takes ~300 worker-days once the 1000 starting research is spent.) - (Vincent, later: from playing it myself, the way to progress is to get 1, maybe even 2 workers into the library as early as possible, while keeping the population healthy, productive and not rebelling. → None of the testers aimed for that, which may explain "research dries up". Use it when we discuss this, in the testers' brief as a hint to test, and as a check for the AI: does it learn to staff the library?)
40. **Hunting beats farming**, 1.5 against 1.0 food per worker, in every terrain.
    *Suggestion: hunting cabins get diminishing returns per worker, or a smaller maximum size, or game runs out when hunted hard.* - keep it (or rebalance the numbers later)
41. **Crop blight's "destroy fields" is free**, as you can rebuild at once.
    *Suggestion: the destroyed fields can't be rebuilt until the blight is over.* - keep it
42. **A trade agreement keeps the rate at which it was accepted.** The neighbour accepted 100 coal for 100 research on a day coal was dear, and kept delivering when it was cheap. Also, it is cancelled without warning if you are a little short.
    *Suggestion: the NPC judges it again each year before delivering and cancels it, with a message, if it no longer wants it; a warning a few days before delivery if you can't deliver.* - yes: the neighbour judges it again each year before delivering and cancels with a message if it no longer wants it; a warning a few days before a delivery you can't make
43. **Low food rations cost little**: at 0.4, happiness falls from 0.60 to 0.54, and productivity stays the same, as health only hurts below about 0.5.
    *Suggestion: look at it again after 39, with the AI and testers.* - keep it
44. **Hidden inputs**: the tavern needs beer and food, the brewery food, and nothing says so before you build.
    *Suggestion: the build and research texts list the inputs per worker. (A text change: I'll do it unless you say no.)* - yes, do it

## New, from building answers 18, 19 and 21 (18 December, night)

45. **The -8% legitimacy trait gave -2%** because of the difficulty bonus: legitimacy = (0.1 + 0.6 privileges) × 0.95 elected kings + 2 difficulty. The +2 comes after all multiplications, like the other difficulty bonuses, so -8% only shrinks the 0.665 below it. Texts of added effects now say "(before multipliers)", and the bonus is called "difficulty bonus (after all other effects)".
    *Suggestion: keep the difficulty bonus after the multipliers, as now.* - yes, keep the bonus after the multipliers
46. **Demolishing a storage**: goods that no longer fit are sold up to the trade limit, and the rest is lost. The button now says how much.
    *Suggestion: keep it, now that it is said.* - yes, keep it
47. **Typos in trait names**: "Succesful merchant", "Pesant upbringing" (also "instantanousely" and others in the tutorial). The names are also used to find traits, e.g. in scenarios.
    *Suggestion: fix the spelling everywhere. (A fix: I'll do it unless you say no.)* - yes, do it

## New, from the AI work on 24-28 (18 December, night)

The retraining works on scenarios it never saw: `balanced` went from 0.03 to 0.20 on day 0 there, and lost games from 6 of 36 to 3. Details in `plans/AI_planning/ceiling_results.md`.

48. **The trained AI puts nobody on the construction site**, as no reward values labour time, so in a real game nothing would get built.
    *Suggestion: give labour time a small value in the rewards, so the AI learns how much to keep.* - yes, give labour time a small value in the rewards
49. **The "advanced" training preset has iron tools and weapons but no mining research**, so there is no iron.
    *Suggestion: add Surface Mining and Deep Mining to it.* - yes, add Surface Mining and Deep Mining
50. **The dead zone (question 28).** Gating on the gain doesn't work: the AI's own rating of a plan disagrees with its plans on 28% of days, and every such gate lost 8 more villages of 72. Most moves (88%) happen on the first day of a season, which a dead zone shouldn't block. A smooth rule works: make all planned moves but 1% of the people (in villages under 50, that leaves nothing out). It cuts back-and-forth moves from 12.6% to 2.1% of all changes, for a loss of 0.001 in score.
    *Suggestion: use that rule when the AI is hooked into the game.* - yes, use the smooth rule when the AI is hooked into the game
51. **Separate parameters per reward barely differ yet** (at most 0.04 apart): all rewards want the same healthy village for now.
    *Suggestion: keep them, as decided; styles will show once the AI can arm soldiers and the rewards differ more.* - yes, keep them
52. **The building rows of the web game show the daily change of the whole stock of their good**, so the farm and the hunting cabin both show "-17.1". Three testers read it as the building's own output. The command line now shows both.
    *Suggestion: the web game shows the building's own production on its row, and the stock's change only with the stock.* - show both on the building's row: its own production and the stock's change

## New, from fixing the bugs of play test round 1 (18 December, night)

53. **Strategy in battle.** Army strength shows (soldiers × 1.2) × strategy, e.g. 27, but the battle uses only soldiers × 1.2, e.g. 21.6. The design document says strategy should count in battle too.
    *Suggestion: the battle uses it, as the design document says.* - yes, the battle uses strategy, as the design document says
54. **Goods that the market doesn't list are still sold when they overflow**, e.g. stone bricks after demolishing a storage: 10 gold became 144 in one go. The Trading tab doesn't show those sales; only the treasury tooltip does.
    *Suggestion: show them in the Trading tab.* - yes, show them in the Trading tab
55. **Court intrigue**: a major success had no cooldown at all; it now has the 84 days of a plain success.
    *Suggestion: fine.* - fine
56. **Rats** said they ate "0 units of food" when the stock was empty. They now only come when there are at least 5 food in store.
    *Suggestion: fine.* - fine

## New, from the second LLM play test (18 December, night)

Summary: `plans/playtesting/round2/results.md`. Three testers (war and raids, market and trade, Woodlands to win); the clear bugs they found are being fixed.

57. **Bandits copy the size of your army.** Above a minimum of about 10-15, the enemy is as strong as you: 23 soldiers (24.6) met 22, 70 soldiers (66) met 66.2 and lost 12 people instead of 3. So the best army is just above the minimum, and a bigger one only loses more people.
    *Suggestion: bandits scale with your population or wealth (and maybe time), not your army, so an army pays off.* - keep scaling on your strength, but non-linearly, so that a larger army does pay off somehow (e.g. enemy = minimum + your strength to a power below 1)
58. **Debt costs nothing.** Buying beyond the treasury (10 gold bought 117), paying a tribute you can't afford (30 with 27), and the rebels' "half your gold" (takes 0 and leaves the debt). Bankruptcy only stops market purchases, so a raid's tribute is free once you are broke. This goes with question 35.
    *Suggestion: you can't pay what you don't have: tribute is refused without the gold (as `options` refuses other things), and buying stops at the treasury plus today's income (35).* - yes: you can't spend past 0; buying stops at the treasury plus today's income, and tribute is refused without the gold
59. **"Fight them off" with 0 soldiers** is allowed and lost at once.
    *Suggestion: refuse it, with the reason "you have no soldiers".* - yes, refuse it with that reason
60. **Weapons after a raid is announced.** While the raid waits for an answer, you can arm people and then fight. With "soldiers are free" (36), you never need an army until a raid comes.
    *Suggestion: fine once soldiers cost something (36); otherwise, lock arming while a raid is waiting.* - leave it
61. **Weapons survive the blacksmith upgrade.** The upgrade (and downgrade) destroys the stock of iron weaponry, but weapons in soldiers' hands come back when they disarm.
    *Suggestion: the upgrade doesn't destroy the weapons stock at all (the building changes, not the store); or it takes them from soldiers too. I'd take the first, it's simpler.* - not an exploit: the upgrade text warns that the stock will be destroyed, and that it can be kept by arming citizens first
62. **Deaths always come off the same jobs first** (library, then lumberjack): research quietly drops to 0 after a battle, with no message.
    *Suggestion: deaths come from the unemployed first, then from every job in proportion, and the message says which buildings lost workers.* - yes: the unemployed die first, then every job in proportion, and the message says which buildings lost workers
63. **Raids and battles hide their numbers.** The raid doesn't say how strong the bandits are or that "Do nothing" loses all stock (but no gold). The battle screen has no tooltips ("Attack: yours 20 vs enemy 16"), and "injured" soldiers have no effect at all.
    *Suggestion: the raid text gives the enemy's size and what each choice costs; the battle's numbers become Variables with tooltips, like everything else; "injured" soldiers are out for some days, or the word goes.* - yes, the raid shows the stakes (enemy size, what each choice costs), and the battle's numbers become Variables with tooltips. 'Injured' just tells soldiers that went down but survived from those that died: no need to take them out of work or drop the word, not an issue
64. **Diplomacy does nothing for trade.** The Merchant Prince "excels at market income and trade deals", but with Diplomacy 0.7 or 0 every price and the neighbour's valuations were the same. Diplomacy shows up only in popular support.
    *Suggestion: diplomacy narrows the neighbour's spread (a Variable on `judgeTrade`'s buy and sell prices), and maybe the market's.* - yes, diplomacy narrows the neighbour's spread (a Variable in judgeTrade)
65. **A trade agreement is never better than the market.** The neighbour values your goods at its sell price and its own at its buy price, so it's the market's spread, fixed for a year. Only research, which the market doesn't sell, is worth trading. It also accepts deals clearly bad for you (100 coal for 1 research) without a word.
    *Suggestion: the neighbour values both sides at the middle price, made better or worse by relations and diplomacy (64); the trade screen warns when you give much more than you get.* - yes, the neighbour values both sides at the middle price, moved by relations and diplomacy, and the trade screen warns when you give much more than you get
66. **The market lists only goods you can make**, so the starting stone bricks, iron and weapons can't be sold on day 1, though overflow sells them (54).
    *Suggestion: the market lists every good you have in store.* - yes, the market lists every good you have in store
67. **"sell X" while buying X stops at zero** instead of crossing over to selling (and the other way round).
    *Suggestion: it crosses over, so one number goes from buying to selling.* - yes, it crosses over
68. **"Do nothing" is never the best choice**: wolves, "hunt them down" has 0% failure; court intrigue, "use the law" shows 0% success for every leader I tried but still costs less than doing nothing.
    *Suggestion: look at the event chances again, so that each choice is sometimes right.* - investigate why the maths is wrong (0% failure, 0% success for every leader), and we'll talk - → Investigated: the chance is base + leader skill, clipped to 0-1, and skills run from about 0 to 1. Wolves: 0.2 + strategy 1 (Centurion) = 1.2 → 100%. Use the law: -0.1 + administration 0.1 = 0%; a Scholar (0.8) gets 70%. Negotiate: 0.15 + diplomacy. So the code does what it says; the skill swamps the base. Options: scale the skill (base + 0.5 × skill), or move towards 1 (base + (1 - base) × skill, never quite 100%). To discuss. - backlog, for a longer talk on game balance. Imbalanced leaders winning some events easily and failing others disastrously is part of the game; it should swing between slow growth and starvation, within reason
69. **The bandit scenario starts at full rations, in deficit** (food -50 a day on 750), while the tutorial says to start at 0.6. On Woodlands, the tutorial's 0.6 gave support -0.03 on day 1; 0.75 food and 0.8 coal were needed.
    *Suggestion: the bandit scenario starts at the tutorial's rations, and the tutorial says to check support after setting rations.* - yes, both: the bandit scenario starts at the tutorial's rations, and the tutorial says to check support after setting rations
70. **Happiness stops helping productivity at about 0.42**, and health hardly matters above 0.56, so low rations cost little (43) and the "rations → happiness → productivity" loop of the tutorial is weak.
    *Suggestion: look at it with 39 and 43.* - keep it

## New, from fixing the bugs of play test round 2 (18 December, early morning)

17 of the 21 bugs are fixed and merged (1373 tests pass, browser OK). Some fixes change what the player sees: event durations are rounded to the nearest day (a "-15%" on 5 days is now 4); happiness and health trend from day 2 instead of jumping; auto-assign fills jobs again after a fire or demolishing; a trade delivery now sends a pop-up.

71. **Pestilence "severe" can hurt less than "moderate".** The labels are right, but the roll of your choice matters more than the severity: a major failure on "moderate" cut health by 86%, a major success on "severe" only by the minimum of 54%.
    *Suggestion: narrow the roll's range, so the severity matters more; and the text says how the roll went.* - keep it
72. **Stock rows** show when the stock isn't 0 or the settlement can make the good. So stone and bricks from the starting stock disappear after a raid, while bows (which you can make) show 0.
    *Suggestion: also show goods you have held once or can trade.* - yes, also show goods you have held once or can trade
73. **The population is frozen until day 2**, so it doesn't change from day 2 to day 3 either. It looks like the same off-by-one as the day-2 jump of happiness and health, which is fixed.
    *Suggestion: lift the freeze after day 1 too.* - yes, lift the freeze after day 1
74. **Small choices the fix made**, to confirm: the bankruptcy countdown is hidden beyond 3 years; a trade delivery is a pop-up (it comes on the same day as the harvest pop-up; a message-log line only would be quieter).
    *Suggestion: keep both.* - yes, keep both
75. **"Wooden Huts' Wooden Huts production"**: with the names the player sees, the building rows repeat the name, as "farm's farm production" always did.
    *Suggestion: call it "production" on the building's own row. (A text change: I'll do it unless you say no.)* - yes, do it

## New, from building the answers (18 December, day)

All the answers except the AI's (48-50, waiting for the training PC) are built and merged: 1431 tests pass, browser OK.

76. **Rebellion support and culture traits.** Byzantine "incessant infighting" (×1.5) and Germanic "barracks emperors" (×2) multiply rebellion support. Now that it can be negative (29), they also make the total fall 1.5 or 2 times faster in good times, which rewards those cultures.
    *Suggestion: they multiply only the rise: a separate decay line (−support while positive) that the traits don't touch.* - yes, the traits multiply only the rise

## New, from the third LLM play test (18 December, day)

Summary: `plans/playtesting/round3/results.md`. Two testers played the same game twice, one followed your advice. Second runs were clearly better managed, but no run grew.

77. **The death spiral can't happen.** Productivity drops only at happiness 0.15 or health 0.2 (the midpoints of their S-curves), but support turns negative near happiness 0.33. At happiness 0.33 and health 0.53, productivity was still ×1.0.
    *Suggestion: move the midpoints up (e.g. happiness 0.35, health 0.5), so productivity starts to suffer around where support does, as you described.* - (on the phone) keep it
78. **Saving coal in summer is the expensive way round.** Happiness and health use coal ration ÷ the season's ideal coal, so a point of ration costs 0.5 coal per person in summer and 1.5 in winter: cutting in winter saves 3 times as much for the same happiness. The tester's plan was the opposite of your advice.
    *Suggestion: the cold hurts more than linearly in winter, e.g. health (or deaths) suffers when the coal ratio in winter is low, so that winter cuts are risky and summer saving pays.* - keep it
79. **The population doesn't grow** (all 5 runs): about +1 person every 45 days; better play changed nothing. Health, housing and the apothecary barely matter.
    *Suggestion: for the discussion of 31/39; e.g. growth from free housing and a food surplus.* - the testers need to work harder. The game is supposed to unfold over a couple of decades (20+ years, 240+ days), and research should include growth: once you can move people away from subsistence into research, labour time and growth generally
80. **The library is slow**: 1-1.5 research per worker per day against costs of 100-500; most progress came from the starting 1000 (tools, roads).
    *Suggestion: for 39 as well.* - as 79: the testers need to work harder, over a couple of decades
81. **Iron tools are a sidegrade.** The upgrade turns the only toolmaker into a blacksmith, and a toolmaker can't be built again; but the formula adds stone and iron tools together. Iron can't be bought, and comes only from mines (or bog iron).
    *Suggestion: tools don't stack (the better kind counts), so the upgrade is a clean replacement.* - yes, the better kind counts; tools don't stack
82. **`buy`/`sell` add, `ration` sets**: all three testers lost food or gold to it.
    *Suggestion: in the CLI, `buy`/`sell` set the amount, like `ration` (the web game keeps its +/- buttons); they print the new amount.* - keep adding, but print the result (e.g. 'now selling 0.35 per person')
83. **The first bandit raid** (day 63) undoes 60 days of play without gold or soldiers, and nothing hints at raids before.
    *Suggestion: the tutorial says raids happen and a tribute costs about 0.8 gold per person. (Or leave it to be found: your call, as digging is part of the game.)* - yes, the tutorial mentions raids (a tribute costs about 0.8 gold per person, or keep some soldiers)
84. **The tutorial's first advice (Wooden Huts) uses all the wood**, and nothing says wood is the bottleneck or that kilns burn it. Both second runs started by selling bricks for wood.
    *Suggestion: the tutorial says kilns burn wood, and to keep wood for a hunting cabin or toolmaker. (A text change: I'll do it unless you say no.)* - yes, do it
85. **Opposite events at once**: "hunting game surplus" (+30%) and "dry hunting lands" (-50%) ran together.
    *Suggestion: each blocks the other while it lasts.* - yes, each blocks the other while it lasts
86. **Battle moves aren't explained**: `help battle` lists only names; the chances and effects show only in the web game's button tooltips.
    *Suggestion: `options battle` shows each move's chance and effect, as the buttons do. (A text change: I'll do it unless you say no.)* - yes, do it

## New, from fixing the bugs of play test round 3 (19 December, night)

All 11 bugs are fixed and merged, and 81 is built (tools: only the best kind counts, as a Variable "Productivity from tools (only the best kind counts)").

87. **"The best kind of tools"** is the kind that gives the most productivity right now, so a small stock of iron tools can count less than a full stock of stone tools.
    *Suggestion: keep it. (The other reading: any amount of the better kind replaces the worse.)* - keep it
88. **Roads still add up** (dirt, gravel and brick road access each add productivity), as tools did.
    *Suggestion: the same rule as tools: only the best road counts.* - best road only
89. **Warnings on day 1** ("N unemployed workers") pop up while the player is still setting up.
    *Suggestion: warnings wait until the first day has passed.* - keep as is
90. **A warning taken back before it was read** (the problem went away) still stays in the message log.
    *Suggestion: remove it from the log too.* - remove from the log too

## New, from play test round 4 and its fixes (19 December, night)

Round 4 is running (3 Sonnet testers, the same game, up to 3 runs with random feedback); results when it's done. The bugs from run 1 are fixed and merged.

91. **An answered bandit raid's text keeps live numbers**: after the fight its bandits, army strength and tribute still change.
    *Suggestion: once answered, it shows only "You chose ..." and the report.* - freeze it
92. **The merchant boom has no text**, only its effect ("Increase trade factor by 0.3").
    *Suggestion: one sentence, e.g. "Merchants are passing through: trade is easier for a while." (A text change: I'll do it unless you say no.)*
93. **The army is almost free**: soldiers keep their jobs (36), and stone weapons and bows cost little, so testers armed everyone (army 87 out of 35 people). As the army is one of the measures of progress, it counts for a lot.
    *Suggestion: look at it again with 36 (soldiers' cost), now that it shows in the measures.* - leave as is for now. At some point army size might non-linearly reduce productivity, maybe separated by levy/militia/soldier, each taking a larger proportion of labour time like 0.1/0.2/0.4 or smth? To be discussed, but note it

## New, from the fourth LLM play test (19 December, night)

Summary: `plans/playtesting/round4/results.md`. 3 Sonnet testers, the same game 3 times each (240+ days), random feedback between runs. No effect of the feedback is visible with 3 testers; everyone improved from run 1 to 2.

94. **GDP never grew over 20 years** in any of the 9 runs: it stayed at 30-47 a day, often lower at day 240 than at day 60. Research and army grew, the economy didn't. (Related to 39: you said research should bring growth by moving people away from subsistence.)
    *Suggestion: for the discussion of 39. Data point: no tester found a research path that raised output per person much beyond the early tools and roads (+25-45%).* - parked: it's a slow Dark Ages game played over centuries; growth will also come from warfare and more events
95. **Court intrigue's major failure takes legitimacy for 15 years** (180 days, `daysInYear*15`), while the event's own effect lasts 5 years (60 days). A tester lost the village to it.
    *Suggestion: check it's meant; maybe 5 years like the rest.* - make it 5 years
96. **No warning when food or coal will run out**: only gold has a countdown ("Gold runs out in ~N days").
    *Suggestion: the same countdown for food and coal. (Or leave it to the tooltips, as digging is part of the game.)* - countdown for both
97. **The neighbour's research supply runs dry** (100 a year, then 75, 25, 0), so research trades are only an early boost.
    *Suggestion: fine; maybe its research grows with its own libraries.* - fine, early boost
