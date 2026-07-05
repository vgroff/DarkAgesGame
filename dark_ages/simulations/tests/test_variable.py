"""
test_variable.py

Unit tests for the Python port of the Dark Ages variable system.
Mirrors variable/variable.test.js exactly — same suites, same cases.

Run from dark_ages/simulations/:
    uv run pytest tests/ -v
"""

import math
import pytest

from dark_ages_sim import (
    Variable,
    VariableModifier, UnaryModifier,
    ADDITION, SUBTRACTION, MULTIPLICATION, DIVISION,
    EXPONENTIATION, MIN, MAX, MIN_BASE, ROUND_TO, CAST_INT,
    SCALED_ADDITION, SCALED_MULTIPLICATION, INV_LOGIT,
    Cumulator,
    TrendingVariable,
    AggregatorModifier,
    ListAggModifier,
    SumAggModifier,
)


# ── Helpers ────────────────────────────────────────────────────────────────────

def v(starting_value: float, name: str = "test") -> Variable:
    """Create a simple Variable with a given starting value."""
    return Variable({"name": name, "startingValue": starting_value})


def mod(starting_value: float, type_: str, **extra) -> VariableModifier:
    """Create a VariableModifier wrapping a plain Variable."""
    return VariableModifier({"startingValue": starting_value, "type": type_, **extra})


def make_timer() -> Variable:
    return Variable({"name": "timer", "startingValue": 0})


# ── Variable: basic behaviour ──────────────────────────────────────────────────

class TestVariableBasic:
    def test_current_value_equals_starting_value(self):
        x = v(7)
        assert x.current_value == 7

    def test_base_value_equals_starting_value(self):
        x = v(7)
        assert x.base_value == 7

    def test_set_new_base_value_updates_both(self):
        x = v(5)
        x.set_new_base_value(10, "test update")
        assert x.base_value == 10
        assert x.current_value == 10

    def test_set_new_base_value_throws_without_explanation(self):
        x = v(5)
        with pytest.raises((ValueError, TypeError)):
            x.set_new_base_value(10, None)

    def test_set_new_base_value_clamps_to_max(self):
        max_var = v(8, "max")
        x = Variable({"name": "clamped", "startingValue": 5, "max": max_var})
        x.set_new_base_value(20, "over max")
        assert x.current_value <= 8

    def test_set_new_base_value_clamps_to_min(self):
        min_var = v(3, "min")
        x = Variable({"name": "clamped", "startingValue": 5, "min": min_var})
        x.set_new_base_value(1, "under min")
        assert x.current_value >= 3

    def test_recalculate_no_subscribers_below_epsilon(self):
        x = v(1)
        cb = []
        x.subscribe(lambda indent: cb.append(1), 0)
        # Force a tiny change below epsilon
        x.base_value = 1 + 1e-10
        x.recalculate("tiny change")
        assert len(cb) == 0

    def test_recalculate_calls_subscribers_on_significant_change(self):
        x = v(1)
        cb = []
        x.subscribe(lambda indent: cb.append(1), 0)
        x.set_new_base_value(2, "big change")
        assert len(cb) > 0

    def test_depth_guard_prevents_infinite_recursion(self):
        a = v(1, "a")
        b = v(1, "b")
        a.subscribe(lambda indent: b.recalculate("from a"), 0)
        b.subscribe(lambda indent: a.recalculate("from b"), 0)
        # Should not raise or stack-overflow
        a.set_new_base_value(2, "trigger")


# ── Variable: subscribe / unsubscribe ─────────────────────────────────────────

class TestVariableSubscriptions:
    def test_subscribe_returns_subscription_object(self):
        x = v(1)
        sub = x.subscribe(lambda i: None, 0)
        assert sub is not None
        assert callable(sub["callback"])

    def test_unsubscribe_by_subscription_object(self):
        x = v(1)
        calls = []
        sub = x.subscribe(lambda i: calls.append(1), 0)
        x.unsubscribe(sub)
        x.set_new_base_value(2, "after unsub")
        assert calls == []

    def test_unsubscribe_by_callback_function(self):
        x = v(1)
        calls = []
        cb = lambda i: calls.append(1)
        x.subscribe(cb, 0)
        x.unsubscribe(cb)
        x.set_new_base_value(2, "after unsub")
        assert calls == []

    def test_self_removing_subscription(self):
        x = v(1)
        call_count = [0]

        def once(indent):
            call_count[0] += 1
            return False  # self-remove

        x.subscribe(once, 0)
        x.set_new_base_value(2, "trigger")
        x.set_new_base_value(3, "trigger again")
        assert call_count[0] == 1

    def test_subscriptions_sorted_by_priority(self):
        x = v(1)
        order = []
        x.subscribe(lambda i: order.append("low"), 1)
        x.subscribe(lambda i: order.append("high"), 10)
        x.set_new_base_value(2, "trigger")
        assert order[0] == "high"
        assert order[1] == "low"


# ── Variable: addModifier / removeModifier ────────────────────────────────────

class TestVariableModifiers:
    def test_add_modifier_throws_for_non_modifier(self):
        x = v(1)
        with pytest.raises((TypeError, ValueError)):
            x.add_modifier({})

    def test_remove_modifier_throws_when_not_present(self):
        x = v(1)
        m = mod(5, ADDITION)
        with pytest.raises((ValueError, Exception)):
            x.remove_modifier(m)

    def test_remove_modifier_removes_and_recalculates(self):
        x = v(10)
        m = mod(5, ADDITION)
        x.add_modifier(m)
        assert math.isclose(x.current_value, 15, rel_tol=1e-5)
        x.remove_modifier(m)
        assert math.isclose(x.current_value, 10, rel_tol=1e-5)

    def test_modifier_subscription_cleaned_up_after_remove(self):
        x = v(10)
        inner = v(5, "inner")
        m = VariableModifier({"variable": inner, "type": ADDITION})
        x.add_modifier(m)
        x.remove_modifier(m)
        # Changing inner should no longer affect x
        inner.set_new_base_value(99, "change after remove")
        assert math.isclose(x.current_value, 10, rel_tol=1e-5)


# ── VariableModifier: all modifier types ──────────────────────────────────────

class TestVariableModifierTypes:
    def test_addition(self):
        x = v(10)
        x.add_modifier(mod(5, ADDITION))
        assert math.isclose(x.current_value, 15, rel_tol=1e-5)

    def test_subtraction(self):
        x = v(10)
        x.add_modifier(mod(3, SUBTRACTION))
        assert math.isclose(x.current_value, 7, rel_tol=1e-5)

    def test_multiplication(self):
        x = v(10)
        x.add_modifier(mod(2, MULTIPLICATION))
        assert math.isclose(x.current_value, 20, rel_tol=1e-5)

    def test_division(self):
        x = v(10)
        x.add_modifier(mod(4, DIVISION))
        assert math.isclose(x.current_value, 2.5, rel_tol=1e-5)

    def test_division_throws_on_zero(self):
        m = VariableModifier({"startingValue": 0, "type": DIVISION})
        with pytest.raises(ZeroDivisionError):
            m.modify(10)

    def test_exponentiation(self):
        x = v(2)
        x.add_modifier(mod(3, EXPONENTIATION))
        assert math.isclose(x.current_value, 8, rel_tol=1e-5)

    def test_min_clamps_down(self):
        x = v(10)
        x.add_modifier(mod(6, MIN, customPriority=6))
        assert math.isclose(x.current_value, 6, rel_tol=1e-5)

    def test_min_no_effect_when_already_below(self):
        x = v(4)
        x.add_modifier(mod(6, MIN, customPriority=6))
        assert math.isclose(x.current_value, 4, rel_tol=1e-5)

    def test_max_clamps_up(self):
        x = v(3)
        x.add_modifier(mod(8, MAX, customPriority=6))
        assert math.isclose(x.current_value, 8, rel_tol=1e-5)

    def test_max_no_effect_when_already_above(self):
        x = v(10)
        x.add_modifier(mod(6, MAX, customPriority=6))
        assert math.isclose(x.current_value, 10, rel_tol=1e-5)

    def test_min_base_uses_base_value_not_current(self):
        inner = v(5, "inner")
        inner.add_modifier(mod(3, ADDITION))  # currentValue=8, baseValue=5
        x = v(10)
        m = VariableModifier({"variable": inner, "type": MIN_BASE, "customPriority": 6})
        x.add_modifier(m)
        # minBase uses inner.base_value = 5, not current_value = 8
        assert math.isclose(x.current_value, 5, rel_tol=1e-5)

    def test_round_to(self):
        x = v(3.14159)
        x.add_modifier(mod(2, ROUND_TO, customPriority=6))
        assert math.isclose(x.current_value, 3.14, rel_tol=1e-5)

    def test_scaled_addition(self):
        # scaleValue(3) = 0 + 2 * 3^1 = 6; result = 10 + 6 = 16
        x = v(10)
        m = VariableModifier({
            "startingValue": 3, "type": SCALED_ADDITION,
            "scale": 2, "bias": 0, "exponent": 1,
        })
        x.add_modifier(m)
        assert math.isclose(x.current_value, 16, rel_tol=1e-5)

    def test_scaled_multiplication(self):
        # scaleValue(2) = 1 + 1 * 2^1 = 3; result = 10 * 3 = 30
        x = v(10)
        m = VariableModifier({
            "startingValue": 2, "type": SCALED_MULTIPLICATION,
            "scale": 1, "bias": 1, "exponent": 1,
        })
        x.add_modifier(m)
        assert math.isclose(x.current_value, 30, rel_tol=1e-5)

    def test_inv_logit_at_midpoint(self):
        # invLogit with midpoint=0.5 and value=0.5 should return ~0.5 (by symmetry)
        x = v(0.5)
        m = VariableModifier({
            "startingValue": 0.5, "type": INV_LOGIT,
            "invLogitSpeed": 3, "scale": 1, "bias": 0, "customPriority": 6,
        })
        x.add_modifier(m)
        assert math.isclose(x.current_value, 0.5, abs_tol=0.1)

    def test_inv_logit_value_zero_returns_zero(self):
        x = v(0)
        m = VariableModifier({
            "startingValue": 0.5, "type": INV_LOGIT,
            "invLogitSpeed": 3, "scale": 1, "bias": 0, "customPriority": 6,
        })
        x.add_modifier(m)
        assert math.isclose(x.current_value, 0, abs_tol=1e-5)

    def test_inv_logit_value_one_returns_one(self):
        x = v(1)
        m = VariableModifier({
            "startingValue": 0.5, "type": INV_LOGIT,
            "invLogitSpeed": 3, "scale": 1, "bias": 0, "customPriority": 6,
        })
        x.add_modifier(m)
        assert math.isclose(x.current_value, 1, abs_tol=1e-5)


# ── VariableModifier: priority ordering ───────────────────────────────────────

class TestVariableModifierPriority:
    def test_addition_before_multiplication(self):
        # base=10, +5 (p=1), ×2 (p=3) → (10+5)×2 = 30
        x = v(10)
        x.add_modifier(mod(2, MULTIPLICATION))
        x.add_modifier(mod(5, ADDITION))
        assert math.isclose(x.current_value, 30, rel_tol=1e-5)

    def test_custom_priority_overrides_default(self):
        # base=10, ×2 (p=3), +5 with customPriority=10 → 10×2+5 = 25
        x = v(10)
        x.add_modifier(mod(2, MULTIPLICATION))
        x.add_modifier(VariableModifier({"startingValue": 5, "type": ADDITION, "customPriority": 10}))
        assert math.isclose(x.current_value, 25, rel_tol=1e-5)


# ── VariableModifier: reactive updates ────────────────────────────────────────

class TestVariableModifierReactive:
    def test_changing_modifier_variable_updates_parent(self):
        inner = v(5, "inner")
        x = v(10)
        x.add_modifier(VariableModifier({"variable": inner, "type": ADDITION}))
        assert math.isclose(x.current_value, 15, rel_tol=1e-5)
        inner.set_new_base_value(10, "update inner")
        assert math.isclose(x.current_value, 20, rel_tol=1e-5)


# ── UnaryModifier ─────────────────────────────────────────────────────────────

class TestUnaryModifier:
    def test_cast_int_truncates(self):
        m = UnaryModifier({"type": CAST_INT, "customPriority": 10})
        assert m.modify(3.9)["result"] == 3

    def test_cast_int_negative_truncates_toward_zero(self):
        m = UnaryModifier({"type": CAST_INT, "customPriority": 10})
        assert m.modify(-3.9)["result"] == -3

    def test_unary_modifier_throws_without_custom_priority(self):
        with pytest.raises((ValueError, Exception)):
            UnaryModifier({"type": CAST_INT})


# ── Cumulator ─────────────────────────────────────────────────────────────────

class TestCumulator:
    def test_cumulator_requires_timer(self):
        with pytest.raises((ValueError, Exception)):
            Cumulator({"name": "c", "startingValue": 0})

    def test_aggregate_banks_current_value_into_base(self):
        timer = make_timer()
        supply = VariableModifier({"startingValue": 5, "type": ADDITION})
        c = Cumulator({"name": "food", "startingValue": 10, "timer": timer, "modifiers": [supply]})
        assert math.isclose(c.base_value, 10, rel_tol=1e-5)
        assert math.isclose(c.current_value, 15, rel_tol=1e-5)
        # Trigger aggregate via timer tick
        timer.set_new_base_value(1, "tick")
        assert math.isclose(c.base_value, 15, rel_tol=1e-5)

    def test_expected_change_equals_current_minus_base(self):
        timer = make_timer()
        supply = VariableModifier({"startingValue": 3, "type": ADDITION})
        c = Cumulator({"name": "c", "startingValue": 10, "timer": timer, "modifiers": [supply]})
        c._recalculate_last_change()
        assert math.isclose(c.expected_change, 3, rel_tol=1e-5)

    def test_excess_amount_zero_when_no_max(self):
        timer = make_timer()
        supply = VariableModifier({"startingValue": 100, "type": ADDITION})
        c = Cumulator({"name": "c", "startingValue": 0, "timer": timer, "modifiers": [supply]})
        c.aggregate()
        assert c.excess_amount == 0

    def test_excess_amount_zero_when_storage_not_full(self):
        timer = make_timer()
        max_var = v(20, "max")
        supply = VariableModifier({"startingValue": 3, "type": ADDITION})
        c = Cumulator({"name": "c", "startingValue": 0, "timer": timer, "max": max_var, "modifiers": [supply]})
        c.aggregate()
        assert c.excess_amount == 0

    def test_excess_amount_positive_when_overflow(self):
        # baseValue=3, supply=+3 → uncapped=6, max=5 → excessAmount=1
        # Old bug: currentValue was clamped to 5, so expectedChange=2, uncapped=5=max → 0 (wrong)
        # Fix: apply modifiers to baseValue directly without clamping
        timer = make_timer()
        max_var = v(5, "max")
        supply = VariableModifier({"startingValue": 3, "type": ADDITION})
        c = Cumulator({"name": "c", "startingValue": 3, "timer": timer, "max": max_var, "modifiers": [supply]})
        c.aggregate()
        assert math.isclose(c.excess_amount, 1, rel_tol=1e-5)

    def test_value_at_turn_start_updated_on_tick(self):
        timer = make_timer()
        supply = VariableModifier({"startingValue": 5, "type": ADDITION})
        c = Cumulator({"name": "c", "startingValue": 10, "timer": timer, "modifiers": [supply]})
        timer.set_new_base_value(1, "tick")
        assert math.isclose(c.value_at_turn_start, 15, rel_tol=1e-5)


# ── TrendingVariable ──────────────────────────────────────────────────────────

class TestTrendingVariable:
    def test_requires_timer(self):
        with pytest.raises((ValueError, Exception)):
            TrendingVariable({
                "name": "t", "startingValue": 0.5,
                "trendingRoundTo": 3, "trendingSpeed": 0.1, "smallestTrend": 0.001,
            })

    def test_requires_trending_round_to(self):
        timer = make_timer()
        with pytest.raises((ValueError, Exception)):
            TrendingVariable({
                "name": "t", "startingValue": 0.5, "timer": timer,
                "trendingSpeed": 0.1, "smallestTrend": 0.001,
            })

    def test_requires_smallest_trend(self):
        timer = make_timer()
        with pytest.raises((ValueError, Exception)):
            TrendingVariable({
                "name": "t", "startingValue": 0.5, "timer": timer,
                "trendingRoundTo": 3, "trendingSpeed": 0.1,
            })

    def test_trends_up_at_trending_up_speed(self):
        timer = make_timer()
        tv = TrendingVariable({
            "name": "happiness", "startingValue": 0.8,
            "timer": timer, "trendingRoundTo": 3,
            "trendingUpSpeed": 0.1, "trendingDownSpeed": 0.2,
            "smallestTrend": 0.001,
        })
        tv.trending_value_at_turn_start = 0.4
        tv.current_value = 0.4
        tv.recalculate("test")
        # After one step: 0.1 * 0.8 + 0.9 * 0.4 = 0.44
        assert tv.current_value > 0.4
        assert tv.current_value < 0.8

    def test_trends_down_at_trending_down_speed(self):
        timer = make_timer()
        tv = TrendingVariable({
            "name": "health", "startingValue": 0.3,
            "timer": timer, "trendingRoundTo": 3,
            "trendingUpSpeed": 0.1, "trendingDownSpeed": 0.2,
            "smallestTrend": 0.001,
        })
        tv.trending_value_at_turn_start = 0.7
        tv.current_value = 0.7
        tv.recalculate("test")
        # After one step: 0.2 * 0.3 + 0.8 * 0.7 = 0.62
        assert tv.current_value < 0.7
        assert tv.current_value > 0.3

    def test_snaps_to_target_within_smallest_trend(self):
        timer = make_timer()
        tv = TrendingVariable({
            "name": "h", "startingValue": 0.5,
            "timer": timer, "trendingRoundTo": 3,
            "trendingSpeed": 0.5, "smallestTrend": 0.01,
        })
        tv.trending_value_at_turn_start = 0.499
        tv.current_value = 0.499
        tv.recalculate("test")
        assert math.isclose(tv.current_value, 0.5, abs_tol=0.01)

    def test_force_reset_trend_snaps_to_target(self):
        timer = make_timer()
        tv = TrendingVariable({
            "name": "h", "startingValue": 0.8,
            "timer": timer, "trendingRoundTo": 3,
            "trendingSpeed": 0.1, "smallestTrend": 0.001,
        })
        tv.trending_value_at_turn_start = 0.2
        tv.current_value = 0.2
        tv.force_reset_trend()
        assert math.isclose(tv.trending_value_at_turn_start, 0.8, abs_tol=0.01)

    def test_trending_change_positive_when_trending_up(self):
        timer = make_timer()
        tv = TrendingVariable({
            "name": "h", "startingValue": 0.8,
            "timer": timer, "trendingRoundTo": 3,
            "trendingUpSpeed": 0.1, "trendingDownSpeed": 0.2,
            "smallestTrend": 0.001,
        })
        tv.trending_value_at_turn_start = 0.4
        tv.current_value = 0.4
        tv.recalculate("test")
        assert tv.trending_change > 0

    def test_trending_change_negative_when_trending_down(self):
        timer = make_timer()
        tv = TrendingVariable({
            "name": "h", "startingValue": 0.3,
            "timer": timer, "trendingRoundTo": 3,
            "trendingUpSpeed": 0.1, "trendingDownSpeed": 0.2,
            "smallestTrend": 0.001,
        })
        tv.trending_value_at_turn_start = 0.7
        tv.current_value = 0.7
        tv.recalculate("test")
        assert tv.trending_change < 0

    def test_store_current_value_updates_trending_value_at_turn_start(self):
        timer = make_timer()
        tv = TrendingVariable({
            "name": "h", "startingValue": 0.5,
            "timer": timer, "trendingRoundTo": 3,
            "trendingSpeed": 0.1, "smallestTrend": 0.001,
        })
        tv.current_value = 0.65
        tv.store_current_value()
        assert math.isclose(tv.trending_value_at_turn_start, 0.65, abs_tol=0.01)


# ── SumAggModifier ────────────────────────────────────────────────────────────

class TestSumAggModifier:
    def test_sums_variables_via_key_path(self):
        a = v(3, "a")
        b = v(7, "b")
        container = type("C", (), {"items": [type("I", (), {"val": a})(), type("I", (), {"val": b})()]})()
        target = v(0, "total")
        sum_mod = SumAggModifier({
            "aggregate": container,
            "keys": [["items"], ["val"]],
            "type": ADDITION,
        })
        target.add_modifier(sum_mod)
        assert math.isclose(target.current_value, 10, rel_tol=1e-5)

    def test_handles_empty_list(self):
        container = type("C", (), {"items": []})()
        target = v(5, "total")
        sum_mod = SumAggModifier({
            "aggregate": container,
            "keys": [["items"], ["val"]],
            "type": ADDITION,
        })
        target.add_modifier(sum_mod)
        assert math.isclose(target.current_value, 5, rel_tol=1e-5)

    def test_updates_when_source_changes(self):
        a = v(3, "a")
        b = v(7, "b")
        container = type("C", (), {"items": [type("I", (), {"val": a})(), type("I", (), {"val": b})()]})()
        target = v(0, "total")
        sum_mod = SumAggModifier({
            "aggregate": container,
            "keys": [["items"], ["val"]],
            "type": ADDITION,
        })
        target.add_modifier(sum_mod)
        assert math.isclose(target.current_value, 10, rel_tol=1e-5)
        a.set_new_base_value(10, "update a")
        assert math.isclose(target.current_value, 17, rel_tol=1e-5)


# ── Variable: min/max bounds react to changes ─────────────────────────────────

class TestVariableMinMax:
    def test_clamped_to_max_at_construction(self):
        max_var = v(5, "max")
        x = Variable({"name": "x", "startingValue": 10, "max": max_var})
        assert math.isclose(x.current_value, 5, rel_tol=1e-5)

    def test_clamped_to_min_at_construction(self):
        min_var = v(8, "min")
        x = Variable({"name": "x", "startingValue": 3, "min": min_var})
        assert math.isclose(x.current_value, 8, rel_tol=1e-5)

    def test_lowering_max_clamps_current_value(self):
        max_var = v(20, "max")
        x = Variable({"name": "x", "startingValue": 10, "max": max_var})
        assert math.isclose(x.current_value, 10, rel_tol=1e-5)
        max_var.set_new_base_value(5, "lower max")
        assert math.isclose(x.current_value, 5, rel_tol=1e-5)

    def test_raising_min_clamps_current_value(self):
        min_var = v(2, "min")
        x = Variable({"name": "x", "startingValue": 5, "min": min_var})
        assert math.isclose(x.current_value, 5, rel_tol=1e-5)
        min_var.set_new_base_value(8, "raise min")
        assert math.isclose(x.current_value, 8, rel_tol=1e-5)


# ── AggregatorModifier ────────────────────────────────────────────────────────

class TestAggregatorModifier:
    def test_throws_when_required_props_missing(self):
        with pytest.raises((ValueError, Exception)):
            AggregatorModifier({
                "type": ADDITION,
                "startingValue": 0,
                # missing aggregatorCallback, aggregatorList, keys
            })

    def test_throws_when_both_aggregator_list_and_aggregate_provided(self):
        with pytest.raises((ValueError, Exception)):
            AggregatorModifier({
                "type": ADDITION,
                "startingValue": 0,
                "aggregatorList": [{}],
                "aggregate": {},
                "keys": [],
                "aggregatorCallback": lambda v, vs: {"value": 0, "explanation": "test"},
            })

    def test_aggregate_calls_callback_and_sets_value(self):
        a = v(3, "a")
        b = v(7, "b")
        # AggregatorModifier with per-item key arrays
        agg_mod = AggregatorModifier({
            "type": ADDITION,
            "startingValue": 0,
            "aggregatorList": [{"val": a}, {"val": b}],
            "keys": [[["val"]], [["val"]]],
            "aggregatorCallback": lambda variable, variables: {
                "value": sum(vr.current_value for vr in variables),
                "explanation": "sum",
            },
        })
        # Internal variable should hold the sum (3 + 7 = 10)
        assert math.isclose(agg_mod.variable.current_value, 10, rel_tol=1e-5)

    def test_aggregate_updates_when_source_changes(self):
        a = v(3, "a")
        b = v(7, "b")
        agg_mod = AggregatorModifier({
            "type": ADDITION,
            "startingValue": 0,
            "aggregatorList": [{"val": a}, {"val": b}],
            "keys": [[["val"]], [["val"]]],
            "aggregatorCallback": lambda variable, variables: {
                "value": sum(vr.current_value for vr in variables),
                "explanation": "sum",
            },
        })
        assert math.isclose(agg_mod.variable.current_value, 10, rel_tol=1e-5)
        a.set_new_base_value(10, "update a")
        assert math.isclose(agg_mod.variable.current_value, 17, rel_tol=1e-5)

    def test_aggregate_with_modifiers_result(self):
        a = v(4, "a")
        agg_mod = AggregatorModifier({
            "type": ADDITION,
            "startingValue": 0,
            "aggregatorList": [{"val": a}],
            "keys": [[["val"]]],
            "aggregatorCallback": lambda variable, variables: {
                "modifiers": [VariableModifier({"variable": vr, "type": ADDITION}) for vr in variables],
            },
        })
        # Variable should have the modifier applied (0 + 4 = 4)
        assert math.isclose(agg_mod.variable.current_value, 4, rel_tol=1e-5)


# ── ListAggModifier ───────────────────────────────────────────────────────────

class TestListAggModifier:
    def test_throws_when_keys_length_not_2(self):
        with pytest.raises((ValueError, Exception)):
            ListAggModifier({
                "type": ADDITION,
                "startingValue": 0,
                "aggregate": type("C", (), {"items": []})(),
                "keys": [["items"]],  # only 1 key, should be 2
                "aggregatorCallback": lambda v, vs: {"value": 0, "explanation": "test"},
            })

    def test_throws_when_aggregator_list_has_more_than_1_element(self):
        with pytest.raises((ValueError, Exception)):
            ListAggModifier({
                "type": ADDITION,
                "startingValue": 0,
                "aggregatorList": [
                    type("C", (), {"items": []})(),
                    type("C", (), {"items": []})(),
                ],
                "keys": [["items"], ["val"]],
                "aggregatorCallback": lambda v, vs: {"value": 0, "explanation": "test"},
            })

    def test_get_variables_navigates_key_path(self):
        a = v(5, "a")
        b = v(3, "b")

        class Item:
            def __init__(self, val):
                self.val = val

        class Root:
            def __init__(self):
                self.items = [Item(a), Item(b)]

        root = Root()
        list_mod = ListAggModifier({
            "type": ADDITION,
            "startingValue": 0,
            "aggregate": root,
            "keys": [["items"], ["val"]],
            "aggregatorCallback": lambda variable, variables: {
                "value": sum(vr.current_value for vr in variables),
                "explanation": "sum",
            },
        })
        assert math.isclose(list_mod.variable.current_value, 8, rel_tol=1e-5)

    def test_throws_when_key_path_leads_to_non_variable(self):
        class Item:
            def __init__(self):
                self.val = "not a variable"

        class Root:
            def __init__(self):
                self.items = [Item()]

        with pytest.raises((ValueError, Exception)):
            ListAggModifier({
                "type": ADDITION,
                "startingValue": 0,
                "aggregate": Root(),
                "keys": [["items"], ["val"]],
                "aggregatorCallback": lambda v, vs: {"value": 0, "explanation": "test"},
            })

    def test_throws_when_key_path_leads_to_undefined(self):
        class Item:
            def __init__(self):
                self.not_val = v(1, "x")

        class Root:
            def __init__(self):
                self.items = [Item()]

        with pytest.raises((ValueError, Exception)):
            ListAggModifier({
                "type": ADDITION,
                "startingValue": 0,
                "aggregate": Root(),
                "keys": [["items"], ["val"]],  # 'val' doesn't exist
                "aggregatorCallback": lambda v, vs: {"value": 0, "explanation": "test"},
            })

    def test_handles_empty_list(self):
        class Root:
            def __init__(self):
                self.items = []

        list_mod = ListAggModifier({
            "type": ADDITION,
            "startingValue": 0,
            "aggregate": Root(),
            "keys": [["items"], ["val"]],
            "aggregatorCallback": lambda variable, variables: {
                "value": sum(vr.current_value for vr in variables),
                "explanation": "sum",
            },
        })
        assert math.isclose(list_mod.variable.current_value, 0, rel_tol=1e-5)


# ── SumAggModifier (extended) ─────────────────────────────────────────────────

class TestSumAggModifierExtended:
    """
    NOTE: useModifiers=False is a known broken path — the SumAggModifier callback
    returns {value, text} but AggregatorModifier.aggregate() reads result["explanation"]
    (KeyError), causing "Need explanation" to raise. This is a known bug documented
    in the variable system knowledge.md. We test only the working path (useModifiers=True).
    """

    def _make_container(self, a, b):
        class Item:
            def __init__(self, val):
                self.val = val

        class Root:
            def __init__(self, a, b):
                self.items = [Item(a), Item(b)]

        return Root(a, b)

    def test_use_modifiers_true_default(self):
        a = v(4, "a")
        b = v(6, "b")
        root = self._make_container(a, b)
        target = v(0, "total")
        sum_mod = SumAggModifier({
            "aggregate": root,
            "keys": [["items"], ["val"]],
            "type": ADDITION,
        })
        target.add_modifier(sum_mod)
        assert math.isclose(target.current_value, 10, rel_tol=1e-5)

    def test_reacts_to_source_variable_changes(self):
        a = v(4, "a")
        b = v(6, "b")
        root = self._make_container(a, b)
        target = v(0, "total")
        sum_mod = SumAggModifier({
            "aggregate": root,
            "keys": [["items"], ["val"]],
            "type": ADDITION,
        })
        target.add_modifier(sum_mod)
        assert math.isclose(target.current_value, 10, rel_tol=1e-5)
        b.set_new_base_value(10, "update b")
        assert math.isclose(target.current_value, 14, rel_tol=1e-5)

    def test_use_modifiers_false_throws_known_bug(self):
        # SumAggModifier with useModifiers=False returns {value, text} but
        # AggregatorModifier.aggregate() reads result["explanation"] — known bug.
        a = v(4, "a")

        class Item:
            def __init__(self, val):
                self.val = val

        class Root:
            def __init__(self):
                self.items = [Item(a)]

        with pytest.raises((ValueError, KeyError, Exception)):
            SumAggModifier({
                "aggregate": Root(),
                "keys": [["items"], ["val"]],
                "type": ADDITION,
                "useModifiers": False,
            })
