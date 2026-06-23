#!/usr/bin/env python3
"""Tests for the Orca read-only position fetcher."""

from __future__ import annotations

import base64
import json
import os
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def b58encode(raw: bytes) -> str:
    value = int.from_bytes(raw, "big")
    encoded = ""
    while value:
        value, rem = divmod(value, 58)
        encoded = ALPHABET[rem] + encoded
    prefix = "1" * (len(raw) - len(raw.lstrip(b"\0")))
    return prefix + (encoded or "")


def b58decode(value: str) -> bytes:
    decoded = 0
    for char in value:
        decoded *= 58
        decoded += ALPHABET.index(char)
    raw = decoded.to_bytes((decoded.bit_length() + 7) // 8, "big") if decoded else b""
    prefix = b"\0" * (len(value) - len(value.lstrip("1")))
    return prefix + raw


OWNER = b58encode(bytes([1]) * 32)
TOKEN_ACCOUNT = b58encode(bytes([2]) * 32)
POSITION_ACCOUNT = b58encode(bytes([3]) * 32)
POSITION_MINT = b58encode(bytes([4]) * 32)
POOL = b58encode(bytes([5]) * 32)
TOKEN_A_MINT = b58encode(bytes([6]) * 32)
TOKEN_B_MINT = b58encode(bytes([7]) * 32)
USER_AGENTS: list[str] = []


def encoded_account(data: bytes, owner: str) -> dict[str, object]:
    return {
        "data": [base64.b64encode(data).decode("ascii"), "base64"],
        "executable": False,
        "lamports": 1,
        "owner": owner,
        "rentEpoch": 0,
    }


def token_account_data() -> bytes:
    data = bytearray(165)
    data[0:32] = bytes([4]) * 32
    data[32:64] = bytes([1]) * 32
    data[64:72] = (1).to_bytes(8, "little")
    data[108] = 1
    return bytes(data)


def position_data() -> bytes:
    data = bytearray(216)
    data[0:8] = b"position"
    data[8:40] = bytes([5]) * 32
    data[40:72] = bytes([4]) * 32
    data[72:88] = (1_000_000).to_bytes(16, "little")
    data[88:92] = (-100).to_bytes(4, "little", signed=True)
    data[92:96] = (100).to_bytes(4, "little", signed=True)
    data[112:120] = (1200).to_bytes(8, "little")
    data[136:144] = (3400).to_bytes(8, "little")
    return bytes(data)


def pool_data() -> bytes:
    data = bytearray(261)
    data[0:8] = b"whirlpool"
    data[41:43] = (64).to_bytes(2, "little")
    data[49:65] = (9_876_543).to_bytes(16, "little")
    data[65:81] = (1 << 64).to_bytes(16, "little")
    data[81:85] = (0).to_bytes(4, "little", signed=True)
    data[101:133] = bytes([6]) * 32
    data[181:213] = bytes([7]) * 32
    return bytes(data)


def mint_data(decimals: int) -> bytes:
    data = bytearray(82)
    data[44] = decimals
    data[45] = 1
    return bytes(data)


class RpcHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return

    def do_POST(self) -> None:
        USER_AGENTS.append(self.headers.get("User-Agent", ""))
        length = int(self.headers["Content-Length"])
        request = json.loads(self.rfile.read(length))
        method = request["method"]
        params = request.get("params", [])

        if method == "getTokenAccountsByOwner":
            result = {
                "context": {"slot": 123},
                "value": [
                    {
                        "pubkey": TOKEN_ACCOUNT,
                        "account": encoded_account(token_account_data(), params[1]["programId"]),
                    }
                ],
            }
        elif method == "getProgramAccounts":
            result = [
                {
                    "pubkey": POSITION_ACCOUNT,
                    "account": encoded_account(position_data(), params[0]),
                }
            ]
        elif method == "getAccountInfo":
            account = params[0]
            if account == POOL:
                value = encoded_account(pool_data(), "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc")
            elif account == TOKEN_A_MINT:
                value = encoded_account(mint_data(6), "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")
            elif account == TOKEN_B_MINT:
                value = encoded_account(mint_data(6), "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")
            elif account == POSITION_ACCOUNT:
                value = encoded_account(position_data(), "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc")
            else:
                value = None
            result = {"context": {"slot": 123}, "value": value}
        elif method == "getHealth":
            result = "ok"
        else:
            self.send_error(500, f"unexpected method {method}")
            return

        response = {"jsonrpc": "2.0", "id": request.get("id", 1), "result": result}
        body = json.dumps(response).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def run_server() -> tuple[HTTPServer, str]:
    server = HTTPServer(("127.0.0.1", 0), RpcHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, f"http://127.0.0.1:{server.server_port}"


def test_fetcher_discovers_owner_position() -> None:
    script = ROOT / "skill/scripts/orca_position_fetcher.py"
    server, url = run_server()
    try:
        result = subprocess.run(
            [
                sys.executable,
                str(script),
                "--rpc",
                url,
                "--owner",
                OWNER,
                "--cluster",
                "localnet",
                "--pretty",
            ],
            check=True,
            capture_output=True,
            text=True,
        )
    finally:
        server.shutdown()

    data = json.loads(result.stdout)
    assert data["protocol"] == "orca"
    assert data["wallet"] == OWNER
    assert data["position_count"] == 1
    snapshot = data["positions"][0]
    assert snapshot["protocol"] == "orca"
    assert snapshot["cluster"] == "localnet"
    assert snapshot["position_id"] == POSITION_MINT
    assert snapshot["position_account"] == POSITION_ACCOUNT
    assert snapshot["pool_id"] == POOL
    assert snapshot["tick_lower_index"] == -100
    assert snapshot["tick_upper_index"] == 100
    assert snapshot["current_tick_index"] == 0
    assert snapshot["token_a"]["mint"] == TOKEN_A_MINT
    assert snapshot["token_a"]["decimals"] == 6
    assert snapshot["token_b"]["mint"] == TOKEN_B_MINT
    assert snapshot["token_b"]["decimals"] == 6
    assert 0.99 < snapshot["lower_price"] < 1
    assert snapshot["current_price"] == 1
    assert 1 < snapshot["upper_price"] < 1.011
    assert snapshot["fees_token_a_raw"] == "1200"
    assert snapshot["fees_token_b_raw"] == "3400"
    assert snapshot["source"]["read_only"] is True


def test_program_ids_are_valid_pubkeys() -> None:
    sys.path.insert(0, str(ROOT / "skill/scripts"))
    import orca_position_fetcher

    program_ids = [orca_position_fetcher.WHIRLPOOL_PROGRAM_ID]
    program_ids.extend(orca_position_fetcher.TOKEN_PROGRAM_IDS)
    for program_id in program_ids:
        assert len(b58decode(program_id)) == 32, program_id


def test_fetcher_can_use_curl_transport() -> None:
    script = ROOT / "skill/scripts/orca_position_fetcher.py"
    server, url = run_server()
    USER_AGENTS.clear()
    try:
        env = os.environ.copy()
        env["ORCA_FETCHER_FORCE_CURL"] = "1"
        result = subprocess.run(
            [
                sys.executable,
                str(script),
                "--rpc",
                url,
                "--owner",
                OWNER,
                "--cluster",
                "localnet",
            ],
            check=True,
            capture_output=True,
            env=env,
            text=True,
        )
    finally:
        server.shutdown()

    data = json.loads(result.stdout)
    assert data["position_count"] == 1
    assert any(agent.startswith("curl/") for agent in USER_AGENTS), USER_AGENTS


if __name__ == "__main__":
    test_fetcher_discovers_owner_position()
    test_program_ids_are_valid_pubkeys()
    test_fetcher_can_use_curl_transport()
    print("PASS: orca_position_fetcher tests passed")
