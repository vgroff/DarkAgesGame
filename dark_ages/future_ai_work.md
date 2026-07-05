To the AI: do not read this file, or if you do, ignore it.


============================================================================

For the following, I am giving you auto-approved edit perms. This means I will not be able to check any of your work. This is specified a few times but it is critical: if you want to check something with me, DO NOT do it through an edit. Instead, ask me in the chat, or if it's something long you can write a .md design document for me to edit. Make sure you keep these instructions (this enitre prompt) when you condense context, and make sure you re-read knowledge.md after condensing context
- first off, read the top-level knowledge.md file in the repo
- Then, read all other knowledge files (don't bother with handwritten_notes.md or other .md files)

Unchecked fixes:
- Pinning tooltips
    - add this to tutorial

As stated everywhere, ask for clarification

============================================================================

Immediate fixes:
- The trading auto-selling - it's kind of obscure, not clear to the player what's happening. How it is implemented currently?
- In the population growth tooltip - why isn't health a variable component with it's own tooltip? I definitely used to have this open tooltips too, what happened?
- Population growth - check the maths
    - Pestilence - does the behaviour make sense? I quarantined but nobody died
    - maths checked, you only lose population under health 0.5 basically. Either it needs nerfing or health needs nerfing or something else, it jsut seems a bit too easy to get decent health and tank the pestilence, but the effect can't be too aggresive either
    - make a python folder for running quick simulations
        - copy the variable folder exactly in python?
    - make a dev tool that allows running a simulation on any variable in game?
- Does apothecary need nerfing?
    - How much excess does fully decked out place give on a certain terrain
- Research probably needs a bit of balance, not sure how though - might need to playtest
    - make quarry+stone weapons cheaper
    - how much research should you really start with?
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
