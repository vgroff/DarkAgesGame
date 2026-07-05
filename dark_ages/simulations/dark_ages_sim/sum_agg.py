"""
sum_agg.py — Python port of src/game_logic/variable/sumAgg.js

SumAggModifier: sums a list of Variables accessed via a key path.
Extends ListAggModifier.

Known bug (ported faithfully from JS):
  useModifiers=False returns {value, text} but AggregatorModifier.aggregate()
  reads result["explanation"] (KeyError / None), causing "Need explanation" to
  raise. Only useModifiers=True (the default) works correctly.
"""

from __future__ import annotations

from typing import Any

from .list_agg_modifier import ListAggModifier
from .modifier import VariableModifier, ADDITION


class SumAggModifier(ListAggModifier):
    """
    Sums all Variables in the list.

    useModifiers=True (default):
      Returns {modifiers: [VariableModifier(v, ADDITION) for v in variables]}
      This sets the target variable's modifiers to be the sum of all sources,
      maintaining full reactivity and tooltip breakdowns.

    useModifiers=False (broken — known bug, documented):
      Returns {value, text} but aggregate() reads result["explanation"],
      causing a "Need explanation" error. Do not use.
    """

    def __init__(self, props: dict[str, Any]) -> None:
        use_modifiers = props.get("useModifiers", True)

        def aggregator_callback(variable, variables, modifiers=use_modifiers):
            if modifiers is None:
                modifiers = True
            if not modifiers:
                # Known broken path — mirrors JS bug exactly
                return {
                    "value": sum(v.current_value for v in variables),
                    "text": "Sum of: " + ", ".join(
                        f"{v.owner.name if v.owner else ''} {v.name}: {v.current_value}"
                        for v in variables
                    ),
                    # NOTE: "explanation" key is missing here — this is the known bug.
                    # aggregate() will raise "Need explanation" when it reads result["explanation"].
                }
            else:
                return {
                    "modifiers": [
                        VariableModifier({"variable": v, "type": ADDITION})
                        for v in variables
                    ]
                }

        props["aggregatorCallback"] = aggregator_callback
        super().__init__(props)
