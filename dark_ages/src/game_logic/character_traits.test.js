/**
 * character_traits.test.js
 *
 * Traits, cultures, religions and privileges of a character who leads a settlement: every one of them does what its
 * text says and can be undone exactly, and the clock waits for choices. Which culture has which trait, and what a new
 * leader brings along, is in character_culture.test.js.
 */

import {
    AbilityTraits, Character, ChildhoodTraits, CULTURE_NAMES, Cultures, Faction, FameTraits, getAllowedReligions, PersonalityTraits,
    TrinketTraits,
} from './character';
import Game from './game';
import { daysInYear } from './seasons';
import { addition, multiplication } from './variable/modifier';
import { CharacterBonus, SimpleSettlementModifier } from './settlement/bonus';
import { makeVillage, nextDay, setUpEnvironment, setValue } from './settlement/resourceTestHelpers';
import { Resources } from './settlement/resource';

setUpEnvironment();

const TRAIT_GROUPS = [ChildhoodTraits, AbilityTraits, PersonalityTraits, FameTraits, TrinketTraits];
const TRAITS = TRAIT_GROUPS.flat().map(Trait => [new Trait().name, Trait]);
const CULTURES = Object.entries(Cultures);
const RELIGIONS = [...new Set(CULTURES.flatMap(([, Culture]) => getAllowedReligions(new Culture())))].map(Religion => [new Religion().name, Religion]);
const SKILLS = ['legitimacy', 'diplomacy', 'strategy', 'administration'];

/** A player with a village, and some of each skill, so that a percentage of it isn't 0 */
function makeLeader({ traits = false } = {}) {
    const village = makeVillage({ stock: { food: 400, coal: 150 } });
    const player = village.game.playerCharacter;
    if (!traits) {
        Object.values(player.traitGroups).forEach(({ trait }) => player.removeTrait(trait));
    }
    SKILLS.forEach(skill => setValue(player[skill], 0.3));
    return { ...village, player, faction: player.faction };
}

/** Everything that a trait can change */
const getState = ({ player, settlement }) => Object.fromEntries([
    ...[...SKILLS, 'administrativeEfficiency'].map(key => [key, player[key]]),
    ...['happiness', 'health', 'generalProductivity', 'tradeFactor', 'rebellionSupport', 'rebellionDecay', 'support', 'localLegitimacy', 'armyStrength']
        .map(key => [`settlement ${key}`, settlement[key]]),
    ...settlement.resourceBuildings.map(building => [building.name, building.productivity]),
].map(([key, variable]) => [key, variable.currentValue]));

const getVariable = ({ player, settlement }, effect) => {
    if (effect instanceof CharacterBonus) {
        return player[effect.variableAccessor];
    }
    return effect instanceof SimpleSettlementModifier ? effect.getVariable(settlement) : settlement.getBuildingByName(effect.buildingName).productivity;
};

/** Does each of these effects, by itself, what it says it does? */
function checkEffects(leader, effects) {
    effects.forEach(effect => {
        const variable = getVariable(leader, effect);
        const before = variable.currentValue;
        leader.player.activateBonus(effect);
        const { type = multiplication, amount } = effect;
        const isImprovement = type === addition ? amount > 0 : amount > 1;
        const text = effect.getEffectText();
        // [text] is only there to see which one failed
        expect([text, Math.sign(variable.currentValue - before)]).toEqual([text, isImprovement ? 1 : -1]);
        const [, word, size] = text.match(/^(Increase|Decrease) .* by ([\d.]+)%?( \(before multipliers\))?$/);
        expect([text, text.includes('before multipliers')]).toEqual([text, type !== multiplication]);
        expect([text, word]).toEqual([text, isImprovement ? 'Increase' : 'Decrease']);
        const number = (word === 'Decrease' ? -1 : 1) * size;
        const change = type === addition ? variable.currentValue - before : (variable.currentValue / before - 1) * 100;
        // The text, happiness etc. are rounded, and a percentage of another trait also applies to what is added
        expect([text, Math.abs(change - number) < (type === addition ? 0.006 + 0.06 * Math.abs(number) : 0.8)]).toEqual([text, true]);
        leader.player.deactivateBonus(effect);
        expect([text, variable.currentValue]).toEqual([text, before]);
    });
}

describe('Traits', () => {
    test.each(TRAITS)('%s does what it says, and is undone exactly', (name, Trait) => {
        const leader = makeLeader();
        checkEffects(leader, new Trait().getEffects());
        const before = getState(leader);
        const trait = new Trait();
        leader.player.addTrait(trait);
        const during = getState(leader);
        expect(during).not.toEqual(before);
        leader.player.removeTrait(trait);
        expect(getState(leader)).toEqual(before);
        leader.player.addTrait(trait);
        expect(getState(leader)).toEqual(during);
    });

    test('skills reach the settlement: administration, strategy, diplomacy and legitimacy', () => {
        const leader = makeVillage({ stock: { food: 400, coal: 150, 'iron weaponry': 5 } });
        const { settlement, game: { playerCharacter: player } } = leader;
        setValue(player.administration, 0);
        expect(settlement.armSoldiers(Resources.ironSpears, 5)).toBe(true);
        [['administration', 'generalProductivity'], ['strategy', 'armyStrength'], ['diplomacy', 'support'], ['legitimacy', 'support']].forEach(([skill, effect]) => {
            const before = settlement[effect].currentValue;
            const base = player[skill].baseValue;
            setValue(player[skill], base + 0.3);
            expect([skill, settlement[effect].currentValue > before]).toEqual([skill, true]);
            setValue(player[skill], base);
            expect([skill, settlement[effect].currentValue]).toEqual([skill, before]);
        });
    });

    test('a character has one trait of each group', () => {
        const { player } = makeLeader();
        const [First, Second] = AbilityTraits;
        player.addTrait(new First());
        expect(() => player.addTrait(new Second())).toThrow();
    });

    test('a random character gets one of each group', () => {
        const { game: { npcCharacter } } = makeVillage();
        Object.values(npcCharacter.traitGroups).forEach(({ trait, choices }) =>
            expect(choices.some(Trait => trait instanceof Trait)).toBe(true));
    });
});

describe('The clock waits until the player has chosen all traits', () => {
    test('and waits again when one is taken away', () => {
        const { gameClock, playerCharacter: player } = new Game({ id: 'test', eventBanUntilDay: 1e9 });
        gameClock.forceTick();
        expect(gameClock.currentValue).toBe(0);
        const traits = TRAIT_GROUPS.map(([Trait]) => new Trait());
        traits.forEach(trait => {
            expect(gameClock.isForceStopped()).toBe(true);
            player.addTrait(trait);
        });
        gameClock.forceTick();
        expect(gameClock.currentValue).toBe(1);

        player.removeTrait(traits[0]);
        player.removeTrait(traits[1]);
        player.addTrait(traits[0]);
        gameClock.forceTick();
        expect(gameClock.currentValue).toBe(1);
        player.addTrait(traits[1]);
        gameClock.forceTick();
        expect(gameClock.currentValue).toBe(2);
    });

    test('but not for anyone else', () => {
        const { game } = makeVillage();
        const { npcCharacter } = game;
        npcCharacter.removeTrait(npcCharacter.traitGroups.fameTrait.trait);
        expect(game.gameClock.isForceStopped()).toBe(false);
    });
});

describe('Cultures and religions', () => {
    test.each(CULTURES)('every trait of the %s culture does what it says', (name, Culture) => {
        const leader = makeLeader();
        setValue(leader.player.legitimacy, -0.5); // People are unhappy enough to rebel, so that a percentage of that isn't 0
        expect(leader.settlement.rebellionSupport.currentValue).toBeGreaterThan(0);
        checkEffects(leader, new Culture().getTraits().flatMap(trait => trait.getEffects()));
    });

    test.each(RELIGIONS)('every trait of the %s religion does what it says', (name, Religion) => {
        checkEffects(makeLeader(), new Religion().getTraits().flatMap(trait => trait.getEffects()));
    });

    test.each(CULTURES)('from %s to any other culture and back changes nothing, and the religion always fits', (name, Culture) => {
        const leader = makeLeader({ traits: true });
        const { player } = leader;
        player.changeCulture(new Culture());
        const { religion } = player;
        const before = getState(leader);
        const states = CULTURES.filter(([, Other]) => Other !== Culture).map(([, Other]) => {
            player.changeCulture(new Other());
            expect(getAllowedReligions(player.culture)).toContain(player.religion.constructor);
            const state = getState(leader);
            player.changeCulture(new Culture());
            player.changeReligion(new religion.constructor());
            expect(getState(leader)).toEqual(before);
            return JSON.stringify(state);
        });
        expect(new Set([JSON.stringify(before), ...states]).size).toBe(CULTURES.length); // All different
    });

    test('a default name follows the culture, a name that the player chose does not', () => {
        const { player, settlement } = makeLeader();
        const names = culture => [CULTURE_NAMES[culture].characterNames, CULTURE_NAMES[culture].settlementNames];
        ['Viking', 'Roman'].forEach(culture => {
            player.changeCulture(new Cultures[culture]());
            expect(names(culture)[0]).toContain(player.name);
            expect(names(culture)[1]).toContain(settlement.name);
        });
        settlement.name = 'Home';
        settlement._nameIsDefault = false;
        player.changeCulture(new Cultures.Viking());
        expect(names('Viking')[0]).toContain(player.name);
        expect(settlement.name).toBe('Home');
        player.name = 'Me';
        player._nameIsDefault = false;
        player.changeCulture(new Cultures.Roman());
        expect(player.name).toBe('Me');
    });

    test('the text for the player names every trait, and in full also every effect', () => {
        [...CULTURES, ...RELIGIONS].forEach(([, Class]) => {
            const source = new Class();
            const traits = source.getTraits();
            const [short, full] = [false, true].map(extensive => source.getText(extensive).join('\n'));
            expect(short).toContain(source.name);
            traits.forEach(trait => {
                expect(short).toContain(trait.name);
                trait.getEffects().forEach(effect => expect(full).toContain(effect.getEffectText()));
            });
        });
    });
});

describe('Privileges', () => {
    const NOBLE = 0, CITIZEN = 1, CLERGY = 2;

    test('every level does what it says', () => {
        const leader = makeLeader();
        leader.faction.privileges.flatMap(({ traits }) => traits).forEach(trait => {
            const isActive = leader.player.traits.includes(trait);
            if (isActive) leader.player.removeTrait(trait);
            checkEffects(leader, trait.getEffects());
            if (isActive) leader.player.addTrait(trait);
        });
    });

    test('the more the nobles get, the more legitimate the ruler and the less productive everyone', () => {
        const { faction, player, settlement } = makeLeader();
        const values = [4, 3, 2, 1, 0].map(level => {
            expect(faction.privileges[NOBLE].num).toBe(level);
            const result = [player.legitimacy.currentValue, settlement.generalProductivity.currentValue];
            if (level > 0) faction.changePrivilegeTentatively(NOBLE, -1);
            return result;
        });
        values.slice(1).forEach(([legitimacy, productivity], i) => {
            expect(legitimacy).toBeLessThan(values[i][0]);
            expect(productivity).toBeGreaterThan(values[i][1]);
        });
    });

    test('there is a maximum for all of them together', () => {
        const leader = makeLeader({ traits: true });
        const { faction, game } = leader;
        expect(faction.getNumPrivileges()).toBe(faction.numPrivilegesAllowed);
        const before = getState(leader);
        faction.changePrivilegeTentatively(CITIZEN, 1);
        expect(faction.privileges[CITIZEN].num).toBe(0);
        expect(getState(leader)).toEqual(before);
        expect(game.gameClock.isForceStopped()).toBe(false);

        faction.changePrivilegeTentatively(NOBLE, -1);
        faction.changePrivilegeTentatively(CITIZEN, 1);
        faction.changePrivilegeTentatively(CLERGY, 1);
        expect(faction.privileges.map(({ num }) => num)).toEqual([3, 1, 0]);
    });

    test('the clock waits until changes are confirmed or taken back, and taking them back is free', () => {
        const leader = makeLeader({ traits: true });
        const { faction, player, game: { gameClock } } = leader;
        const before = getState(leader);
        faction.changePrivilegeTentatively(NOBLE, -1);
        faction.changePrivilegeTentatively(CLERGY, 1);
        expect(getState(leader)).not.toEqual(before);
        expect(gameClock.isForceStopped()).toBe(true);
        faction.changePrivilegeTentatively(CLERGY, -1);
        expect(gameClock.isForceStopped()).toBe(true);
        faction.changePrivilegeTentatively(NOBLE, 1);
        expect(gameClock.isForceStopped()).toBe(false);
        expect(getState(leader)).toEqual(before);
        const { legitimacy } = player;
        faction.confirmPrivilegeChanges(); // Nothing to confirm
        expect(legitimacy.currentValue).toBe(before.legitimacy);
    });

    test('confirming costs legitimacy, which comes back over five years', () => {
        const leader = makeLeader({ traits: true });
        const { faction, player: { legitimacy }, game: { gameClock }, settlement } = leader;
        [settlement.happiness, settlement.health].forEach(variable => setValue(variable, 5)); // Nobody rebels or dies
        faction.changePrivilegeTentatively(NOBLE, -1);
        const settled = legitimacy.currentValue;
        faction.confirmPrivilegeChanges();
        expect(gameClock.isForceStopped()).toBe(false);
        const malus = settled - legitimacy.currentValue;
        expect(malus).toBeGreaterThan(0.01);
        let last = malus;
        for (let year = 1; year <= 5; year++) {
            for (let day = 0; day < daysInYear; day++) nextDay(leader);
            const left = settled - legitimacy.currentValue;
            expect(left).toBeCloseTo(malus * (1 - year / 5));
            expect(left).toBeLessThan(last);
            last = left;
        }
        expect(legitimacy.currentValue).toBe(settled);
        nextDay(leader);
        expect(legitimacy.currentValue).toBe(settled);
    });

    test('of one faction do nothing to another', () => {
        const { game: { npcCharacter }, faction } = makeLeader();
        const before = npcCharacter.legitimacy.currentValue;
        faction.changePrivilegeTentatively(NOBLE, -1);
        expect(npcCharacter.legitimacy.currentValue).toBe(before);
        expect(npcCharacter.faction.privileges[NOBLE].num).toBe(4);
    });

    test('a character can join the faction of another, when created or later', () => {
        // Nothing in the game does this yet
        const { game: { gameClock }, faction } = makeLeader();
        const makeCharacter = props => new Character({ name: 'member', culture: new Cultures.Celtic(), gameClock, ...props });
        const getTraitNames = character => character.traits.map(trait => trait.name).sort();
        const first = makeCharacter({ faction });
        const second = makeCharacter();
        const ownFaction = second.faction;
        second.setFaction(faction);
        expect(faction.members).toEqual([faction.leader, first, second]);
        expect(ownFaction.members).toEqual([]);
        expect(getTraitNames(second)).toEqual(getTraitNames(first));
        second.setFaction(ownFaction);
        expect(getTraitNames(second)).toEqual(getTraitNames(makeCharacter()));
        expect(faction.members).toEqual([faction.leader, first]);
    });

    test('a member brings its settlements, their income and their bankruptcy', () => {
        const { game: { npcCharacter }, faction, player } = makeLeader();
        const [npcSettlement] = npcCharacter.settlements;
        const oldFaction = npcCharacter.faction;
        const income = npcSettlement.market.netMarketIncome;
        setValue(income, 3);
        const before = [faction, oldFaction].map(({ treasury }) => treasury.expectedChange);
        npcCharacter.setFaction(faction);
        expect(faction.settlements).toEqual([...player.settlements, npcSettlement]);
        expect(faction.treasury.expectedChange).toBeCloseTo(before[0] + 3);
        expect(oldFaction.treasury.expectedChange).toBeCloseTo(before[1] - 3);
        setValue(faction.bankrupt, 1);
        expect(npcSettlement.bankrupt.currentValue).toBe(1);
        setValue(oldFaction.bankrupt, 0);
        expect(npcSettlement.bankrupt.currentValue).toBe(1);
    });

    test('a faction needs a leader', () => {
        expect(() => new Faction({ name: 'nobody' })).toThrow();
    });
});
