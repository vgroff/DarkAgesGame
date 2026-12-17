/**
 * Problems that the checks find, but that have been looked at already. Each matches only that problem. Remove an entry
 * when it is fixed, so that the checks warn if it comes back.
 */
export const KNOWN_PROBLEMS = [];

/** The id of the known problem that this is, or null. */
export function findKnownProblem(problem, game) {
    const known = KNOWN_PROBLEMS.find(({ matches }) => matches(problem, game));
    return known ? known.id : null;
}
