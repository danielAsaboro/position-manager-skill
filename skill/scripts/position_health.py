#!/usr/bin/env python3
"""Normalize a Solana LP position snapshot into a health verdict.

Input is a JSON file using the normalized snapshot shape from
skill/references/protocols.md. The script is intentionally dependency-free so
agents can run it in restricted environments.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Any


def _num(data: dict[str, Any], key: str, default: float = 0.0) -> float:
    value = data.get(key, default)
    if value is None:
        return default
    return float(value)


def _token_value(snapshot: dict[str, Any], amount_key: str, token_key: str) -> float:
    token = snapshot.get(token_key, {}) or {}
    amount = _num(snapshot, amount_key)
    price = float(token.get("usd_price", snapshot.get(f"{token_key}_usd", 0)) or 0)
    return amount * price


def analyze(snapshot: dict[str, Any]) -> dict[str, Any]:
    current = _num(snapshot, "current_price")
    lower = _num(snapshot, "lower_price")
    upper = _num(snapshot, "upper_price")
    if current <= 0 or lower <= 0 or upper <= 0:
        raise ValueError("current_price, lower_price, and upper_price must be positive")
    if lower >= upper:
        raise ValueError("lower_price must be less than upper_price")

    position_value = _token_value(snapshot, "pooled_token_a", "token_a") + _token_value(
        snapshot, "pooled_token_b", "token_b"
    )
    fees_value = _token_value(snapshot, "fees_token_a", "token_a") + _token_value(
        snapshot, "fees_token_b", "token_b"
    )
    total_value = position_value + fees_value

    in_range = lower <= current <= upper
    if current < lower:
        status = "out_of_range_low"
    elif current > upper:
        status = "out_of_range_high"
    else:
        status = "in_range"

    distance_lower_pct = (current - lower) / current * 100
    distance_upper_pct = (upper - current) / current * 100
    edge_buffer_pct = min(abs(distance_lower_pct), abs(distance_upper_pct))
    range_width_pct = (upper - lower) / current * 100
    fee_yield_pct = fees_value / position_value * 100 if position_value else 0.0

    hodl_value = snapshot.get("hodl_value_usd")
    hodl_delta_pct = None
    if hodl_value not in (None, 0):
        hodl_delta_pct = (total_value - float(hodl_value)) / float(hodl_value) * 100

    entry_price = snapshot.get("entry_price")
    il_proxy_pct = None
    if entry_price not in (None, 0):
        ratio = current / float(entry_price)
        il_proxy_pct = (2 * math.sqrt(ratio) / (1 + ratio) - 1) * 100

    snapshot_age = _num(snapshot, "snapshot_age_seconds", 0)
    risk_score = 0
    reasons: list[str] = []

    if not in_range:
        risk_score += 45
        reasons.append("price is outside the active range")
    elif edge_buffer_pct < 10:
        status = "near_edge"
        risk_score += 25
        reasons.append("price is within 10% of the nearest range edge")
    elif edge_buffer_pct < 20:
        risk_score += 12
        reasons.append("price is approaching a range edge")

    if range_width_pct < 10:
        risk_score += 10
        reasons.append("range is tight relative to current price")
    if fee_yield_pct < 0.1:
        risk_score += 5
        reasons.append("unclaimed fees are low relative to position value")
    if hodl_delta_pct is not None and hodl_delta_pct < -8:
        risk_score += 15
        reasons.append("position plus fees trails the HODL baseline by more than 8%")
    if snapshot_age > 180:
        risk_score += 15
        reasons.append("snapshot is stale")
    elif snapshot_age > 60:
        risk_score += 6
        reasons.append("snapshot is aging")

    recommendation = "hold"
    if not in_range:
        recommendation = "shift_or_exit_after_simulation"
    elif status == "near_edge":
        recommendation = "prepare_rebalance_or_widen"
    elif hodl_delta_pct is not None and hodl_delta_pct < -8 and fee_yield_pct < 0.5:
        recommendation = "reduce_widen_or_exit"
    elif fee_yield_pct >= 0.5:
        recommendation = "harvest_or_compound"

    risk_level = "low"
    if risk_score >= 60:
        risk_level = "high"
    elif risk_score >= 25:
        risk_level = "medium"

    return {
        "protocol": snapshot.get("protocol", "unknown"),
        "position_id": snapshot.get("position_id", "unknown"),
        "pool_id": snapshot.get("pool_id", "unknown"),
        "status": status,
        "risk_level": risk_level,
        "risk_score": risk_score,
        "recommendation": recommendation,
        "metrics": {
            "current_price": current,
            "lower_price": lower,
            "upper_price": upper,
            "distance_to_lower_pct": round(distance_lower_pct, 4),
            "distance_to_upper_pct": round(distance_upper_pct, 4),
            "edge_buffer_pct": round(edge_buffer_pct, 4),
            "range_width_pct": round(range_width_pct, 4),
            "position_value_usd": round(position_value, 6),
            "fees_value_usd": round(fees_value, 6),
            "total_value_usd": round(total_value, 6),
            "fee_yield_pct": round(fee_yield_pct, 4),
            "hodl_delta_pct": None if hodl_delta_pct is None else round(hodl_delta_pct, 4),
            "il_proxy_pct": None if il_proxy_pct is None else round(il_proxy_pct, 4),
            "snapshot_age_seconds": snapshot_age,
        },
        "reasons": reasons,
        "next_checks": [
            "verify price orientation and token decimals",
            "simulate close/open or harvest before signing",
            "compare churn cost to expected fee gain",
            "check pool liquidity, volume, slippage, and priority fees",
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Analyze a normalized Solana LP position snapshot")
    parser.add_argument("snapshot", type=Path, help="Path to normalized position JSON")
    parser.add_argument("--pretty", action="store_true", help="Pretty-print JSON")
    args = parser.parse_args()

    snapshot = json.loads(args.snapshot.read_text())
    result = analyze(snapshot)
    print(json.dumps(result, indent=2 if args.pretty else None, sort_keys=True))


if __name__ == "__main__":
    main()
