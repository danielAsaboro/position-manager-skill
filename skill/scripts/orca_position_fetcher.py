#!/usr/bin/env python3
"""Fetch Orca Whirlpool positions into the normalized snapshot shape.

This is intentionally dependency-free. It uses Solana JSON-RPC directly and
only performs read-only calls.
"""

from __future__ import annotations

import argparse
import base64
import json
import math
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any

WHIRLPOOL_PROGRAM_ID = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc"
TOKEN_PROGRAM_IDS = [
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]
POSITION_ACCOUNT_LEN = 216
WHIRLPOOL_ACCOUNT_MIN_LEN = 261
BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


@dataclass(frozen=True)
class RpcAccount:
    pubkey: str
    owner: str
    data: bytes
    slot: int | None = None


class RpcError(RuntimeError):
    pass


class RpcClient:
    def __init__(self, endpoint: str) -> None:
        self.endpoint = endpoint
        self._next_id = 1

    def call(self, method: str, params: list[Any] | None = None) -> Any:
        payload = {
            "jsonrpc": "2.0",
            "id": self._next_id,
            "method": method,
            "params": params or [],
        }
        self._next_id += 1
        body = json.dumps(payload).encode("utf-8")
        if os.environ.get("ORCA_FETCHER_FORCE_CURL") == "1":
            data = self._call_with_curl(body)
        else:
            try:
                data = self._call_with_urllib(body)
            except RpcError:
                data = self._call_with_curl(body)
        if data.get("error"):
            raise RpcError(f"RPC {method} failed: {data['error']}")
        return data.get("result")

    def _call_with_urllib(self, body: bytes) -> dict[str, Any]:
        request = urllib.request.Request(
            self.endpoint,
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.URLError as exc:
            raise RpcError(f"RPC request failed: {exc}") from exc

    def _call_with_curl(self, body: bytes) -> dict[str, Any]:
        result = subprocess.run(
            [
                "curl",
                "-sS",
                "--max-time",
                "20",
                "-H",
                "Content-Type: application/json",
                "--data-binary",
                "@-",
                self.endpoint,
            ],
            input=body,
            capture_output=True,
            check=False,
        )
        if result.returncode != 0:
            error = result.stderr.decode("utf-8", errors="replace").strip()
            raise RpcError(f"RPC curl request failed: {error}")
        return json.loads(result.stdout.decode("utf-8"))

    def health(self) -> str | None:
        try:
            return self.call("getHealth")
        except RpcError:
            return None

    def get_account(self, pubkey: str) -> RpcAccount | None:
        result = self.call("getAccountInfo", [pubkey, {"encoding": "base64"}])
        value = result.get("value") if isinstance(result, dict) else None
        if value is None:
            return None
        return decode_rpc_account(pubkey, value, result.get("context", {}).get("slot"))

    def get_token_accounts_by_owner(self, owner: str, token_program: str) -> list[RpcAccount]:
        result = self.call(
            "getTokenAccountsByOwner",
            [
                owner,
                {"programId": token_program},
                {"encoding": "base64"},
            ],
        )
        slot = result.get("context", {}).get("slot") if isinstance(result, dict) else None
        accounts = []
        for item in result.get("value", []):
            accounts.append(decode_rpc_account(item["pubkey"], item["account"], slot))
        return accounts

    def get_positions_by_mint(self, position_mint: str) -> list[RpcAccount]:
        result = self.call(
            "getProgramAccounts",
            [
                WHIRLPOOL_PROGRAM_ID,
                {
                    "encoding": "base64",
                    "filters": [
                        {"dataSize": POSITION_ACCOUNT_LEN},
                        {"memcmp": {"offset": 40, "bytes": position_mint}},
                    ],
                },
            ],
        )
        return [
            decode_rpc_account(item["pubkey"], item["account"], None)
            for item in result
            if item.get("account")
        ]


def b58encode(raw: bytes) -> str:
    value = int.from_bytes(raw, "big")
    encoded = ""
    while value:
        value, rem = divmod(value, 58)
        encoded = BASE58_ALPHABET[rem] + encoded
    prefix = "1" * (len(raw) - len(raw.lstrip(b"\0")))
    return prefix + (encoded or "")


def decode_rpc_account(pubkey: str, account: dict[str, Any], slot: int | None) -> RpcAccount:
    data_field = account.get("data")
    if not isinstance(data_field, list) or len(data_field) < 2 or data_field[1] != "base64":
        raise ValueError(f"account {pubkey} is not base64 encoded")
    return RpcAccount(
        pubkey=pubkey,
        owner=account.get("owner", ""),
        data=base64.b64decode(data_field[0]),
        slot=slot,
    )


def read_pubkey(data: bytes, offset: int) -> str:
    return b58encode(data[offset : offset + 32])


def read_u16(data: bytes, offset: int) -> int:
    return int.from_bytes(data[offset : offset + 2], "little")


def read_u64(data: bytes, offset: int) -> int:
    return int.from_bytes(data[offset : offset + 8], "little")


def read_u128(data: bytes, offset: int) -> int:
    return int.from_bytes(data[offset : offset + 16], "little")


def read_i32(data: bytes, offset: int) -> int:
    return int.from_bytes(data[offset : offset + 4], "little", signed=True)


def parse_token_account(account: RpcAccount) -> dict[str, Any] | None:
    if len(account.data) < 109:
        return None
    return {
        "account": account.pubkey,
        "mint": read_pubkey(account.data, 0),
        "owner": read_pubkey(account.data, 32),
        "amount": read_u64(account.data, 64),
        "state": account.data[108],
    }


def parse_position_account(account: RpcAccount) -> dict[str, Any]:
    if len(account.data) < POSITION_ACCOUNT_LEN:
        raise ValueError(f"position account {account.pubkey} is too small")
    return {
        "position_account": account.pubkey,
        "pool_id": read_pubkey(account.data, 8),
        "position_id": read_pubkey(account.data, 40),
        "liquidity": read_u128(account.data, 72),
        "tick_lower_index": read_i32(account.data, 88),
        "tick_upper_index": read_i32(account.data, 92),
        "fee_growth_checkpoint_a": read_u128(account.data, 96),
        "fees_token_a_raw": read_u64(account.data, 112),
        "fee_growth_checkpoint_b": read_u128(account.data, 120),
        "fees_token_b_raw": read_u64(account.data, 136),
    }


def parse_whirlpool_account(account: RpcAccount) -> dict[str, Any]:
    if len(account.data) < WHIRLPOOL_ACCOUNT_MIN_LEN:
        raise ValueError(f"whirlpool account {account.pubkey} is too small")
    return {
        "pool_id": account.pubkey,
        "tick_spacing": read_u16(account.data, 41),
        "pool_liquidity": read_u128(account.data, 49),
        "sqrt_price_x64": read_u128(account.data, 65),
        "current_tick_index": read_i32(account.data, 81),
        "token_a_mint": read_pubkey(account.data, 101),
        "token_b_mint": read_pubkey(account.data, 181),
    }


def parse_mint_decimals(account: RpcAccount | None) -> int:
    if account is None or len(account.data) < 45:
        return 0
    return account.data[44]


def tick_to_price(tick_index: int, decimals_a: int, decimals_b: int) -> float:
    return math.pow(1.0001, tick_index) * math.pow(10, decimals_a - decimals_b)


def sqrt_price_x64_to_price(sqrt_price_x64: int, decimals_a: int, decimals_b: int) -> float:
    sqrt_price = sqrt_price_x64 / float(1 << 64)
    return sqrt_price * sqrt_price * math.pow(10, decimals_a - decimals_b)


def token_amount(raw: int, decimals: int) -> float:
    return raw / math.pow(10, decimals) if decimals >= 0 else 0.0


def discover_position_accounts(client: RpcClient, owner: str) -> list[RpcAccount]:
    seen_mints: set[str] = set()
    seen_positions: set[str] = set()
    positions: list[RpcAccount] = []
    successes = 0
    failures: list[str] = []

    for token_program in TOKEN_PROGRAM_IDS:
        try:
            token_accounts = client.get_token_accounts_by_owner(owner, token_program)
        except RpcError as exc:
            failures.append(f"{token_program}: {exc}")
            continue
        successes += 1
        for account in token_accounts:
            parsed = parse_token_account(account)
            if not parsed or parsed["amount"] != 1 or parsed["state"] == 0:
                continue
            mint = parsed["mint"]
            if mint in seen_mints:
                continue
            seen_mints.add(mint)
            for position in client.get_positions_by_mint(mint):
                if position.pubkey not in seen_positions:
                    seen_positions.add(position.pubkey)
                    positions.append(position)
    if successes == 0 and failures:
        raise RpcError("all token-account owner queries failed: " + " | ".join(failures))
    return positions


def build_snapshot(
    *,
    client: RpcClient,
    account: RpcAccount,
    cluster: str,
    wallet: str | None,
    rpc_health: str | None,
    fetched_at: float,
) -> dict[str, Any]:
    if account.owner and account.owner != WHIRLPOOL_PROGRAM_ID:
        raise ValueError(f"position account {account.pubkey} is not owned by Orca Whirlpool")
    position = parse_position_account(account)
    pool_account = client.get_account(position["pool_id"])
    if pool_account is None:
        raise ValueError(f"missing whirlpool account {position['pool_id']}")
    if pool_account.owner and pool_account.owner != WHIRLPOOL_PROGRAM_ID:
        raise ValueError(f"pool account {position['pool_id']} is not owned by Orca Whirlpool")
    pool = parse_whirlpool_account(pool_account)

    decimals_a = parse_mint_decimals(client.get_account(pool["token_a_mint"]))
    decimals_b = parse_mint_decimals(client.get_account(pool["token_b_mint"]))
    current_price = sqrt_price_x64_to_price(pool["sqrt_price_x64"], decimals_a, decimals_b)

    return {
        "protocol": "orca",
        "cluster": cluster,
        "wallet": wallet,
        "position_id": position["position_id"],
        "position_account": position["position_account"],
        "pool_id": position["pool_id"],
        "token_a": {
            "mint": pool["token_a_mint"],
            "symbol": pool["token_a_mint"],
            "decimals": decimals_a,
            "usd_price": 0,
        },
        "token_b": {
            "mint": pool["token_b_mint"],
            "symbol": pool["token_b_mint"],
            "decimals": decimals_b,
            "usd_price": 0,
        },
        "current_price": current_price,
        "lower_price": tick_to_price(position["tick_lower_index"], decimals_a, decimals_b),
        "upper_price": tick_to_price(position["tick_upper_index"], decimals_a, decimals_b),
        "current_tick_index": pool["current_tick_index"],
        "tick_lower_index": position["tick_lower_index"],
        "tick_upper_index": position["tick_upper_index"],
        "tick_spacing": pool["tick_spacing"],
        "liquidity": str(position["liquidity"]),
        "pool_liquidity": str(pool["pool_liquidity"]),
        "pooled_token_a": 0,
        "pooled_token_b": 0,
        "fees_token_a": token_amount(position["fees_token_a_raw"], decimals_a),
        "fees_token_b": token_amount(position["fees_token_b_raw"], decimals_b),
        "fees_token_a_raw": str(position["fees_token_a_raw"]),
        "fees_token_b_raw": str(position["fees_token_b_raw"]),
        "snapshot_age_seconds": max(0, int(time.time() - fetched_at)),
        "source": {
            "rpc": client.endpoint,
            "rpc_health": rpc_health,
            "read_only": True,
            "amounts_incomplete": True,
            "notes": [
                "pooled token amounts require full tick-array liquidity math",
                "usd_price fields are left at 0 until an external price source is provided",
            ],
        },
    }


def fetch_positions(args: argparse.Namespace) -> dict[str, Any] | list[dict[str, Any]]:
    client = RpcClient(args.rpc)
    fetched_at = time.time()
    rpc_health = client.health() if args.check_health else None

    if args.position_account:
        account = client.get_account(args.position_account)
        if account is None:
            raise ValueError(f"missing position account {args.position_account}")
        position_accounts = [account]
    elif args.position_mint:
        position_accounts = client.get_positions_by_mint(args.position_mint)
    else:
        position_accounts = discover_position_accounts(client, args.owner)

    snapshots = [
        build_snapshot(
            client=client,
            account=account,
            cluster=args.cluster,
            wallet=args.owner,
            rpc_health=rpc_health,
            fetched_at=fetched_at,
        )
        for account in position_accounts[: args.max_positions]
    ]

    if args.first:
        if not snapshots:
            raise ValueError("no Orca Whirlpool positions found")
        return snapshots[0]

    return {
        "protocol": "orca",
        "cluster": args.cluster,
        "wallet": args.owner,
        "position_count": len(snapshots),
        "positions": snapshots,
        "source": {
            "rpc": args.rpc,
            "rpc_health": rpc_health,
            "read_only": True,
            "discovery": "owner_token_accounts_to_position_mints_to_whirlpool_positions",
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Fetch Orca Whirlpool positions through read-only Solana JSON-RPC"
    )
    parser.add_argument(
        "--rpc",
        default=os.environ.get("SOLANA_RPC_URL", "http://127.0.0.1:8899"),
        help="Solana JSON-RPC endpoint",
    )
    parser.add_argument("--cluster", default="localnet", help="Cluster label to store in snapshots")
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--owner", help="Wallet owner whose Whirlpool position NFTs should be discovered")
    target.add_argument("--position-mint", help="Orca position NFT mint to discover")
    target.add_argument("--position-account", help="Orca Whirlpool position account to fetch directly")
    parser.add_argument("--max-positions", type=int, default=20, help="Maximum positions to include")
    parser.add_argument("--first", action="store_true", help="Emit only the first normalized snapshot")
    parser.add_argument("--check-health", action="store_true", help="Include getHealth result when available")
    parser.add_argument("--pretty", action="store_true", help="Pretty-print JSON")
    args = parser.parse_args()

    try:
        data = fetch_positions(args)
    except (RpcError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        sys.exit(1)
    print(json.dumps(data, indent=2 if args.pretty else None, sort_keys=True))


if __name__ == "__main__":
    main()
