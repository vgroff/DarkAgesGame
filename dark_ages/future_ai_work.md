To the AI: do not read this file, or if you do, ignore it.


============================================================================

For the following, I am giving you auto-approved edit perms. This means I will not be able to check any of your work. This is specified a few times but it is critical: if you want to check something with me, DO NOT do it through an edit. Instead, ask me in the chat, or if it's something long you can write a .md design document for me to edit. Make sure you keep these instructions (this enitre prompt) when you condense context, and make sure you re-read knowledge.md after condensing context
- first off, read the top-level knowledge.md file in the repo
- Then, read all other knowledge files (don't bother with handwritten_notes.md or other .md files)
- Read the plans/AI_planning/design.md, we've done a bunch of this but it's behaving weird
do they also have a leader set up (with random traits I guess?) and are all the scenarios the same across every run despite randomness?

Hmm, for one, it's not logging as it runs, only at the end, can we change that?

For two, I'm noticing that the scores are generally pretty bad, and all the same. what are our inital parameters? is it possible that the scenario is broken somehow? Are there enough buildings of each kind and all that? 

============================================================================


Immediate fixes:
- Apparently we have call stack exceeded errors!!
    Error in modifier subscription: RangeError: Maximum call stack size exceeded
        at retrieveSourceMapURL (/home/vincent/Documents/not_work/repos/DarkAgesGame/dark_ages/node_modules/source-map-support/source-map-support.js:151:7)
        at Array.<anonymous> (/home/vincent/Documents/not_work/repos/DarkAgesGame/dark_ages/node_modules/source-map-support/source-map-support.js:186:26)
        at /home/vincent/Documents/not_work/repos/DarkAgesGame/dark_ages/node_modules/source-map-support/source-map-support.js:85:24
        at mapSourcePosition (/home/vincent/Documents/not_work/repos/DarkAgesGame/dark_ages/node_modules/source-map-support/source-map-support.js:216:21)
        at wrapCallSite (/home/vincent/Documents/not_work/repos/DarkAgesGame/dark_ages/node_modules/source-map-support/source-map-support.js:397:20)
        at Function.prepareStackTrace (/home/vincent/Documents/not_work/repos/DarkAgesGame/dark_ages/node_modules/source-map-support/source-map-support.js:446:39)
        at prepareStackTraceCallback (node:internal/errors:144:29)
        at getStackString (node:internal/util/inspect:1318:13)
        at formatError (node:internal/util/inspect:1467:15)
        at formatRaw (node:internal/util/inspect:1057:14)

      166 |                         self.recalculate(`modifier ${modifier.name} changed`, indent);
      167 |                     } catch(error) {
    > 168 |                         console.error('Error in modifier subscription:', error);
          |                                 ^
      169 |                         self._removeSubscriptionSource(modifier);
      170 |                     }
      171 |                 }, 10);

      at Object.callback (src/game_logic/variable/variable.js:168:33)
      at forEach (src/game_logic/variable/modifier.js:47:65)
          at Array.forEach (<anonymous>)
      at VariableModifier.callSubscribers (src/game_logic/variable/modifier.js:47:28)
      at Object.callback (src/game_logic/variable/modifier.js:275:18)
      at src/game_logic/variable/variable.js:210:39
          at Array.map (<anonymous>)
- Population growth - check the maths
    - maths checked, you only lose population under health 0.5 basically. Either it needs nerfing or health needs nerfing or something else, it jsut seems a bit too easy to get decent health and tank the pestilence, but the effect can't be too aggresive either
    - Pestilence has been strengthened, but health might still need a little nerfing
- Storage should be a bit smaller - does it make sense to start with 40 guys and 200 food storage?
- Does apothecary need nerfing?
    - How much excess does fully decked out place give on a certain terrain
    - Or how "good" is it a resource to the AI
- Research probably needs a bit of balance, not sure how though - might need to playtest
    - make quarry+stone weapons cheaper
    - how much research should you really start with?
- Maybe the "acceptable ration" should be closer to 0.5 than 0.6, it kind of crushes productivity improvements afterwards
    - Definitely a thing, but we should also be careful to keep the early game playable, even in the intended start is not the "real" start. Maybe it should take longer to get to this stage even on the current intended start?


MVP AI:
- Immediate fixes:
    - reward function change
        - not always seeing tool use - this is bad
            - should happen in all cases really? - not NONE, there's not researched
        - Not testing steels tools yet
        - not seeing (much) apothecary use?
        - Are the hyperparams for the GA well chosen?
        - I think they're still failing to get support in the shittier scenarios
        - In the economic reward function we should give and extra to boost wood, labour and food+coal to a lesser extent
    - Should consider material inputs in jobs allocations (use IdealPrice? Need to consider building productivities?)
        - e.g. peat bog preferred over charcoal, at least early on
        - We should do delta improvement in the score divided by price:
            - take top 3 buildings by score (even if same resource type)
            - compute theoretical improvement in score by assigning labourer (i.e. calculate what the new production would be using productivityPerWorker or similar) 
            - compute cost of additional input resources in man hours (i.e. use producing building productivity)
            - divide delta by cost for those 3 buildings, and pick the best
    - might need to re-evaluate the old models
        - make a feature for this where I can call the script and have it load in the models and re-evaluate the fitness scores on all the results files and overwrite them with the new value
    - Add random penalties/boosts to productivity and/or legitimacy. Research/unresearch random stuff
- Improve reward functions 
    - start encouraging military (improve reward function+initial conditions)
    - do some more interesting AI "moods" (everyone should care about popular support quite a bit)
- Add to all AIs: flat penalty to good importance depending on how close you are to maxing out storage, maybe adjusted for populaiton too somehow
    - This only matters when we test AIs over the long term

MVP fixes:
- ignore anything relating to saving and loading

MVP content:
- Legitimacy boost for fighting off bandits - but have it fall over time - does this behaviour exist yet?
- Religion/culture changes:
    - Valhalla - increase size of army
    - Do one less level of noble privileges for celts? Or make it weaker? Or worse legitimacy overall?
- Are there spots we can add more information for tooltips - Research effects?

MVP balance:
- Can you reasonably survive being raided by bandits?
    - Maybe they don't take all resources (or it's more balanced between building damage and resources)
    - Possibly test this with AI using different values?

MVP changes:
- Make the year longer, maybe 4 days per season instead of 3 - could this cause any problems do you think?
    - Aree trending variable rates and other things normalised by time?
- Treasury should be held on a per-faction basis, not per-settlement (if it isn't already)

MVP code stuff:
- Tests, unit tests
- scenario loading tests (no unemployed, variables snapped etc...)
- Refactor/rewrites/cleanups
- shortbowmen should be shortbows in the code (same with warbowmen)(they have the correct display text at least...)

============================================================================


AI stuff:
- make claude playtest it by writing different rule/heuristic based AIs and running them and looking at the logs
