/**
 * ai_diagnostic.test.js
 *
 * Runs the AI with DEFAULT_AI_PARAMS on the quick training scenarios and
 * dumps a detailed JSON report to src/ai/ga_results/diagnostic_<timestamp>.json
 *
 * Run with:
 *   export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh" && cd dark_ages && \
 *   npm test -- --testPathPattern="ai_diagnostic" --watchAll=false --no-coverage --verbose 2>&1
 */

import fs from 'fs';
import path from 'path';
import { HeadlessRunner, readMetrics } from './headlessRunner.js';
import { DEFAULT_AI_PARAMS } from './aiParams.js';
import { QUICK_TRAINING_SCENARIOS, TRAINING_SCENARIOS } from './trainingScenarios.js';
import { REWARD_FUNCTIONS } from './rewardFunctions.js';

// jsdom stubs
global.URL.createObjectURL = jest.fn(() => 'blob:mock');
global.URL.revokeObjectURL = jest.fn();

jest.setTimeout(60000);

test('diagnostic: run AI with default params and dump JSON report', () => {
    // Run against the worst-performing scenario from the none-research set
    // (Farmlands_none_pop80 — low support due to no housing/roads/tools upgrades)
    const diagnosticScenarios = TRAINING_SCENARIOS.filter(s =>
        s.id.includes('_none_') && s.startingPopulation === 80
    );

    const report = {
        params: DEFAULT_AI_PARAMS,
        scenarios: [],
    };

    for (const scenario of diagnosticScenarios) {
        const runner = new HeadlessRunner(scenario);
        const s = runner.settlement;

        // Day-0: allocate jobs, read reward immediately (no ticks)
        const trace = [];
        runner.allocateJobs(DEFAULT_AI_PARAMS, trace);

        // Capture production rates
        const production = {};
        for (const rs of s.resourceStorages) {
            const supply = rs.supply.variable.currentValue;
            const demand = rs.demand?.variable?.currentValue ?? 0;
            if (supply > 0 || demand > 0) {
                production[rs.resource.name] = {
                    supply,
                    demand,
                    cumulates: rs.resource.cumulates,
                };
            }
        }

        // Capture jobs distribution
        const jobs = {};
        for (const b of s.resourceBuildings) {
            const filled = b.filledJobs.currentValue;
            const total = b.totalJobs.currentValue;
            if (total > 0) {
                jobs[b.name] = { filled, total };
            }
        }

        const metrics = readMetrics(s, runner.game);
        const fitness = REWARD_FUNCTIONS['balanced'](s, runner.game);

        const scenarioReport = {
            id: scenario.id,
            population: s.populationSizeExternal.currentValue,
            unemployed: s.unemployed.currentValue,
            fitness,
            metrics,
            happiness: s.happiness.currentValue,
            health: s.health.currentValue,
            support: s.support?.currentValue ?? null,
            production,
            jobs,
            allocationTrace: trace,
        };

        report.scenarios.push(scenarioReport);
        runner.destroy();
    }

    // Save to file
    const resultsDir = path.join(__dirname, 'ga_results');
    if (!fs.existsSync(resultsDir)) fs.mkdirSync(resultsDir, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filepath = path.join(resultsDir, `diagnostic_${timestamp}.json`);
    fs.writeFileSync(filepath, JSON.stringify(report, null, 2));

    process.stdout.write(`\nDiagnostic saved to: src/ai/ga_results/diagnostic_${timestamp}.json\n`);

    // Print a quick summary
    for (const sr of report.scenarios) {
        process.stdout.write(`\n${sr.id}\n`);
        process.stdout.write(`  fitness=${sr.fitness.toFixed(4)} health=${sr.health.toFixed(3)} happiness=${sr.happiness.toFixed(3)} support=${(sr.support ?? 0).toFixed(3)}\n`);

        process.stdout.write(`  ${'building'.padEnd(22)} | filled | total\n`);
        process.stdout.write(`  ${''.padEnd(22,'-')} | ------ | -----\n`);
        for (const [name, j] of Object.entries(sr.jobs)) {
            if (j.filled > 0 || j.total > 0) {
                process.stdout.write(`  ${name.padEnd(22)} | ${String(j.filled).padStart(6)} | ${String(j.total).padStart(5)}\n`);
            }
        }

        process.stdout.write(`  ${'resource'.padEnd(20)} | supply/tick | demand/tick\n`);
        process.stdout.write(`  ${''.padEnd(20,'-')} | ----------- | -----------\n`);
        for (const [name, p] of Object.entries(sr.production)) {
            process.stdout.write(
                `  ${name.padEnd(20)} | ${p.supply.toFixed(4).padStart(11)} | ${p.demand.toFixed(4).padStart(11)}\n`
            );
        }
    }

    expect(true).toBe(true);
});

test('diagnostic: day-0 reward per scenario (all training scenarios)', () => {
    const scenarios = TRAINING_SCENARIOS;
    const rewardFn = REWARD_FUNCTIONS['balanced'];

    process.stdout.write('\nDay-0 reward per scenario (default params):\n');
    process.stdout.write(`  ${'scenario id'.padEnd(44)} | fitness  | support  | health   | happiness | economic | research\n`);
    process.stdout.write(`  ${''.padEnd(44, '-')} | -------- | -------- | -------- | --------- | -------- | --------\n`);

    const results = [];
    for (const scenario of scenarios) {
        const runner = new HeadlessRunner(scenario);
        try {
            runner.allocateJobs(DEFAULT_AI_PARAMS);
            const fitness = rewardFn(runner.settlement, runner.game);
            const m = readMetrics(runner.settlement, runner.game);
            results.push({ id: scenario.id, fitness, metrics: m });
            const f = (v, d=4) => (v ?? 0).toFixed(d);
            process.stdout.write(
                `  ${scenario.id.padEnd(44)} | ${f(fitness)} | ${f(m.support)} | ${f(m.health)} | ${f(m.happiness)}  | ${f(m.economic)} | ${f(m.research)}\n`
            );
        } finally {
            runner.destroy();
        }
    }

    // Save to file
    const resultsDir = path.join(__dirname, 'ga_results');
    if (!fs.existsSync(resultsDir)) fs.mkdirSync(resultsDir, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filepath = path.join(resultsDir, `day0_reward_${timestamp}.json`);
    fs.writeFileSync(filepath, JSON.stringify({ params: DEFAULT_AI_PARAMS, results }, null, 2));
    process.stdout.write(`\nSaved to: src/ai/ga_results/day0_reward_${timestamp}.json\n`);

    expect(true).toBe(true);
});
