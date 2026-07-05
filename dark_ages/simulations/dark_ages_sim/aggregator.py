"""
aggregator.py — Python port of src/game_logic/variable/aggregator.js

AggregatorModifier: subscribes to a list of Variables and aggregates them
via a callback, storing the result in an internal Variable.
"""

from __future__ import annotations

from typing import Any, Callable

from .modifier import VariableModifier
from .variable import Variable


class AggregatorModifier(VariableModifier):
    """
    Extends VariableModifier. Aggregates over a list of objects to compute
    a Variable's value.

    Props (dict):
      aggregatorCallback  — (variable, variables) -> {value, explanation} | {modifiers}
      aggregatorList      — list of objects to aggregate over
      OR aggregate        — single object (wrapped in a list)
      keys                — list of key-path arrays for navigating from each object to its Variable
      type                — modifier type constant (required)
      startingValue       — initial value for the internal Variable (default: 0)
    """

    def __init__(self, props: dict[str, Any]) -> None:
        super().__init__(props)

        self.aggregator_callback: Callable = props.get("aggregatorCallback", None)
        self.aggregator_list: list = props.get("aggregatorList", None)

        if self.aggregator_list is not None and props.get("aggregate") is not None:
            raise ValueError("AggregatorModifier: cannot provide both 'aggregatorList' and 'aggregate'")
        if self.aggregator_list is None and props.get("aggregate") is not None:
            self.aggregator_list = [props["aggregate"]]

        self.keys = props.get("keys", None)

        if self.aggregator_callback is None or self.aggregator_list is None or self.keys is None:
            raise ValueError(
                "AggregatorModifier: 'aggregatorCallback', 'aggregatorList'/'aggregate', and 'keys' are all required"
            )
        if not isinstance(self.keys, list):
            raise ValueError("AggregatorModifier: 'keys' must be a list")

        self.variable_subscriptions: list[dict] = []
        self.variables: list[Variable] = []
        self._resubscribe_to_variables(0)

    def modify(self, value: float, indent: int = 0, display_round: int = 3) -> dict:
        self._resubscribe_to_variables(indent)
        return super().modify(value, indent, display_round)

    def aggregate(self, indent: int = 0) -> None:
        result = self.aggregator_callback(self.variable, self.variables)
        if "modifiers" in result:
            self.variable.set_modifiers(result["modifiers"], indent)
        else:
            self.variable.set_new_base_value(result["value"], result["explanation"], indent)

    def get_variables(self, aggregator_list: list, keys_list: list) -> list[Variable]:
        """
        Navigate from each object in aggregator_list using the corresponding
        key-path array to find its Variable.
        """
        variables: list[Variable] = []
        for index, obj in enumerate(aggregator_list):
            variable = obj
            for keys in keys_list[index]:
                if not isinstance(keys, list):
                    keys = [keys]
                for key in keys:
                    if isinstance(variable, dict):
                        variable = variable[key]
                    else:
                        variable = getattr(variable, key)
                    if variable is None:
                        raise ValueError(f"AggregatorModifier: undefined variable at key '{key}'")
            if not isinstance(variable, Variable):
                raise ValueError("AggregatorModifier: key path did not lead to a Variable")
            variables.append(variable)
        return variables

    def _resubscribe_to_variables(self, indent: int = 0) -> None:
        # Unsubscribe from old variables
        for i, var in enumerate(self.variables):
            for sub in self.variable_subscriptions:
                var.unsubscribe(sub)

        self.variables = self.get_variables(self.aggregator_list, self.keys)
        self.variable_subscriptions = []
        for var in self.variables:
            sub = var.subscribe(lambda ind, v=var: self.aggregate(ind), 1, "aggregator")
            self.variable_subscriptions.append(sub)

        self.aggregate(indent)
