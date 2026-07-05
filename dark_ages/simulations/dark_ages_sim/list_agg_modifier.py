"""
list_agg_modifier.py — Python port of src/game_logic/variable/listAggModifier.js

ListAggModifier: aggregates over a list accessed via a key path from a single
root object. Extends AggregatorModifier.
"""

from __future__ import annotations

from typing import Any

from .aggregator import AggregatorModifier
from .variable import Variable


class ListAggModifier(AggregatorModifier):
    """
    Extends AggregatorModifier. Aggregates over a list accessed via a key path.

    Constructor validation:
      - keys must have exactly length 2
      - keys[0] and keys[1] must not be nested lists (1D only)
      - aggregatorList must have exactly 1 element

    keys[0] — path from root object to the list
    keys[1] — path from each list item to its Variable

    Example:
        ListAggModifier({
            aggregate: game,
            keys: [["settlements"], ["market", "netMarketIncome"]],
            type: ADDITION,
            aggregatorCallback: ...,
        })
    """

    def __init__(self, props: dict[str, Any]) -> None:
        super().__init__(props)
        # Re-assign aggregatorCallback in case subclass overrides it before super().__init__
        self.aggregator_callback = props.get("aggregatorCallback", self.aggregator_callback)

        if len(self.keys) != 2:
            raise ValueError("ListAggModifier: 'keys' must have exactly 2 elements")

        # keys[0] and keys[1] must be flat lists (not nested)
        if self.keys[0] and isinstance(self.keys[0][0], list):
            raise ValueError("ListAggModifier: keys[0] must be a 1D list (not nested)")
        if self.keys[1] and isinstance(self.keys[1][0], list):
            raise ValueError("ListAggModifier: keys[1] must be a 1D list (not nested)")

        if self.aggregator_list is None or len(self.aggregator_list) != 1:
            raise ValueError("ListAggModifier: 'aggregatorList' must have exactly 1 element")

    def get_variables(self, aggregator_list: list, keys: list) -> list[Variable]:
        """
        Navigate from aggregatorList[0] using keys[0] to get the list,
        then navigate each item using keys[1] to get its Variable.
        """
        root = aggregator_list[0]

        # Navigate to the list using keys[0]
        lst = root
        for key in keys[0]:
            if isinstance(lst, dict):
                lst = lst[key]
            else:
                lst = getattr(lst, key)
            if lst is None:
                raise ValueError(f"ListAggModifier: undefined at key '{key}'")

        if not isinstance(lst, list):
            raise ValueError("ListAggModifier: keys[0] path did not lead to a list")

        # Navigate each item using keys[1]
        variables: list[Variable] = []
        for item in lst:
            obj = item
            for key in keys[1]:
                if isinstance(obj, dict):
                    val = obj.get(key)
                else:
                    val = getattr(obj, key, None)
                if val is None:
                    raise ValueError(f"ListAggModifier: undefined variable at key '{key}'")
                obj = val
            if not isinstance(obj, Variable):
                raise ValueError("ListAggModifier: key path did not lead to a Variable")
            variables.append(obj)

        return variables
