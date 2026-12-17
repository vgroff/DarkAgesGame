/**
 * localSearch.js
 *
 * Improves an allocation by moving workers between buildings for as long as that raises a score. Too slow to
 * play with, but it shows how much better an allocation could be. An allocation is a list of worker counts, in the
 * order of settlement.resourceBuildings.
 */

import { VariableModifier, max } from '../game_logic/UIUtils.js';
import { shuffle } from './random.js';

const MIN_GAIN = 1e-6; // Smaller differences are rounding
const MOVE_SIZES = [1, 3]; // Moving a few workers at once can get past a small dip

export function getJobs(settlement) {
    return settlement.resourceBuildings.map(building => building.filledJobs.currentValue);
}

export function getTotalJobs(settlement) {
    return settlement.resourceBuildings.map(building => building.totalJobs.currentValue);
}

/**
 * Set the jobs on day 0, starting from perfect health and happiness.
 *
 * Healthy people produce more food and coal, which keeps them healthy. So one allocation can have several stable
 * outcomes, from healthy to starving, and which one we get depends on where we came from. Coming from the top
 * gives the best outcome that the allocation can sustain.
 */
export function setJobsFromHealthyStart(settlement, jobs) {
    const perfect = [settlement.health, settlement.happiness].map(variable => {
        const modifier = new VariableModifier({ name: 'healthy start', startingValue: 1, type: max, customPriority: 1000 });
        variable.addModifier(modifier);
        return { variable, modifier };
    });
    settlement.resourceBuildings.forEach((building, i) => building.setNewFilledJobs(jobs[i]));
    perfect.forEach(({ variable, modifier }) => variable.removeModifier(modifier));
}

/** Give everyone a random job */
export function createRandomJobs(settlement, random) {
    const openings = getTotalJobs(settlement).flatMap((total, i) => Array(total).fill(i));
    const jobs = settlement.resourceBuildings.map(() => 0);
    for (const i of shuffle(openings, random).slice(0, settlement.populationSizeExternal.currentValue)) {
        jobs[i]++;
    }
    return jobs;
}

/**
 * Try all moves from one building to another in random order, continuing from every improvement, until none is left.
 *
 * @param {number[]} jobs - where to start
 * @param {number[]} totalJobs - the maximum for each building
 * @param {(jobs: number[]) => number} getScore
 * @param {() => number} random
 * @returns {{ jobs, score, evaluations }}
 */
export function improveJobs(jobs, totalJobs, getScore, random) {
    const buildings = jobs.map((_, i) => i).filter(i => totalJobs[i] > 0);
    const moves = buildings.flatMap(from => buildings.filter(to => to !== from)
        .flatMap(to => MOVE_SIZES.map(size => ({ from, to, size }))));
    let best = { jobs, score: getScore(jobs) };
    let evaluations = 1;
    let improved = true;
    while (improved) {
        improved = false;
        for (const { from, to, size } of shuffle(moves, random)) {
            if (best.jobs[from] < size || best.jobs[to] + size > totalJobs[to]) continue;
            const moved = [...best.jobs];
            moved[from] -= size;
            moved[to] += size;
            const score = getScore(moved);
            evaluations++;
            if (score > best.score + MIN_GAIN) {
                best = { jobs: moved, score };
                improved = true;
            }
        }
    }
    return { ...best, evaluations };
}
