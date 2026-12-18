# AI Module

Decides who works where in a settlement. Not used by the game yet: it only runs in scripts and tests. The plan is that it replaces the in-game auto-assign (`settlement.adjustJobs()`).

Should be kept updated as changes are made.

## Instructions for AI Assistants

> **Read this before making any changes.**
>
> - **Always update all relevant knowledge.md files** when you make changes, add features, or fix bugs.
> - **Do not make game design decisions without asking.** If unsure whether something is a feature or a bug, ask. That includes what "playing well" means, so the reward functions.
> - **Bugs may be fixed without confirmation**, but if you are unsure whether something is intentional, ask first.
> - **Do not assume the developer will catch mistakes in your edits.** Be conservative and explicit.

See also `plans/AI_planning/design.md` (the original design; the algorithm has changed since) and `plans/AI_planning/ceiling_results.md` (how good the AI is).

## Files

| File | Purpose |
|------|---------|
| `jobAllocator.js` | The AI: `planJobs()` decides, `allocateJobs()` also carries it out. `rateJobs()` and `moveWorkers()` are for a dead zone |
| `aiParams.js` | Its parameters: two numbers per resource. `getAIParams(reward)` gives those of a reward |
| `params/` | The trained parameters, one file per reward |
| `rewardFunctions.js` | What to maximise: `balanced`, `survivalist`, `expansionist`, `warlord`, or a single metric |
| `trainingScenarios.js` | 12 scenarios: 4 terrains × 3 research levels (none, basic and advanced, with 40, 60 and 80 people), and 12 held-out ones |
| `headlessRunner.js` | Runs a game without a browser. `evaluateScenario()` and `evaluateParams()` score the AI on day 0 |
| `simulation.js` | `simulate()` plays a scenario for some days and scores all of them |
| `geneticAlgorithm.js` | `runGA()` tunes the parameters |
| `evaluationPool.js`, `evaluationWorker.js` | Spread the evaluations of the GA over worker threads |
| `localSearch.js` | Finds good allocations by moving workers around. Slow |
| `train.js`, `diagnose.js`, `ceiling.js`, `compareParams.js`, `deadZone.js` | The scripts, see below |
| `nodeSetup.js` | Lets plain Node run the game code (Babel and jsdom) |
| `commandLine.js`, `resultFiles.js`, `random.js` | Helpers for the scripts |
| `ai.test.js` | Tests |

## Scripts

From `dark_ages/`. Add `-- --help` to see all options.

```sh
npm run ai:train -- --generations 50 --population 20   # Tune the parameters
npm run ai:diagnose -- --scenario Marshlands --trace   # What does the AI do, and why?
npm run ai:ceiling                                     # How far is it from the best allocations?
node -r ./src/ai/nodeSetup.js src/ai/compareParams.js  # Trained parameters against the hand-set ones, on the held-out scenarios
node -r ./src/ai/nodeSetup.js src/ai/deadZone.js       # Ways to not move workers for nothing
```

- Results go to `src/ai/ga_results/`, which is not in git. `--start-from latest --seed-perturbation 0` continues training from them, and `--params latest` uses them in `ai:diagnose`. `--save-params` makes the result the parameters of the reward (`params/<reward>.json`, in git).
- Training uses 2 worker threads unless you ask for more (`--workers`). Together with the main thread that takes about 600 MB.
- Training saves every 10 generations, so it can be stopped at any time. At the end it also scores the parameters it started with and the result on the held-out scenarios.
- `ai:ceiling` takes 1 to 10 minutes per scenario. It saves after each one, and continues where it was if you run it again. Delete its file or use another `--file` after changing the AI.

### Parameters per reward

Trained on 18 December, on the current rules (34 minutes, see `ceiling_results.md`). Retrain after changes to the rules that matter to who works where. Each reward (`balanced`, `survivalist`, `expansionist`, `warlord`) has its own parameters, so that an NPC can have its own style. `getAIParams(name)` loads them; `DEFAULT_AI_PARAMS` are those of `balanced`, for the player's helper. A reward without a file in `params/` gets `HAND_SET_AI_PARAMS`, where training started. How they were trained, and how well they do: `plans/AI_planning/ceiling_results.md`.

## How it works

`planJobs(settlement, params)` gives everyone a job from scratch, one worker at a time. For each worker:

1. **Score the resources.** `need = 1 - production per person / ideal`, where ideal is `idealProductionPerCapita`, times the ideal ration for goods that people consume (so more coal is wanted in winter). The score is `need × resourceImportance`, or `need / resourceImportance` if there is already too much.
2. **Take the highest score**, and the building that makes it with the least work, counting the work for inputs that are short. Productivity only matters here, between buildings that make the same thing.
3. **Is there too little input for one more worker?** Then the worker goes to whoever makes the input. If nobody can make it, the next resource gets a turn.

Details:

- It plans on a copy of the numbers (`readSettlement()`), and changes nothing. Trying things out in the settlement itself has side effects: with nobody working people starve, and then every building looks unproductive.
- Inputs count what other buildings already use, and the `efficiency` of the building.
- Goods in stock count as if they are used up over 12 days (`STOCK_LASTS_DAYS`), both as production and as input.
- Productivity is taken as it is now. The AI doesn't foresee that better food will raise it.
- `allocateJobs()` moves people one by one, for the same reason. It uses `moveWorkers(settlement, plan, maxMoves)`, which can also make only some of the moves.

### Dead zone

Not used yet. Measured in `deadZone.js` (results and numbers: `plans/AI_planning/ceiling_results.md`, "Dead zone"):

- Most moves follow the seasons (a season is 3 days), and should not be blocked.
- `rateJobs()`, the AI's own measure of a plan, is no good as the "gain": it often says the plan is worse than the current jobs, because the plan is made greedily, and gating on it loses settlements.
- Recommended for the game: leave out round(1% of the people) of the planned moves, and make the rest. That is continuous in the plan, and removes most back-and-forth moves for almost no loss.

## Scoring

### Starvation trap

Healthy people produce more food and coal, which keeps them healthy. So the same allocation can have two stable outcomes, e.g. a balanced reward of 0.26 or -1.34. Which one you get depends on the order in which jobs changed. On day 0 health and happiness jump to their final value at once, so it is easy to fall in: since the resource rework, setting the AI's allocation building by building does so in all 12 training scenarios. After the first tick it recovers.

`fromHealthyStart()` avoids this: it changes jobs while health and happiness are held at 1 or more, and then lets go. Use it for everything that is scored on day 0. The result is then the same whatever happened before.

### Rewards

`balanced` is 0.5 × support + 0.1 × each of health, happiness, economic, research and military.

- `support`: `10 × support` if negative, else `0.5 × support^0.25`
- `health`: health - 0.4
- `happiness`: with `x = happiness - 0.15`: `x` if negative, else `0.5 × x^0.25`
- `economic`: `0.1 ×` the value, at ideal prices, of what is left over each day for people, the market and storage, per person. That is what is added to each storage (made or bought) minus what buildings take out of it as inputs, so wood that becomes charcoal only counts as charcoal. An input that comes out of the stock counts as negative
- `research`: `0.35 × (research per person)^0.4`
- `military`: army strength per person. **Always 0 until the AI can arm soldiers**: it counts armed soldiers, and the AI can make weapons but not arm anyone. So `warlord` and `expansionist` are missing their military part. Vincent chose to leave the reward as it is (open question 24)
- `wealth`: gold per person, also practically always 0 in training
- Nothing values labour time, so the trained AI puts nobody at the construction site. Open question, see the end of `ceiling_results.md`

### Training scenarios

More jobs than people, nothing in stock, and no events. Like in a real game, a building that research unlocks only exists if that research is done: `getBuildingsLockedByResearch()` reads that from the research tree. So with no research there are only farms, hunters, lumberjacks, kilns, a construction site, a library, and the buildings of the terrain.

`HELD_OUT_SCENARIOS` have the same terrains and research, 25% more people (50, 75, 100), and building sizes that vary at random (× 0.5 to 1.5). Training never sees them, so they show whether what it learned works elsewhere.

## Genetic algorithm

Normal GA: keeps the best few, and fills up with children of good parents (tournament selection, uniform crossover, Gaussian mutation). The current parameters of the reward (`getAIParams`) are always in the first generation. With `--sample N`, each generation is scored on N random scenarios; the best of each generation is then also scored on all of them, and the winner of that is the result. That includes the individuals it started with, so training can't end with something worse.

## Tests

`ai.test.js` has a snapshot of the allocations on the training scenarios. They also change when the rules of the game change. After a deliberate change, look at the difference and then update it:

```sh
CI=true npx react-scripts test --watchAll=false --maxWorkers=2 --testPathPattern src/ai -u
```

In a git worktree under `.claude/`, also add `--testMatch "**/src/**/*.test.js"`, otherwise Jest finds no tests.

## Pitfalls

- **Don't use `@babel/register`.** Version 8 doesn't match the installed Babel 7. It can hang and take 200 MB of memory per second, which Node's heap limit doesn't stop. It is still in `package.json`, but nothing uses it.
- The game's `Logger` keeps everything that is ever logged. `HeadlessRunner.destroy()` empties it, so always call that.
- A simulation replaces `Math.random` with a seeded version while it runs.

## Ideas

- Building construction, research and event choices, each as a separate module
- Use in the game: see "What it needs to run in the game" in `ceiling_results.md`
