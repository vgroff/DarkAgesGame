
export const successText = "success";
export const failureText = "failure";
export const majorSuccessText = "major success";
export const majorFailureText = "major failure";
export const defaultMajorModifier = 0.33;

/** Rolls with exactly the chances of getProbabilities(), as those are what the player sees */
export function rollSuccess(successChance, majorModifier=defaultMajorModifier) {
    const chances = getProbabilities(successChance, majorModifier);
    const anySuccess = chances.majorSuccessText + chances.successText;
    const roll = Math.random();
    if (roll < chances.majorSuccessText) {
        return majorSuccessText;
    } else if (roll < anySuccess) {
        return successText;
    } else if (roll < anySuccess + chances.majorFailureText) {
        return majorFailureText;
    } else {
        return failureText;
    }
}

/** The chance of each result. Skills can push the chance of success below 0 or above 1, which counts as 0 or 1. */
export function getProbabilities(successChance, majorModifier=defaultMajorModifier) {
    successChance = Math.min(1, Math.max(0, successChance));
    return {
        successText: successChance * (1-majorModifier),
        majorSuccessText: successChance * majorModifier,
        failureText: (1 - successChance) * (1-majorModifier),
        majorFailureText: (1 - successChance) * majorModifier,    
    }
}

export function successToNumber(successFailure, majorModifier=0.5) { // majorModifier=2 for linear behaviour
    if (successFailure === successText) {
        return 1;
    } else if (successFailure === majorSuccessText) {
        return 1+majorModifier;
    } else if (successFailure === failureText) {
        return -1;
    } else if (successFailure === majorFailureText) {
        return -1-majorModifier;
    } else {
        throw Error("what")
    }
}

export function successToQualityText(successFailure) {
    if (successFailure === successText) {
        return 'good';
    } else if (successFailure === majorSuccessText) {
        return 'great';
    } else if (successFailure === failureText) {
        return 'poor';
    } else if (successFailure === majorFailureText) {
        return 'very poor';
    } else {
        throw Error("what")
    }
}

export function successToTruthy(successFailure) {
    if (successFailure === successText) {
        return true;
    } else if (successFailure === majorSuccessText) {
        return true;
    } else if (successFailure === failureText) {
        return false;
    } else if (successFailure === majorFailureText) {
        return false;
    } else {
        throw Error("what")
    }
}

export function chooseRandomly(array) {
    return array[Math.floor(Math.random()*array.length)];
}