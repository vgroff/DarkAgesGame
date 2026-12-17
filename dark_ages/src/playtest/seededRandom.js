/** A function like Math.random(), but the same seed always gives the same numbers (mulberry32). */
export function createRandom(seed) {
    let state = seed;
    return () => {
        state = (state + 0x6D2B79F5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Run fn with Math.random replaced by a seeded generator, then put the real one back. */
export function withSeededRandom(seed, fn) {
    const realRandom = Math.random;
    Math.random = createRandom(seed);
    try {
        return fn();
    } finally {
        Math.random = realRandom;
    }
}
