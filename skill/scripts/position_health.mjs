#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { exitWithError, missingInputError, writeJson } from "./error_utils.mjs";

function usage() {
  console.log(`Analyze a normalized Solana LP position snapshot

Usage:
  node position_health.mjs <snapshot.json> [--pretty]
`);
}

function num(data, key, fallback = 0) {
  const value = data[key] ?? fallback;
  if (value === null) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`${key} must be numeric`);
  }
  return parsed;
}

function tokenValue(snapshot, amountKey, tokenKey) {
  const token = snapshot[tokenKey] ?? {};
  const amount = num(snapshot, amountKey);
  const price = Number(token.usd_price ?? snapshot[`${tokenKey}_usd`] ?? 0) || 0;
  return amount * price;
}

function round(value, decimals = 4) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function analyze(snapshot) {
  const current = num(snapshot, "current_price");
  const lower = num(snapshot, "lower_price");
  const upper = num(snapshot, "upper_price");
  if (current <= 0 || lower <= 0 || upper <= 0) {
    throw new Error("current_price, lower_price, and upper_price must be positive");
  }
  if (lower >= upper) {
    throw new Error("lower_price must be less than upper_price");
  }

  const positionValue =
    tokenValue(snapshot, "pooled_token_a", "token_a") + tokenValue(snapshot, "pooled_token_b", "token_b");
  const feesValue =
    tokenValue(snapshot, "fees_token_a", "token_a") + tokenValue(snapshot, "fees_token_b", "token_b");
  const totalValue = positionValue + feesValue;

  const inRange = lower <= current && current <= upper;
  let status = "in_range";
  if (current < lower) {
    status = "out_of_range_low";
  } else if (current > upper) {
    status = "out_of_range_high";
  }

  const distanceLowerPct = ((current - lower) / current) * 100;
  const distanceUpperPct = ((upper - current) / current) * 100;
  const edgeBufferPct = Math.min(Math.abs(distanceLowerPct), Math.abs(distanceUpperPct));
  const rangeWidthPct = ((upper - lower) / current) * 100;
  const feeYieldPct = positionValue ? (feesValue / positionValue) * 100 : 0;

  const hodlValue = snapshot.hodl_value_usd;
  let hodlDeltaPct = null;
  if (hodlValue !== undefined && hodlValue !== null && Number(hodlValue) !== 0) {
    hodlDeltaPct = ((totalValue - Number(hodlValue)) / Number(hodlValue)) * 100;
  }

  const entryPrice = snapshot.entry_price;
  let ilProxyPct = null;
  if (entryPrice !== undefined && entryPrice !== null && Number(entryPrice) !== 0) {
    const ratio = current / Number(entryPrice);
    ilProxyPct = ((2 * Math.sqrt(ratio)) / (1 + ratio) - 1) * 100;
  }

  const snapshotAge = num(snapshot, "snapshot_age_seconds", 0);
  let riskScore = 0;
  const reasons = [];

  if (!inRange) {
    riskScore += 45;
    reasons.push("price is outside the active range");
  } else if (edgeBufferPct < 10) {
    status = "near_edge";
    riskScore += 25;
    reasons.push("price is within 10% of the nearest range edge");
  } else if (edgeBufferPct < 20) {
    riskScore += 12;
    reasons.push("price is approaching a range edge");
  }

  if (rangeWidthPct < 10) {
    riskScore += 10;
    reasons.push("range is tight relative to current price");
  }
  if (feeYieldPct < 0.1) {
    riskScore += 5;
    reasons.push("unclaimed fees are low relative to position value");
  }
  if (hodlDeltaPct !== null && hodlDeltaPct < -8) {
    riskScore += 15;
    reasons.push("position plus fees trails the HODL baseline by more than 8%");
  }
  if (snapshotAge > 180) {
    riskScore += 15;
    reasons.push("snapshot is stale");
  } else if (snapshotAge > 60) {
    riskScore += 6;
    reasons.push("snapshot is aging");
  }

  let recommendation = "hold";
  if (!inRange) {
    recommendation = "shift_or_exit_after_simulation";
  } else if (status === "near_edge") {
    recommendation = "prepare_rebalance_or_widen";
  } else if (hodlDeltaPct !== null && hodlDeltaPct < -8 && feeYieldPct < 0.5) {
    recommendation = "reduce_widen_or_exit";
  } else if (feeYieldPct >= 0.5) {
    recommendation = "harvest_or_compound";
  }

  let riskLevel = "low";
  if (riskScore >= 60) {
    riskLevel = "high";
  } else if (riskScore >= 25) {
    riskLevel = "medium";
  }

  return {
    protocol: snapshot.protocol ?? "unknown",
    position_id: snapshot.position_id ?? "unknown",
    pool_id: snapshot.pool_id ?? "unknown",
    status,
    risk_level: riskLevel,
    risk_score: riskScore,
    recommendation,
    metrics: {
      current_price: current,
      lower_price: lower,
      upper_price: upper,
      distance_to_lower_pct: round(distanceLowerPct),
      distance_to_upper_pct: round(distanceUpperPct),
      edge_buffer_pct: round(edgeBufferPct),
      range_width_pct: round(rangeWidthPct),
      position_value_usd: round(positionValue, 6),
      fees_value_usd: round(feesValue, 6),
      total_value_usd: round(totalValue, 6),
      fee_yield_pct: round(feeYieldPct),
      hodl_delta_pct: hodlDeltaPct === null ? null : round(hodlDeltaPct),
      il_proxy_pct: ilProxyPct === null ? null : round(ilProxyPct),
      snapshot_age_seconds: snapshotAge,
    },
    reasons,
    next_checks: [
      "verify price orientation and token decimals",
      "simulate close/open or harvest before signing",
      "compare churn cost to expected fee gain",
      "check pool liquidity, volume, slippage, and priority fees",
    ],
  };
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.length === 0) {
    usage();
    process.exit(args.length === 0 ? 2 : 0);
  }
  const pretty = args.includes("--pretty");
  const snapshotPath = args.find((arg) => !arg.startsWith("--"));
  if (!snapshotPath) {
    return exitWithError(missingInputError("snapshot JSON path is required"), {
      script: "position_health.mjs",
      operation: "analyze_snapshot",
      pretty,
    });
  }
  try {
    const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8"));
    writeJson(analyze(snapshot), pretty);
  } catch (error) {
    exitWithError(error, {
      script: "position_health.mjs",
      operation: "analyze_snapshot",
      pretty,
      details: { snapshot_path: snapshotPath },
    });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
