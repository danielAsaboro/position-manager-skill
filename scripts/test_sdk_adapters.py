#!/usr/bin/env python3
"""Tests for SDK-backed LP adapter dependencies and CLI capabilities."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACKAGE_JSON = ROOT / "package.json"
SKILL_PACKAGE_JSON = ROOT / "skill/package.json"
ADAPTER = ROOT / "skill/scripts/sdk_position_adapters.mjs"

REQUIRED_DEPS = {
    "@raydium-io/raydium-sdk-v2",
    "@meteora-ag/dlmm",
    "@meteora-ag/cp-amm-sdk",
    "@solana/web3.js",
}

EXPECTED_PROTOCOLS = {
    "raydium-clmm",
    "raydium-cpmm",
    "meteora-dlmm",
    "meteora-damm-v2",
}


def run_adapter(*args: str) -> dict[str, object]:
    result = subprocess.run(
        ["node", str(ADAPTER), *args],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(result.stdout)


def test_package_declares_sdk_dependencies() -> None:
    for path in [PACKAGE_JSON, SKILL_PACKAGE_JSON]:
        package = json.loads(path.read_text())
        deps = package.get("dependencies", {})
        missing = REQUIRED_DEPS - set(deps)
        assert not missing, f"{path.relative_to(ROOT)} missing dependencies: {sorted(missing)}"


def test_adapter_metadata_commands_do_not_static_import_sdks() -> None:
    text = ADAPTER.read_text()
    first_lines = "\n".join(text.splitlines()[:20])
    assert "from \"@solana/web3.js\"" not in first_lines
    assert "from '@solana/web3.js'" not in first_lines


def test_sdk_adapter_lists_four_sdk_protocols() -> None:
    data = run_adapter("--list", "--pretty")
    protocols = data["protocols"]
    ids = {item["id"] for item in protocols}
    assert ids == EXPECTED_PROTOCOLS
    assert data["read_only"] is True
    for item in protocols:
        assert item["sdk_backed"] is True
        assert item["package"]
        assert item["entrypoint"]
        assert item["required_inputs"]


def test_sdk_packages_are_importable() -> None:
    data = run_adapter("--self-test", "--pretty")
    assert data["ok"] is True
    loaded = {item["package"]: item for item in data["packages"]}
    for dep in REQUIRED_DEPS:
        assert loaded[dep]["loaded"] is True
        assert loaded[dep]["export_count"] > 0


if __name__ == "__main__":
    test_package_declares_sdk_dependencies()
    test_adapter_metadata_commands_do_not_static_import_sdks()
    test_sdk_adapter_lists_four_sdk_protocols()
    test_sdk_packages_are_importable()
    print("PASS: SDK adapter tests passed")
