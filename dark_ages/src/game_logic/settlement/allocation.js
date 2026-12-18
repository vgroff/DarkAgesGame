import { VariableModifier, Variable, addition, subtraction, multiplication, min } from '../UIUtils.js';
import { roundNumber } from '../utils.js';

/**
 * The order of things at a tick, as priorities of subscriptions to the game clock (higher goes first).
 * What was shown during the day is banked before anything else happens (priority 0), like events that change prices.
 * - The population goes first: those who arrive overnight still eat, and that must leave the stock.
 * - The treasury goes after the storages: a purchase can bankrupt you, which stops buying, but you get what you paid.
 */
export const bankingOrder = { population: 4, stopSharing: 3, storages: 2, treasury: 1, startSharing: -1 };

/** Who goes before whom. Within the buildings, those who make an input of another go first. */
export const usePriority = { buildings: 1, citizens: 2, market: 3 };

// ─── The calculation: plain numbers, no Variables ─────────────────────────────
//
// A user is { priority, needs: [{resource, amount}], makes: {resource, amount} or null }. A building that gets only
// part of its needs makes the same part of its amount.

/**
 * Divides the users into rounds, that take what they need one after the other: by priority, and producers before
 * the users of their product. A building that needs nothing is in the first round, one that needs the product of
 * round 1 in the second, and so on. Only depends on what is needed and made, not on the order of `users`.
 * @returns {object[][]}
 */
export function groupIntoRounds(users) {
    const depths = new Map();
    const getDepth = user => {
        if (!depths.has(user)) {
            depths.set(user, Infinity); // Found again while we are still looking: it needs its own product
            const producers = users.filter(other => other.makes && other.priority === user.priority
                && user.needs.some(need => need.resource === other.makes.resource));
            depths.set(user, producers.reduce((depth, producer) => Math.max(depth, getDepth(producer) + 1), 0));
        }
        if (depths.get(user) === Infinity) throw Error('a production chain goes round in circles');
        return depths.get(user);
    };
    const sorted = [...users].sort((a, b) => a.priority - b.priority || getDepth(a) - getDepth(b));
    const rounds = [];
    sorted.forEach((user, i) => {
        const previous = sorted[i - 1];
        if (previous && previous.priority === user.priority && getDepth(previous) === getDepth(user)) {
            rounds[rounds.length - 1].push(user);
        } else {
            rounds.push([user]);
        }
    });
    return rounds;
}

function sumNeeds(users) {
    const total = new Map();
    users.forEach(user => user.needs.forEach(({ resource, amount }) => {
        if (amount > 0) total.set(resource, (total.get(resource) || 0) + amount);
    }));
    return total;
}

/**
 * Everyone in a round gets the same proportion of what they need. Imagine that proportion rising from 0 to 1 for all at
 * once. When a resource runs out, those who need it stop there, and the rest goes on with what is left.
 * Takes what they get from `left`.
 * @returns {Map} resource -> the proportion at which it ran out. Resources that didn't run out are not in it.
 */
function shareWithinRound(users, left) {
    const ranOutAt = new Map();
    let proportion = 0;
    while (proportion < 1) {
        const rising = users.filter(user => !user.needs.some(need => need.amount > 0 && ranOutAt.has(need.resource)));
        const needed = sumNeeds(rising);
        if (needed.size === 0) break;
        const lastsUntil = new Map([...needed].map(([resource, amount]) => [resource, proportion + left.get(resource) / amount]));
        const next = Math.min(1, ...lastsUntil.values());
        needed.forEach((amount, resource) => {
            const isGone = next < 1 && lastsUntil.get(resource) === next;
            if (isGone) ranOutAt.set(resource, next);
            left.set(resource, isGone ? 0 : Math.max(0, left.get(resource) - amount * (next - proportion)));
        });
        proportion = next;
    }
    return ranOutAt;
}

/**
 * Shares out the goods of one day. What one round makes can be used by the next.
 * @param {Map} available resource -> amount: the stock, and supplies that don't depend on the users
 * @param {object[][]} rounds from groupIntoRounds()
 * @returns {Map} user -> { proportion, needs: [{available, wanted, proportion}] }, with for each need:
 *   `available`: how much there was when the round started; `wanted`: how much the whole round wanted of it;
 *   `proportion`: how much of the need there is. The scarcest need decides the proportion of the user.
 *   Someone who needs nothing of anything gets a proportion of 0, not 1: alerts and job assignment depend on it.
 */
export function shareOut(available, rounds) {
    const left = new Map();
    const owed = new Map(); // A negative amount available: building today cost more than the stock, see ResourceStorage.payToday()
    rounds.flat().forEach(user => user.needs.forEach(({ resource }) => left.set(resource, 0)));
    available.forEach((amount, resource) => {
        left.set(resource, Math.max(0, amount));
        if (amount < 0) owed.set(resource, -amount);
    });
    const shares = new Map();
    rounds.forEach(users => {
        const wanted = sumNeeds(users);
        const atStart = new Map(left);
        const ranOutAt = shareWithinRound(users, left);
        users.forEach(user => {
            const needsAnything = user.needs.some(need => need.amount > 0);
            const needs = user.needs.map(({ resource, amount }) => ({
                available: atStart.get(resource),
                wanted: wanted.get(resource) || 0,
                proportion: !needsAnything ? 0 : (amount > 0 && ranOutAt.has(resource)) ? ranOutAt.get(resource) : 1,
            }));
            shares.set(user, { proportion: Math.min(1, ...needs.map(need => need.proportion)), needs });
        });
        users.filter(user => user.makes).forEach(user => {
            const { resource, amount } = user.makes;
            const made = amount * shares.get(user).proportion;
            const paid = Math.min(made, owed.get(resource) || 0); // What is owed is paid first
            if (paid > 0) owed.set(resource, owed.get(resource) - paid);
            left.set(resource, (left.get(resource) || 0) + made - paid);
        });
    });
    return shares;
}

// ─── Connecting it to the Variables of a settlement ───────────────────────────

// Normally 1-5 passes are needed, but a feedback loop doesn't have to settle: when food is short, 41 people can be fed so
// badly that one leaves, and 40 so well that one comes. After `cautiousAfter` passes we plan for the worst that we have
// seen (most needed, least made), so that nothing is used that isn't there. The next day starts afresh.
const cautiousAfter = 10;
const maxPasses = 20;

const explain = (text, variable) => ({ text, variable, type: 'allocation', textPriority: true });

/** Makes `total` the sum of its base value and `plus`, minus `minus`. All are Variables. */
function setTerms(total, plus, minus = []) {
    const modify = type => variable => new VariableModifier({ variable, type });
    total.setModifiers([...plus.map(modify(addition)), ...minus.map(modify(subtraction))]);
}

/**
 * Shares out the goods of one settlement, in one go for all resources. All its storages have the same allocator.
 *
 * Reads the stock, the supplies and what everyone needs from Variables, and writes the results to the Variables of each
 * need, which explain where they come from. Production, stocks and rations follow from those.
 *
 * Production can depend on what was handed out: tools -> productivity -> production. So after writing the results we
 * look if that changed what they were based on, and if so do it again. That ends when the numbers fit together.
 */
export class ResourceAllocator {
    /**
     * At a tick, every storage must bank what was shown during the day, and the treasury what was sold. If a storage
     * shared out its new stock before the others are done, they would bank something else. So we stop sharing until all
     * is banked, and until everything else of that tick has happened as well.
     */
    constructor(gameClock) {
        this.storages = [];
        this.users = [];
        this.rounds = [];
        this.lastInputs = null; // What the last results were based on
        this.isBanking = false;
        this.isSharing = false;
        gameClock.subscribe(() => { this.isBanking = true; }, bankingOrder.stopSharing, 'stop sharing');
        gameClock.subscribe(() => {
            this.isBanking = false;
            this.update();
        }, bankingOrder.startSharing, 'start sharing again');
    }
    addStorage(storage) {
        this.storages.push(storage);
        this.usersChanged();
    }
    /**
     * @param {string} name for tooltips
     * @param {number} priority one of usePriority
     * @param {{storage, amount: Variable}[]} needs
     * @param {{storage, amount: Variable, output: Variable}} makes what a building could make, and what it makes
     * @param {Variable} proportion gets the lowest proportion of the needs. Only needed if there isn't exactly one need
     * @param {Variable[]} dependsOn what to listen to. By default the amounts of the needs
     * @returns {object} the user, with in user.needs[i] the Variables that this allocator sets:
     *   `proportion`, `available`, `wanted`, and `taken` = amount × proportion of the user
     */
    addUser({ name, priority, needs, makes = null, proportion, dependsOn = needs.map(need => need.amount) }) {
        const user = { name, priority, makes, round: 0 };
        user.needs = needs.map(({ storage, amount }) => {
            const variable = text => new Variable({ name: text, owner: amount.owner, startingValue: 0 });
            const { name: resourceName } = storage.resource;
            return {
                user, storage, amount,
                available: variable(`${resourceName} left for ${name}`),
                wanted: variable(`${resourceName} wanted at the same time`),
                proportion: variable(`proportion of ${resourceName} there is for ${name}`),
            };
        });
        user.proportion = proportion || user.needs[0].proportion;
        if (proportion) {
            proportion.setModifiers(user.needs.map(need => new VariableModifier({ variable: need.proportion, type: min, customPriority: 5 })));
        }
        user.needs.forEach(need => {
            need.takenModifier = new VariableModifier({ name: `${name} demand`, startingValue: 0, type: addition, modifiers: [
                new VariableModifier({ variable: need.amount, type: addition }),
                new VariableModifier({ variable: user.proportion, type: multiplication }),
            ]});
            need.taken = need.takenModifier.variable;
            need.storage.demands.push(need);
            need.storage.demand.variable.addModifier(need.takenModifier);
        });
        if (makes) makes.storage.addSupplyModifier(makes.output);
        user.subscriptions = dependsOn.map(variable => [variable, variable.subscribe(indent => this.update(indent))]);
        this.users.push(user);
        this.usersChanged();
        return user;
    }
    /** The others only notice after update(), or after adding a user */
    removeUser(user) {
        this.users = this.users.filter(other => other !== user);
        user.subscriptions.forEach(([variable, subscription]) => variable.unsubscribe(subscription));
        user.needs.forEach(need => {
            need.storage.demands = need.storage.demands.filter(other => other !== need);
            need.storage.demand.variable.removeModifier(need.takenModifier);
            [need.available, need.wanted].forEach(total => setTerms(total, [])); // They no longer have to listen
        });
        if (user.makes) user.makes.storage.removeSupplyModifier(user.makes.output);
        this.lastInputs = null;
        this.rounds = null;
    }
    usersChanged() {
        this.lastInputs = null;
        this.rounds = null;
        this.update();
    }
    update(indent = 0) {
        if (this.isBanking || this.isSharing) {
            return; // In both cases it happens once that is done
        }
        this.isSharing = true;
        try {
            for (let pass = 0; pass < maxPasses; pass++) {
                if (!this.rounds) this.makeRounds(); // Also again if a user was added or removed while sharing out
                if (!this.readInputs(pass >= cautiousAfter)) break;
                this.writeShares(shareOut(this.available, this.rounds), indent);
            }
        } finally {
            this.isSharing = false;
        }
        this.storages.forEach(storage => storage.updateExpectedExcess());
    }
    makeRounds() {
        // The plain version of every user, for the calculation. readInputs() fills in the amounts
        const plainUsers = this.users.map(user => ({
            user,
            priority: user.priority,
            needs: user.needs.map(({ storage }) => ({ resource: storage.resource, amount: 0 })),
            makes: user.makes && { resource: user.makes.storage.resource, amount: 0 },
        }));
        this.rounds = groupIntoRounds(plainUsers);
        this.rounds.forEach((round, i) => round.forEach(({ user }) => { user.round = i; }));
        this.storages.forEach(storage => storage.demands.sort((a, b) => a.user.round - b.user.round));
        this.storages.forEach(storage => setTerms(storage.wantedToday, storage.demands.map(({ amount }) => amount)));
        this.users.forEach(user => user.needs.forEach(need => this.connectTotals(need)));
    }
    /**
     * @param {boolean} isCautious only look at changes for the worse, see `cautiousAfter`
     * @returns {boolean} whether the results must be worked out again
     */
    readInputs(isCautious) {
        const inputs = [];
        let gotWorse = false;
        const read = (value, planned, worst) => {
            inputs.push(value);
            if (!isCautious) return value;
            const result = worst(value, planned);
            if (result !== planned) gotWorse = true;
            return result;
        };
        const before = this.available;
        this.available = new Map(this.storages.map(storage => {
            const { resource } = storage;
            return [resource, read(storage.stockAndOutsideSupply(), before && before.get(resource), Math.min)];
        }));
        this.rounds.forEach(round => round.forEach(({ user, needs, makes }) => {
            needs.forEach((need, i) => { need.amount = read(user.needs[i].amount.currentValue, need.amount, Math.max); });
            if (makes) makes.amount = read(user.makes.amount.currentValue, makes.amount, Math.min);
        }));
        if (inputs.some(Number.isNaN)) throw Error('nans');
        const changed = !this.lastInputs || inputs.some((value, i) => value !== this.lastInputs[i]);
        this.lastInputs = inputs;
        return isCautious ? gotWorse : changed;
    }
    writeShares(shares, indent) {
        shares.forEach((share, { user }) => share.needs.forEach(({ available, wanted, proportion }, i) => {
            const need = user.needs[i];
            const stock = need.storage.getStock();
            need.available.setNewBaseValue(stock, need.storage.cumulates ? `Start of the day: ${roundNumber(stock, 2)}` : [], indent);
            need.proportion.setNewBaseValue(proportion, this.explainProportion(need, { available, wanted, proportion }), indent);
        }));
    }
    // ── Tooltips ──
    /** `available` and `wanted` are sums of other Variables. They only explain the proportion, the calculation does its own. */
    connectTotals(need) {
        const { storage, user } = need;
        const producers = this.users.filter(({ makes, round }) => makes && makes.storage === storage && round < user.round);
        const earlier = storage.demands.filter(other => other.user.round < user.round);
        need.sharers = storage.demands.filter(other => other.user.round === user.round);
        setTerms(need.available, [...storage.outsideSupplies, ...producers.map(({ makes }) => makes.output)], [storage.owedToday, ...earlier.map(({ taken }) => taken)]);
        setTerms(need.wanted, need.sharers.map(({ amount }) => amount));
    }
    explainProportion(need, { available, wanted, proportion }) {
        if (wanted === 0 || need.amount.currentValue === 0) return ['Nothing is needed'];
        const isShared = need.sharers.filter(({ amount }) => amount.currentValue !== 0).length > 1;
        const isSimple = Math.abs(proportion - Math.min(1, available / wanted)) < 1e-6;
        return [
            explain('There is', need.available),
            isShared ? explain('Shared evenly by all who want it now', need.wanted) : explain('Needed', need.amount),
            ...(isSimple ? [] : ['Some of them lack something else, which leaves more for the rest']),
        ];
    }
}
