"""
trending_variable.py — Python port of src/game_logic/variable/trendingVariable.js

TrendingVariable: a Variable that smoothly interpolates currentValue toward a
target, preventing instant jumps. Used for happiness and health.
"""

from __future__ import annotations

from typing import Any

from .modifier import round_number
from .variable import Variable


class TrendingVariable(Variable):
    """
    A Variable that smoothly trends toward its "true" value.

    On each timer tick, storeCurrentValue() is called:
      - Saves trendingValueAtTurnStart = currentValue
      - Calls recalculate() which applies modifiers quietly to get the target,
        then calls trend() to interpolate.

    Props (dict) — same as Variable plus:
      timer              — required Variable (the game clock)
      trendingRoundTo    — decimal places for rounding (required)
      trendingSpeed      — speed for both directions (OR use up/down separately)
      trendingUpSpeed    — speed when trending upward (0..1, 1 = instant)
      trendingDownSpeed  — speed when trending downward (0..1)
      smallestTrend      — minimum change before snapping to target
    """

    def __init__(self, props: dict[str, Any]) -> None:
        # Validate and store all TrendingVariable-specific fields BEFORE calling
        # super().__init__(), because super().__init__() calls recalculate() which
        # calls trend(), and trend() needs these fields to exist.

        timer = props.get("timer", None)
        if timer is None:
            raise ValueError("TrendingVariable: 'timer' is required")

        trending_round_to = props.get("trendingRoundTo", None)
        if not trending_round_to:
            raise ValueError("TrendingVariable: 'trendingRoundTo' is required")

        trending_speed = props.get("trendingSpeed", None)
        trending_up_speed = props.get("trendingUpSpeed", None)
        trending_down_speed = props.get("trendingDownSpeed", None)

        if trending_speed is None and not (
            trending_down_speed is not None and trending_up_speed is not None
        ):
            raise ValueError("TrendingVariable: needs 'trendingSpeed' or both 'trendingUpSpeed' and 'trendingDownSpeed'")

        smallest_trend = props.get("smallestTrend", None)
        if not smallest_trend:
            raise ValueError("TrendingVariable: 'smallestTrend' is required")

        # Set fields before super().__init__() so trend() can use them
        self.timer: Variable = timer
        self.trending_round_to: int = trending_round_to
        self.trending_speed: float | None = trending_speed
        self.trending_up_speed: float | None = trending_up_speed
        self.trending_down_speed: float | None = trending_down_speed
        self.smallest_trend: float = smallest_trend
        self.currently_trending_to: float = 0.0
        self.trending_value_at_turn_start: float | None = None
        self.trending_change: float = 0.0
        self.timer_start_val: float = timer.current_value

        super().__init__(props)

        # After super().__init__(), current_value is set — sync currently_trending_to
        self.currently_trending_to = self.current_value

        # Subscribe to timer ticks
        self.timer.subscribe(lambda indent: self.store_current_value())

    def recalculate(self, reason: str = "", indent: int = 0, quietly: bool = False) -> None:
        """
        Override: compute the target value quietly (without notifying subscribers),
        then apply the trending interpolation.
        """
        super().recalculate(f"trending - {reason}", indent, quietly=True)
        self.trend(indent)

    def trend(self, indent: int = 0) -> None:
        """Apply one step of the trending interpolation."""
        self.currently_trending_to = round_number(self.current_value, self.trending_round_to)

        # On first tick (or before any tick), snap immediately
        if self.trending_value_at_turn_start is None or self.timer_start_val is None:
            self.trending_value_at_turn_start = self.currently_trending_to

        # Choose speed based on direction
        if self.currently_trending_to < self.trending_value_at_turn_start:
            speed = self.trending_down_speed if self.trending_down_speed is not None else self.trending_speed
        elif self.trending_up_speed is not None and self.currently_trending_to > self.trending_value_at_turn_start:
            speed = self.trending_up_speed
        else:
            speed = 1.0

        self.current_value = (
            speed * self.currently_trending_to
            + (1 - speed) * self.trending_value_at_turn_start
        )
        self.trending_change = self.current_value - self.trending_value_at_turn_start

        # Append trending explanation (avoid duplicates)
        text_expl = (
            f"Trending at speed:{speed} from "
            f"{round_number(self.trending_value_at_turn_start, self.display_round)} to "
            f"{round_number(self.current_value, self.display_round)} towards "
            f"{round_number(self.currently_trending_to, self.display_round)}"
        )
        last = self.explanations[-1] if self.explanations else None
        last_text = last.get("text") if isinstance(last, dict) else last
        if last_text != text_expl:
            self.explanations.append({"text": text_expl})

        import math
        if math.isnan(self.current_value):
            raise ValueError("TrendingVariable.trend: NaN")

        self.current_value = round_number(self.current_value, self.trending_round_to)

        # Snap to target when close enough
        if abs(self.current_value - self.currently_trending_to) < self.smallest_trend:
            self.current_value = self.currently_trending_to

        # Respect depth guard
        if self.current_depth < 2:
            self.call_subscribers(indent + 1)

    def store_current_value(self) -> None:
        """Called on each timer tick. Saves current value and recalculates."""
        self.trending_value_at_turn_start = self.current_value
        self.recalculate("new turn", 0)

    def force_reset_trend(self) -> None:
        """
        Snap trendingValueAtTurnStart to the current target immediately.
        Used during settlement construction to avoid trending from 0.
        """
        super().recalculate("force reset", 0, quietly=True)
        self.trending_value_at_turn_start = self.current_value
        self.recalculate("force reset", 0)

    def __repr__(self) -> str:
        return (
            f"TrendingVariable({self.name!r}, current={self.current_value}, "
            f"target={self.currently_trending_to})"
        )
