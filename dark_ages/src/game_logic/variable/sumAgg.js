import { sameElements } from "./aggregator";
import { ListAggModifier } from "./listAggModifier";
import { VariableModifier } from "./modifier";

export class SumAggModifier extends ListAggModifier { 

    constructor(props) {
        // Keep the modifiers for as long as the list of variables stays the same
        let summedVariables = [];
        let sumModifiers = [];
        props.aggregatorCallback = (variable, variables, modifiers=props.useModifiers) => {
            if (modifiers === undefined) {modifiers = true}
            if (!modifiers) {
                return {
                    value: variables.reduce((partial_sum, variable) => partial_sum + variable.currentValue, 0),
                    text: variables.reduce((partial_sum, variable) => `${partial_sum} ${variable.owner.name} ${variable.name}: ${variable.currentValue},`, "Sum of: "),
                }
            } else {
                if (!sameElements(variables, summedVariables)) {
                    summedVariables = variables;
                    sumModifiers = variables.map(variable => new VariableModifier({variable, type:'addition'}));
                }
                return {modifiers: sumModifiers};
            }
        }
        super(props);
    }
}