import { sameElements } from "./aggregator";
import { ListAggModifier } from "./listAggModifier";
import { VariableModifier } from "./modifier";

export class SumAggModifier extends ListAggModifier { 

    constructor(props) {
        // Keep the modifiers for as long as the list of variables stays the same
        let summedVariables = [];
        let sumModifiers = [];
        // A modifier for each variable, so that the tooltip shows each of them
        props.aggregatorCallback = (variable, variables) => {
            if (!sameElements(variables, summedVariables)) {
                summedVariables = variables;
                sumModifiers = variables.map(variable => new VariableModifier({variable, type:'addition'}));
            }
            return {modifiers: sumModifiers};
        }
        super(props);
    }
}