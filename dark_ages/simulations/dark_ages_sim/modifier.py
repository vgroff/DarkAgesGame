"""
modifier.py — Python port of src/game_logic/variable/modifier.js

AbstractModifier, UnaryModifier, VariableModifier and all modifier type constants.
No React/UI code — pure logic only.
"""

from __future__ import annotations

import math
from typing import TYPE_CHECKING, Any, Callable

if TYPE_CHECKING:
    from .variable import Variable

# ── Modifier type constants ────────────────────────────────────────────────────

MULTIPLICATION = "multiplication"
ADDITION = "addition"
SUBTRACTION = "subtraction"
DIVISION = "division"
EXPONENTIATION = "exponentiation"
INV_LOGIT = "invLogit"
MIN = "min"
MIN_BASE = "min with base value"
MAX = "max"
CAST_INT = "castInt"
ROUND_TO = "round to decimal"
SCALED_ADDITION = "scaledAddition"
SCALED_MULTIPLICATION = "scaledMultiplication"
GREATER_THAN = "greaterThan"   # unused
LESSER_THAN = "lesserThan"     # unused

# Default priority for each modifier type (lower = applied first).
# Mirrors the JS priority map exactly.
# min, max, minBase, roundTo, invLogit are NOT in this map — they require
# customPriority to be set explicitly, just like in the JS.
PRIORITY: dict[str, int] = {
    ADDITION: 1,
    SCALED_ADDITION: 1,
    SUBTRACTION: 2,
    MULTIPLICATION: 3,
    SCALED_MULTIPLICATION: 3,
    DIVISION: 4,
    EXPONENTIATION: 5,
}


def round_number(value: float, dp: int = 3) -> float:
    """Round *value* to *dp* decimal places. Returns 0 on non-finite input."""
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return 0.0
    return round(float(value), dp)


# ── AbstractModifier ───────────────────────────────────────────────────────────

class AbstractModifier:
    """Base class for all modifiers. Mirrors JS AbstractModifier."""

    def __init__(self, props: dict[str, Any]) -> None:
        self.name: str = props.get("name", "unnamed modifier")
        self.subscriptions: list[dict] = []
        self.type: str = props.get("type", "")
        if not self.type:
            raise ValueError("AbstractModifier: 'type' is required")

    def subscribe(self, callback: Callable, priority: int = 0) -> dict:
        obj = {"callback": callback, "priority": priority}
        self.subscriptions.append(obj)
        self.subscriptions.sort(key=lambda s: s["priority"], reverse=True)
        return obj

    def call_subscribers(self, indent: int = 0) -> None:
        for sub in list(self.subscriptions):
            sub["callback"](indent)

    def unsubscribe(self, sub_or_callback) -> None:
        self.subscriptions = [
            s for s in self.subscriptions
            if s is not sub_or_callback and s.get("callback") is not sub_or_callback
        ]
        self.subscriptions.sort(key=lambda s: s["priority"], reverse=True)

    def priority(self) -> int:  # overridden by subclasses
        raise NotImplementedError


# ── UnaryModifier ──────────────────────────────────────────────────────────────

class UnaryModifier(AbstractModifier):
    """A modifier that takes no variable input. Currently only supports CAST_INT."""

    def __init__(self, props: dict[str, Any]) -> None:
        super().__init__(props)
        self.custom_priority: int | None = props.get("customPriority")
        if self.custom_priority is None:
            raise ValueError("UnaryModifier: 'customPriority' is required")

    def modify(self, value: float, indent: int = 0, display_round: int = 3) -> dict:
        if self.type == CAST_INT:
            return {"result": int(value), "text": "Cast to integer"}
        raise ValueError(f"UnaryModifier: unknown type '{self.type}'")

    def priority(self) -> int:
        return self.custom_priority  # type: ignore[return-value]


# ── VariableModifier ───────────────────────────────────────────────────────────

class VariableModifier(AbstractModifier):
    """
    The main modifier type. Wraps a Variable and applies an arithmetic operation.

    Constructor props (dict):
      variable        — existing Variable to use as the modifier value
      OR startingValue + optional modifiers — creates a new Variable internally
      OR object + keys — lazy Variable lookup (re-resolved on each modify() call)
      type            — modifier type constant (required)
      customPriority  — overrides default priority for this type
      invLogitSpeed   — required for INV_LOGIT type
      scale, bias, offset, exponent — for SCALED_ADDITION, SCALED_MULTIPLICATION, INV_LOGIT
    """

    def __init__(self, props: dict[str, Any]) -> None:
        super().__init__(props)
        from .variable import Variable  # local import to avoid circular

        self.custom_priority: int | None = props.get("customPriority")
        self.object = props.get("object", None)
        self.keys: list | None = props.get("keys", None)

        if self.keys is not None and not isinstance(self.keys, list):
            raise ValueError("VariableModifier: 'keys' must be a list")
        if props.get("variable") and (self.keys or self.object):
            raise ValueError("VariableModifier: cannot provide both 'variable' and 'keys'/'object'")
        if self.object and not self.keys:
            raise ValueError("VariableModifier: 'object' requires 'keys'")

        self.variable: Variable
        if props.get("variable") is not None:
            self.variable = props["variable"]
        elif not (self.keys and self.object):
            # Create an internal Variable from startingValue / modifiers
            self.variable = Variable({
                "name": props.get("name", "unnamed modifier"),
                "startingValue": props.get("startingValue", 0),
                "modifiers": props.get("modifiers", []),
            })
        else:
            # Lazy lookup — resolve on first modify() call
            self.variable = self._get_variable()

        if not isinstance(self.variable, Variable):
            raise ValueError(
                "VariableModifier: 'variable' must be a Variable instance "
                "(did you pass a modifier? pass modifier.variable instead)"
            )

        if self.name == "unnamed modifier":
            self.name = f"{self.variable.name} based modifier"

        if self.type == INV_LOGIT:
            self.inv_logit_speed: float = props.get("invLogitSpeed", None)
            if self.inv_logit_speed is None:
                raise ValueError("VariableModifier: 'invLogitSpeed' is required for invLogit type")

        if self.type in (INV_LOGIT, SCALED_ADDITION, SCALED_MULTIPLICATION):
            self.scale: float = props.get("scale", 1)
            self.bias: float = props.get("bias", 0)
            self.offset: float | None = props.get("offset", None)
            self.exponent: float = props.get("exponent", 1)

        self._variable_subscription: dict | None = None
        self._resubscribe_to_variable()

    # ── Internal helpers ───────────────────────────────────────────────────────

    def _get_variable(self) -> "Variable":
        from .variable import Variable
        obj = self.object
        for key in self.keys:  # type: ignore[union-attr]
            obj = getattr(obj, key) if not isinstance(obj, dict) else obj[key]
            if obj is None:
                raise ValueError(f"VariableModifier: undefined variable at key '{key}'")
        if not isinstance(obj, Variable):
            raise ValueError("VariableModifier: key path did not lead to a Variable")
        return obj

    def _resubscribe_to_variable(self, indent: int = 0) -> None:
        current_value = self.variable.current_value if hasattr(self.variable, "current_value") else 0

        if self.keys and self.object:
            new_variable = self._get_variable()
            if new_variable is self.variable:
                return  # no change
            if self._variable_subscription is not None:
                self.variable.unsubscribe(self._variable_subscription)
            self.variable = new_variable

        def _on_variable_change(ind: int) -> None:
            self.call_subscribers(ind)

        self._variable_subscription = self.variable.subscribe(
            _on_variable_change, 5, f"modifier value {self.name}"
        )

        eps = 1e-8
        if abs(self.variable.current_value - current_value) > eps:
            self.call_subscribers(indent)

    def _scale_value(self, x: float) -> dict:
        if self.offset is not None and x < self.offset:
            x = self.offset
        if self.offset is not None:
            x = x - self.offset
        scaled = self.bias + self.scale * (x ** self.exponent)
        if math.isnan(scaled):
            raise ValueError("scale_value produced NaN")
        scale_text = f" with scale {round_number(self.scale, self.variable.display_round)}" if self.scale != 1 else ""
        bias_text = f" with bias {round_number(self.bias, self.variable.display_round)}" if self.bias else ""
        exp_text = f" with exp {round_number(self.exponent, self.variable.display_round)}" if self.exponent != 1 else ""
        return {"value": scaled, "text": f"{scale_text}{bias_text}{exp_text}"}

    # ── modify() ───────────────────────────────────────────────────────────────

    def modify(self, value: float, indent: int = 0, display_round: int = 3) -> dict:
        if self.keys and self.object:
            self._resubscribe_to_variable()

        var = self.variable
        owner_text = f"{var.owner.name}'s " if var.owner and hasattr(var.owner, "name") else ""

        if self.type == ADDITION:
            return {
                "result": value + var.current_value,
                "text": f"Added {owner_text}{var.name}: {round_number(var.current_value, var.display_round)}",
                "variable": var,
            }
        elif self.type == SCALED_ADDITION:
            sv = self._scale_value(var.current_value)
            result = value + sv["value"]
            return {
                "result": result,
                "text_priority": True,
                "text": (
                    f"Added {owner_text}{var.name} scaled by {sv['text']} "
                    f"{round_number(value, display_round)}+{round_number(sv['value'], display_round)}"
                    f" -> {round_number(result, display_round + 1)}"
                ),
                "variable": var,
            }
        elif self.type == SUBTRACTION:
            return {
                "result": value - var.current_value,
                "text": f"Subtracted by {owner_text}{var.name}: {round_number(var.current_value, var.display_round)}",
                "variable": var,
            }
        elif self.type == MULTIPLICATION:
            return {
                "result": value * var.current_value,
                "text": f"Multiplied by {owner_text}{var.name}: {round_number(var.current_value, display_round)}",
                "variable": var,
            }
        elif self.type == SCALED_MULTIPLICATION:
            sv = self._scale_value(var.current_value)
            result = value * sv["value"]
            return {
                "result": result,
                "text_priority": True,
                "text": (
                    f"Multiplied by {owner_text}{var.name} scaled by {sv['text']} "
                    f"{round_number(value, display_round)}x{round_number(sv['value'], display_round)}"
                    f" -> {round_number(result, display_round + 1)}"
                ),
                "variable": var,
            }
        elif self.type == DIVISION:
            if var.current_value == 0:
                raise ZeroDivisionError("dividing by zero")
            return {
                "result": value / var.current_value,
                "text": f"Divided by {owner_text}{var.name}: {round_number(var.current_value, var.display_round)}",
                "variable": var,
            }
        elif self.type == EXPONENTIATION:
            return {
                "result": value ** var.current_value,
                "text": f"To the power of {owner_text}{var.name}: {round_number(var.current_value, var.display_round)}",
                "variable": var,
            }
        elif self.type == INV_LOGIT:
            r = -math.log(2) / math.log(var.current_value)
            if value <= 0:
                s_curve = 0.0
            elif value >= 1:
                s_curve = 1.0
            else:
                s_curve = 1 / (1 + (value ** r / (1 - value ** r)) ** (-self.inv_logit_speed))
            sv = self._scale_value(s_curve)
            if math.isnan(sv["value"]):
                raise ValueError("invLogit produced NaN")
            return {
                "result": sv["value"],
                "text_priority": True,
                "text": (
                    f"S curve with speed {self.inv_logit_speed} and midpoint {var.name} "
                    f"and {sv['text']}: {round_number(var.current_value, var.display_round)}"
                    f" -> {round_number(sv['value'], var.display_round)}"
                ),
                "variable": var,
            }
        elif self.type == MAX:
            return {
                "result": max(value, var.current_value),
                "text": f"Maxed with {owner_text}{var.name}: {round_number(var.current_value, var.display_round)}",
                "variable": var,
            }
        elif self.type == MIN:
            return {
                "result": min(value, var.current_value),
                "text": f"Mined with {owner_text}{var.name}: {round_number(var.current_value, var.display_round)}",
                "variable": var,
            }
        elif self.type == MIN_BASE:
            return {
                "result": min(value, var.base_value),
                "text": f"Mined with base value of {owner_text}{var.name}: {round_number(var.base_value, var.display_round)}",
                "variable": var,
            }
        elif self.type == ROUND_TO:
            return {
                "result": round_number(value, int(var.current_value)),
                "text": f"Rounded to {owner_text}{var.name}: {round_number(var.current_value, var.display_round)}",
                "variable": var,
            }
        else:
            raise ValueError(f"VariableModifier: unknown type '{self.type}'")

    def priority(self) -> int:
        if self.custom_priority is not None:
            return self.custom_priority
        if self.type in PRIORITY:
            return PRIORITY[self.type]
        raise ValueError(
            f"VariableModifier type '{self.type}' (modifier: '{self.name}') "
            "is not in the priority map — set customPriority explicitly."
        )
