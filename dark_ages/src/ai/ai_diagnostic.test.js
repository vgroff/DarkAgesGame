/**
 * ai_diagnostic.test.js
 *
 * Runs the AI with a given parameter set on the training scenarios and
 * prints a summary. Optionally saves a detailed JSON report to disk.
 *
 * By default uses DEFAULT_AI_PARAMS. Pass a results file to use trained params:
 *
 * Run with:
 *   export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh" && cd dark_ages && \
 *   npm test -- --testPathPattern="ai_diagnostic" --watchAll=false --no-coverage --verbose 2>&1
 *
 * Flags (set via environment variables):
 *   DIAG_PARAMS_FILE=balanced_final_2024-01-01T12-00-00.json
 *                         Load bestParams from a specific result file in ga_results/
 *   DIAG_SEED_LATEST=1    Automatically load bestParams from the most recent result file
 *                         matching DIAG_REWARD (default: balanced)
 *   DIAG_REWARD=balanced  Reward function prefix to match when using DIAG_SEED_LATEST (default: balanced)
 *   DIAG_SCENARIO=Marshlands_basic
 *                         Filter scenarios by substring match on scenario ID (default: all training scenarios)
 *   DIAG_COST_ALLOC=1     Enable cost-adjusted allocator for the diagnostic run
 *   DIAG_COST_ALLOC_MODE=cost|delta
 *                         Allocator sub-mode: 'cost' (default) = top resource by score, cheapest building;
 *                         'delta' = top-N resources, best |Δscore|/(1+cost) across all candidates
 *   DIAG_COST_ALLOC_TOP_N=3
 *                         Number of top-scoring resources in delta mode (default: 3)
 *   DIAG_TRACE=1          Include the per-step allocation trace in the saved JSON (default: omitted)
 */

import fs from 'fs';
import path from 'path';
import { HeadlessRunner, readMetrics } from './headlessRunner.js';
import { DEFAULT_AI_PARAMS } from './aiParams.js';
import { QUICK_TRAINING_SCENARIOS, TRAINING_SCENARIOS } from './trainingScenarios.js';
import { REWARD_FUNCTIONS, readRawValues } from './rewardFunctions.js';

// jsdom stubs
global.URL.createObjectURL = jest.fn(() => 'blob:mock');
global.URL.revokeObjectURL = jest.fn();

jest.setTimeout(60000);

// ---------------------------------------------------------------------------
// Resolve which params to use
// ---------------------------------------------------------------------------

function loadParams() {
    const resultsDir = path.join(__dirname, 'ga_results');
    const rewardPrefix = process.env.DIAG_REWARD || 'balanced';

    // Explicit file takes priority
    if (process.env.DIAG_PARAMS_FILE) {
        const fpath = path.join(resultsDir, process.env.DIAG_PARAMS_FILE);
        if (fs.existsSync(fpath)) {
            const data = JSON.parse(fs.readFileSync(fpath, 'utf8'));
            if (data.bestParams) {
                process.stdout.write(`\n[diagnostic] Using params from: ${process.env.DIAG_PARAMS_FILE}\n`);
                return { params: data.bestParams, source: process.env.DIAG_PARAMS_FILE };
            }
        }
        process.stdout.write(`\n[diagnostic] WARNING: DIAG_PARAMS_FILE not found or has no bestParams: ${process.env.DIAG_PARAMS_FILE}\n`);
    }

    // Auto-load most recent result file for this reward function
    if (process.env.DIAG_SEED_LATEST === '1' && fs.existsSync(resultsDir)) {
        const files = fs.readdirSync(resultsDir)
            .filter(f => f.startsWith(rewardPrefix + '_') && f.endsWith('.json'))
            .sort();
        if (files.length > 0) {
            const latest = files[files.length - 1];
            try {
                const data = JSON.parse(fs.readFileSync(path.join(resultsDir, latest), 'utf8'));
                if (data.bestParams) {
                    process.stdout.write(`\n[diagnostic] Using params from latest: ${latest}\n`);
                    return { params: data.bestParams, source: latest };
                }
            } catch (_) { /* skip corrupt */ }
        }
        process.stdout.write(`\n[diagnostic] WARNING: No result files found for reward "${rewardPrefix}" — using DEFAULT_AI_PARAMS\n`);
    }

    process.stdout.write(`\n[diagnostic] Using DEFAULT_AI_PARAMS\n`);
    return { params: DEFAULT_AI_PARAMS, source: 'DEFAULT_AI_PARAMS' };
}

test('diagnostic: run AI with params and dump JSON report', () => {
    const { params: baseParams, source } = loadParams();

    // Apply allocator options if requested
    const useCostAdjusted = process.env.DIAG_COST_ALLOC === '1';
    const costAdjustedMode = process.env.DIAG_COST_ALLOC_MODE || 'cost'; // 'cost' or 'delta'
    const costAdjustedTopN = process.env.DIAG_COST_ALLOC_TOP_N
        ? parseInt(process.env.DIAG_COST_ALLOC_TOP_N)
        : 3;
    const params = useCostAdjusted
        ? { ...baseParams, useCostAdjustedAllocation: true, costAdjustedMode, costAdjustedTopN }
        : baseParams;

    if (useCostAdjusted) {
        process.stdout.write(`[diagnostic] Allocator: cost-adjusted mode=${costAdjustedMode}${costAdjustedMode === 'delta' ? ` (top ${costAdjustedTopN})` : ''}\n`);
    } else {
        process.stdout.write(`[diagnostic] Allocator: standard\n`);
    }

    const includeTrace = process.env.DIAG_TRACE === '1';

    // Filter scenarios: DIAG_SCENARIO substring match, or default to all training scenarios
    const diagFilter = process.env.DIAG_SCENARIO || null;
    const diagnosticScenarios = diagFilter
        ? TRAINING_SCENARIOS.filter(s => s.id.includes(diagFilter))
        : TRAINING_SCENARIOS;

    if (diagnosticScenarios.length === 0) {
        process.stdout.write(`[diagnostic] WARNING: No scenarios matched filter "${diagFilter}"\n`);
    }

    const report = {
        paramsSource: source,
        params,
        scenarios: [],
    };

    for (const scenario of diagnosticScenarios) {
        const runner = new HeadlessRunner(scenario);
        const s = runner.settlement;

        // Day-0: allocate jobs, read reward immediately (no ticks)
        const trace = includeTrace ? [] : null;
        runner.allocateJobs(params, trace);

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
        const rawValues = readRawValues(s, runner.game);

        const scenarioReport = {
            id: scenario.id,
            population: s.populationSizeExternal.currentValue,
            unemployed: s.unemployed.currentValue,
            fitness,
            metrics,
            rawValues,
            production,
            jobs,
            ...(includeTrace ? { allocationTrace: trace } : {}),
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
        process.stdout.write(`  fitness=${sr.fitness.toFixed(4)}  raw: support=${(sr.rawValues?.support ?? 0).toFixed(3)} health=${(sr.rawValues?.health ?? 0).toFixed(3)} happiness=${(sr.rawValues?.happiness ?? 0).toFixed(3)} research/cap=${(sr.rawValues?.researchPerCapita ?? 0).toFixed(4)}\n`);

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
    const { params, source } = loadParams();
    const scenarios = TRAINING_SCENARIOS;
    const rewardFn = REWARD_FUNCTIONS['balanced'];

    // Each column is padded to match header width (between ' | ' separators):
    // fitness(8) support(8) health(8) happiness(9) economic(8) research(8)
    process.stdout.write(`\nDay-0 reward per scenario (params: ${source}):\n`);
    process.stdout.write(`  ${'scenario id'.padEnd(44)} | fitness  | support  | health   | happiness | economic | research\n`);
    process.stdout.write(`  ${''.padEnd(44, '-')} | -------- | -------- | -------- | --------- | -------- | --------\n`);

    const results = [];
    for (const scenario of scenarios) {
        const runner = new HeadlessRunner(scenario);
        try {
            runner.allocateJobs(params);
            const fitness = rewardFn(runner.settlement, runner.game);
            const m = readMetrics(runner.settlement, runner.game);
            const r = readRawValues(runner.settlement, runner.game);
            results.push({ id: scenario.id, fitness, metrics: m, rawValues: r });
            // f: 8-char wide value; g: 9-char wide (happiness col)
            const f = (v) => (v ?? 0).toFixed(4).padStart(8);
            const g = (v) => (v ?? 0).toFixed(4).padStart(9);
            const blank8 = '        '; // 8 spaces
            const blank9 = '         '; // 9 spaces
            // Row 1: reward scores
            process.stdout.write(
                `  ${scenario.id.padEnd(44)} | ${f(fitness)} | ${f(m.support)} | ${f(m.health)} | ${g(m.happiness)} | ${f(m.economic)} | ${f(m.research)}\n`
            );
            // Row 2: raw values (blank for fitness/economic columns)
            process.stdout.write(
                `  ${''.padEnd(44)} | ${blank8} | ${f(r.support)} | ${f(r.health)} | ${g(r.happiness)} | ${blank8} | ${f(r.researchPerCapita)}\n`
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
    fs.writeFileSync(filepath, JSON.stringify({ paramsSource: source, params, results }, null, 2));
    process.stdout.write(`\nSaved to: src/ai/ga_results/day0_reward_${timestamp}.json\n`);

    expect(true).toBe(true);
});
