"""
cumulator.py — Python port of src/game_logic/variable/cumulator.js

Cumulator: a Variable that accumulates over time by "banking" its currentValue
into baseValue on each timer tick.
"""

from __future__ import annotations

from typing import Any

from .modifier import round_number
from .variable import Variable


class Cumulator(Variable):
    """
    A Variable that accumulates over time.

    On each timer tick, aggregate() is called:
      - Records valueAtTurnStart = currentValue
      - Computes excessAmount (production that couldn't be stored)
      - Banks: sets baseValue = currentValue

    Props (dict) — same as Variable plus:
      timer  — required Variable (the game clock)
    """

    def __init__(self, props: dict[str, Any]) -> None:
        super().__init__(props)
        self.timer: Variable = props.get("timer", None)
        if self.timer is None:
            raise ValueError("Cumulator: 'timer' is required")

        self.previous_agg: int = -1
        self.expected_change: float = 0.0
        self.excess_amount: float = 0.0
        self.value_at_turn_start: float = self.base_value

        # Subscribe to timer ticks
        self.timer.subscribe(lambda indent: self.aggregate())

        # Subscribe to self to keep expected_change up to date
        self.subscribe(lambda indent: self._recalculate_last_change(), 1)

    def _recalculate_last_change(self) -> None:
        self.expected_change = self.current_value - self.base_value

    def aggregate(self) -> None:
        """
        Called on each timer tick. Banks currentValue into baseValue and
        computes excessAmount.

        excessAmount fix: we apply all modifiers to baseValue directly
        (without the min/max clamp) to get the true uncapped value.
        Using expectedChange = currentValue - baseValue would give 0 when
        storage is full because currentValue is already clamped to max.
        """
        self.value_at_turn_start = self.current_value

        # Compute excess: apply modifiers to baseValue without clamping
        if self.max is not None:
            uncapped = self.base_value
            for modifier in self.modifiers:
                result = modifier.modify(uncapped, 0, self.display_round)
                uncapped = result["result"]
            max_val = self.max.current_value
            self.excess_amount = max(0.0, uncapped - max_val)
        else:
            self.excess_amount = 0.0

        if self.base_value != self.current_value:
            self.set_new_base_value(
                self.current_value,
                f"Turn start: {round_number(self.value_at_turn_start, self.display_round)}",
                0,
            )
            self._recalculate_last_change()

    def __repr__(self) -> str:
        return (
            f"Cumulator({self.name!r}, current={self.current_value}, "
            f"base={self.base_value}, expected_change={self.expected_change})"
        )
