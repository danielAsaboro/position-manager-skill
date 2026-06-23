#!/usr/bin/env python3
"""Tests for the five-protocol LP discovery registry."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "skill/scripts/pool_protocol_registry.py"

EXPECTED_PROTOCOLS = {
    "orca-whirlpools",
    "raydium-clmm",
    "raydium-cpmm",
    "meteora-dlmm",
    "meteora-damm-v2",
}

ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def b58decode(value: str) -> bytes:
    decoded = 0
    for char in value:
        decoded *= 58
        decoded += ALPHABET.index(char)
    raw = decoded.to_bytes((decoded.bit_length() + 7) // 8, "big") if decoded else b""
    prefix = b"\0" * (len(value) - len(value.lstrip("1")))
    return prefix + raw


def run_registry(*args: str) -> dict[str, object]:
    result = subprocess.run(
        [sys.executable, str(SCRIPT), *args],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(result.stdout)


def test_registry_lists_five_protocols() -> None:
    data = run_registry("--list", "--pretty")
    protocols = data["protocols"]
    ids = {item["id"] for item in protocols}
    assert ids == EXPECTED_PROTOCOLS
    assert data["coverage_count"] == 5
    for item in protocols:
        assert item["read_only"] is True
        if item["program_id"]:
            assert len(b58decode(item["program_id"])) == 32
        else:
            assert item["discovery_status"] == "sdk_adapter_required"
            assert item["program_id_source"]
        assert item["normalized_snapshot"] == "supported"
        assert item["discovery_status"] in {"direct_rpc_supported", "sdk_adapter_required"}


def test_orca_entry_delegates_to_existing_fetcher() -> None:
    data = run_registry("--protocol", "orca-whirlpools", "--pretty")
    assert data["id"] == "orca-whirlpools"
    assert data["direct_fetcher"] == "orca_position_fetcher.py"
    assert "fetchPositionsForOwner" in data["sdk_surfaces"]


def test_non_orca_entries_are_honest_about_adapter_status() -> None:
    for protocol_id in EXPECTED_PROTOCOLS - {"orca-whirlpools"}:
        data = run_registry("--protocol", protocol_id)
        assert data["id"] == protocol_id
        assert data["direct_fetcher"] is None
        assert data["discovery_status"] == "sdk_adapter_required"
        assert data["adapter_limitations"]
        assert data["next_adapter_steps"]


if __name__ == "__main__":
    test_registry_lists_five_protocols()
    test_orca_entry_delegates_to_existing_fetcher()
    test_non_orca_entries_are_honest_about_adapter_status()
    print("PASS: pool protocol registry tests passed")
