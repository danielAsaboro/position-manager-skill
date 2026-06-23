# Report Template

Use this format for user-facing health reports.

```markdown
# LP Position Health

## Verdict
- Status:
- Recommendation:
- Confidence:
- Do not sign yet because:

## Snapshot
- Protocol:
- Pool:
- Position:
- Price orientation:
- Current price:
- Range:
- Snapshot age:

## Range Analysis
- In range:
- Distance to lower:
- Distance to upper:
- Edge buffer:
- Range width:
- Tick/bin notes:

## Financials
- Token A value:
- Token B value:
- Position value:
- Unclaimed fees/rewards:
- Fee yield:
- HODL/IL comparison:

## Risks
- Data risks:
- Market risks:
- Protocol risks:
- Execution risks:
- Automation risks:

## Tooling / Runtime Errors
- Command attempted:
- Error code:
- Message:
- Remediation:
- Data or environment needed next:

## Recommendation Detail
- Primary action:
- Alternative action:
- Conditions that would change the decision:
- Cooldown/thresholds:

## Before Any Transaction
- Simulate:
- Check slippage:
- Check priority fee/compute:
- Check token accounts and token program:
- Human approval required for:
```

For bot specs, append:

```markdown
## Monitoring Design
- Discovery:
- Polling cadence:
- Storage schema:
- Alerts:
- Reconciliation:
- Runbooks:
```
