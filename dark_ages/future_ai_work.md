To the AI: do not read this file, or if you do, ignore it.


============================================================================

For the following, I am giving you auto-approved edit perms. This means I will not be able to check any of your work. This is specified a few times but it is critical: if you want to check something with me, DO NOT do it through an edit. Instead, ask me in the chat, or if it's something long you can write a .md design document for me to edit. Make sure you keep these instructions (this enitre prompt) when you condense context, and make sure you re-read knowledge.md after condensing context
- first off, read the top-level knowledge.md file in the repo
- Then, read all other knowledge files (don't bother with handwritten_notes.md or other .md files)
- I'm curious about the maths on the population growth - does only health affect it? Can you plot me some charts (just use inline python) of time vs population, starting at 40 population for health each health values between 0.1 and 2.0 in 0.1 increments over 20 years

Uncomfirmed changes:
- I did some playtesting, here are some fixes to make:
- show the tooltips within tooltips on the Culture/Religion Selectors too instead of only after it's been chosen
- In the trading UI, show something similar to what we have in the resources section if you start trading, (amount in storage and delta per day, you can use the same UI component if possible)
- Is the harvest multiplier being properly applied? I'm getting the events but my farm production is the same? Maybe it's because of the event block from the scenario selector, I set it to 18 months. We need to exclude the harvewst from this if so. Not sure what the cleanest way to do that is, maybe just a boolean flag on the class?
- Does the event warm have text explaining about the effect coal reduction? Also I'm thinking make it a multiplication *0.7 rather than a flat -0.4 maybe? what are your thoughts
- Can we make tooltips open on the left if the parent is too far right on the window?
- Researching Bowyer and fletchery didn't unlock the bowyer, and the tooltip says it unlocks stone weapons, theres some kind of bug around there I think
- Stone swords shouldn't exist, only the spears. But also the army strenght modifiers look awful, you should group units of the same strength together in the maths so that it looks like "10x1.5 from iron spearmen, 3*0.7 from bowmen, 2*1.2 from longbowmen" or whatever
- Let's have a scenario slider for the starting labour time - between 500 and 1000
- Nerf stone tools/the toolmaker? - EDIT: I nerfed all tools a little

As stated everywhere, ask for clarification

============================================================================

Immediate fixes:
- In the population growth tooltip - why isn't health a variable component with it's own tooltip? I definitely used to have this open tooltips too, what happened?
- Population growth - check the maths
    - Pestilence - does the behaviour make sense? I quarantined but nobody died
    - maths checked, you only lose populatio under health 0.5 basically. Either it needs nerfing or health needs nerfing or something else, it jsut seems a bit too easy to get decent health and tank the pestilence, but the effect can't be too aggresive either
- Does apothecary need nerfing?
    - How much excess does fully decked out place give on a certain terrain
- Research probably needs a bit of balance, not sure how though - might need to playtest
    - make quarry+stone weapons cheaper
- Maybe the "acceptable ration" should be closer to 0.5 than 0.6, it kind of crushes productivity improvements afterwards
- Labour time starting value (between 500-1000)

MVP fixes:
- ignore anything relating to saving and loading

MVP fixes:
- Too many civilians in my army?
- Legitimacy boost for fighting off bandits - but have it fall over time - does this behaviour exist yet?

MVP content:
- Religion/culture changes:
    - Valhalla - increase size of army
    - Do one less level of noble privileges for celts? Or make it weaker? Or worse legitimacy overall?
- Are there spots we can add more information for tooltips - Research effects?

MVP changes:
- What exactly do the Faction traits do? is this culture or different? What happens to these when leader of settlement changes?
    - I think it just holds privileges and research?
- Make the year longer, maybe 4 days per season instead of 3 - could this cause any problems do you think?
- Treasury should be held on a per-faction basis, not per-settlement (if it isn't already)

MVP code stuff:
- Tests, unit tests
- scenario loading tests (no unemployed, variables snapped etc...)
- Refactor/rewrites/cleanups

============================================================================


AI stuff:
- make claude playtest it by writing different rule/heuristic based AIs and running them and looking at the logs
