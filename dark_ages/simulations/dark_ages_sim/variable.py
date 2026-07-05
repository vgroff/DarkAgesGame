"""
variable.py — Python port of src/game_logic/variable/variable.js

Variable base class. No React/UI code — pure logic only.
"""

from __future__ import annotations

import math
from weakref import WeakKeyDictionary
from typing import Any, Callable

from .modifier import AbstractModifier, round_number

UNNAMED_VARIABLE_NAME = "unnamed variable"


class Variable:
    """
    Fundamental unit of game state. Reactive: when currentValue changes,
    all subscribers are notified in priority order.

    Props (dict):
      name          — display name (default: 'unnamed variable')
      owner         — reference to owning object (for display)
      startingValue — initial base value (default: 0)
      modifiers     — list of AbstractModifier objects
      min           — Variable used as minimum bound
      max           — Variable used as maximum bound
      displayRound  — decimal places for display (default: 2)
    """

    def __init__(self, props: dict[str, Any]) -> None:
        self.name: str = props.get("name", UNNAMED_VARIABLE_NAME)
        self.owner = props.get("owner", None)
        self.display_round: int = props.get("displayRound", 2)
        self.print_subs: bool = props.get("printSubs", False)

        self.base_value: float = 0.0
        self.current_value: float = 0.0
        self.subscriptions: list[dict] = []
        self.current_depth: int = 0
        self.explanations: list = []
        self.abridged_explanations: list = []
        self.base_value_explanations: list = []
        self.modifiers: list[AbstractModifier] = []
        self.modifier_callbacks: list[dict] = []
        self._subscription_sources: WeakKeyDictionary = WeakKeyDictionary()
        self._initializing: bool = False

        self.max: Variable | None = props.get("max", None)
        self.min: Variable | None = props.get("min", None)

        if self.max is not None:
            self.max.subscribe(lambda indent: self.recalculate("max changed", indent), 1, "using as a max")
        if self.min is not None:
            self.min.subscribe(lambda indent: self.recalculate("min changed", indent), 1, "using as a min")

        starting_value = props.get("startingValue", 0)
        self.set_new_base_value(starting_value, f"init base value: {round_number(starting_value, self.display_round)}", 0)

        if props.get("modifiers"):
            self.set_modifiers(props["modifiers"])

        self.recalculate("init", 0)

    # ── Subscriptions ──────────────────────────────────────────────────────────

    def clear_subscriptions(self) -> None:
        self.subscriptions = []

    def subscribe(self, callback: Callable, priority: int = 0, reason: str = "") -> dict:
        obj = {"callback": callback, "priority": priority}
        self.subscriptions.append(obj)
        self.subscriptions.sort(key=lambda s: s["priority"], reverse=True)
        return obj

    def unsubscribe(self, callback_or_sub) -> None:
        if not self.subscriptions:
            return
        self.subscriptions = [
            s for s in self.subscriptions
            if s is not callback_or_sub and s.get("callback") is not callback_or_sub
        ]
        self.subscriptions.sort(key=lambda s: s["priority"], reverse=True)

    def call_subscribers(self, indent: int = 0) -> None:
        to_remove: list = []
        for sub in list(self.subscriptions):
            result = sub["callback"](indent)
            if result is False:
                to_remove.append(sub["callback"])
        for cb in to_remove:
            self.unsubscribe(cb)

    # ── Modifier management ────────────────────────────────────────────────────

    def add_modifier(self, modifier: AbstractModifier) -> None:
        if not isinstance(modifier, AbstractModifier):
            raise TypeError("add_modifier: argument must be an AbstractModifier")
        new_modifiers = list(self.modifiers) + [modifier]
        self.set_modifiers(new_modifiers)

    def add_modifiers(self, modifiers: list[AbstractModifier]) -> None:
        for m in modifiers:
            self.add_modifier(m)

    def remove_modifier(self, modifier: AbstractModifier) -> None:
        if not isinstance(modifier, AbstractModifier):
            raise TypeError("remove_modifier: argument must be an AbstractModifier")
        if modifier not in self.modifiers:
            raise ValueError("remove_modifier: modifier not found")
        self._remove_subscription_source(modifier)
        new_modifiers = [m for m in self.modifiers if m is not modifier]
        self.set_modifiers(new_modifiers)

    def set_modifiers(self, modifiers: list[AbstractModifier], indent: int = 0) -> None:
        if len(modifiers) == 0 and len(self.modifiers) == 0:
            return
        # Clean up old subscriptions
        for m in self.modifiers:
            if m is not None:
                self._remove_subscription_source(m)
        self.modifier_callbacks = []
        self.modifiers = modifiers
        self._subscribe_to_modifiers()
        self.recalculate("new modifiers", indent)

    def _subscribe_to_modifiers(self) -> None:
        if not self.modifiers:
            return
        for modifier in self.modifiers:
            if modifier is None:
                continue
            try:
                if hasattr(modifier, "init"):
                    modifier.init()
                callback = modifier.subscribe(
                    lambda indent, m=modifier: self._on_modifier_change(m, indent),
                    10,
                )
                if callback:
                    self._add_subscription_source(modifier, callback)
                    self.modifier_callbacks.append(callback)
            except Exception as e:
                print(f"Warning: failed to subscribe to modifier: {e}")

    def _on_modifier_change(self, modifier: AbstractModifier, indent: int) -> None:
        try:
            self.recalculate(f"modifier {modifier.name} changed", indent)
        except Exception as e:
            print(f"Error in modifier subscription: {e}")
            self._remove_subscription_source(modifier)

    # ── Base value ─────────────────────────────────────────────────────────────

    def set_new_base_value(self, base_value: float, explanations, indent: int = 0) -> None:
        if math.isnan(float(base_value)):
            raise ValueError("set_new_base_value: NaN value")
        if explanations is None:
            raise ValueError("Need explanation")

        # Clamp to min/max
        if self.max is not None and base_value > self.max.current_value:
            base_value = self.max.current_value
        elif self.min is not None and base_value < self.min.current_value:
            base_value = self.min.current_value

        recalc = base_value != self.base_value
        self.base_value = base_value

        if isinstance(explanations, list):
            self.base_value_explanations = explanations
        else:
            self.base_value_explanations = [explanations]

        if recalc:
            self.recalculate(f"set new base value - {explanations}", indent)

    # ── Recalculate ────────────────────────────────────────────────────────────

    def recalculate(self, reason: str = "", indent: int = 0, quietly: bool = False) -> None:
        if not quietly:
            self.current_depth += 1

        self.modifiers.sort(key=lambda m: m.priority())

        value = self.base_value
        explanations = list(self.base_value_explanations)
        abridged_explanations = list(self.base_value_explanations)

        for modifier in self.modifiers:
            result = modifier.modify(value, indent, self.display_round)
            if value != result["result"]:
                abridged_explanations.append({
                    "text": result["text"],
                    "variable": result.get("variable"),
                    "type": modifier.type,
                    "text_priority": result.get("text_priority", False),
                })
            explanations.append({
                "text": result["text"],
                "variable": result.get("variable"),
                "type": modifier.type,
                "text_priority": result.get("text_priority", False),
            })
            value = result["result"]
            if math.isnan(value):
                raise ValueError("recalculate: NaN produced by modifier")

        # Apply min/max clamp
        if self.max is not None and value > self.max.current_value:
            value = self.max.current_value
            explanations.append({"text": f"max value is {self.max.current_value}"})
            abridged_explanations.append({"text": f"max value is {self.max.current_value}"})
        elif self.min is not None and value < self.min.current_value:
            value = self.min.current_value
            explanations.append({"text": f"min value is {self.min.current_value}"})
            abridged_explanations.append({"text": f"min value is {self.min.current_value}"})

        # Epsilon check — mirrors JS exactly
        eps = 1e-8
        abs_change = abs(self.current_value - value)
        current_is_undefined = self.current_value is None
        significant = current_is_undefined or (
            abs_change > eps and (
                abs(self.current_value) < eps or
                abs_change / abs(self.current_value) > 2e-5
            )
        )

        if significant:
            self.current_value = value
            self.explanations = explanations
            self.abridged_explanations = abridged_explanations
            if self.current_depth < 2 and not quietly:
                self.call_subscribers(indent + 1)
        elif len(explanations) != len(self.explanations):
            self.explanations = explanations
            self.abridged_explanations = abridged_explanations

        if not quietly:
            self.current_depth = 0

    # ── Subscription source tracking (WeakKeyDictionary mirrors JS WeakMap) ───

    def _add_subscription_source(self, source, subscription: dict) -> None:
        if source is None or subscription is None:
            return
        self._subscription_sources[source] = subscription

    def _remove_subscription_source(self, source) -> None:
        if source is None:
            return
        sub = self._subscription_sources.get(source)
        if sub is not None:
            self.unsubscribe(sub)
            try:
                del self._subscription_sources[source]
            except KeyError:
                pass

    # ── Post-load re-wiring (mirrors JS init()) ────────────────────────────────

    def init(self) -> None:
        if self._initializing:
            return
        self._initializing = True
        try:
            self.clear_subscriptions()
            self.modifier_callbacks = []
            self._subscription_sources = WeakKeyDictionary()

            if self.min is not None and hasattr(self.min, "init"):
                self.min.init()
            if self.max is not None and hasattr(self.max, "init"):
                self.max.init()

            if self.modifiers:
                self.modifiers.sort(key=lambda m: m.priority() if m else 0)
                for m in self.modifiers:
                    if m and hasattr(m, "init"):
                        m.init()

            if self.modifiers:
                self._subscribe_to_modifiers()

            if self.max is not None:
                self._add_subscription_source(
                    self.max,
                    self.max.subscribe(lambda indent: self.recalculate("max changed", indent), 1, "using as a max"),
                )
            if self.min is not None:
                self._add_subscription_source(
                    self.min,
                    self.min.subscribe(lambda indent: self.recalculate("min changed", indent), 1, "using as a min"),
                )

            self.recalculate("init after load", 0)
        except Exception as e:
            print(f"Error during Variable initialization: {e}")
        finally:
            self._initializing = False

    def __repr__(self) -> str:
        return f"Variable({self.name!r}, current={self.current_value}, base={self.base_value})"
