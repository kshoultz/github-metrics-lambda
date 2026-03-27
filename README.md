# github-metrics-lambda

> **TL;DR:** One Lambda call → your complete GitHub Copilot organization metrics (seat utilization, spend, projections, per-user activity, language & editor breakdowns) as a single JSON response.

Lambda that fetches your GitHub Copilot organization metrics via the REST API and returns a single shaped response: seat capacity, cost tracking, usage breakdown, and account info.

Available in **TypeScript** and **Python** — both produce identical JSON output.

## Quick Start

Only Docker required. No local Node.js, Python, or AWS CLI needed.

```bash
cp .env.example .env          # add your GITHUB_TOKEN and GITHUB_ORG
docker compose up              # deploys and invokes both lambdas
```

Create a PAT at: https://github.com/settings/tokens — needs `manage_billing:copilot` and `read:org` scopes.

## Dashboard

View your metrics in a formatted terminal display — no Docker or Lambda needed. Calls the GitHub API directly from Node.js.

```bash
npm install                    # first time only
npm run dashboard
```

Requires Node.js >= 18 and `GITHUB_TOKEN` + `GITHUB_ORG` in your `.env`.

## Run Tests

```bash
docker compose --profile test up test-ts test-python
```

## What You Get

A single JSON response answering two questions:

**How are my Copilot seats utilized?** — total/assigned/available seats, usage percentage, inactive seat count (no activity in 30+ days)

**How much am I spending?** — current spend, projected monthly, daily burn rate, per-seat pricing

Plus: daily active users, suggestion/acceptance metrics, acceptance rates, by-language and by-editor breakdowns, organization members, and seat assignment details.

## Response Shape

```typescript
{
  capacity: {
    seats: { total, assigned, available, usage_pct, inactive_seats }
  },
  cost: {
    per_seat_monthly_usd, current_spend_usd, projected_spend_usd, daily_burn_rate_usd, plan_type
  },
  usage: {
    copilot: {
      total_active_users,
      daily: [{ date, active_users, total_suggestions, total_acceptances, acceptance_rate }],
      by_language: [{ language, suggestions, acceptances }],
      by_editor: [{ editor, active_users }]
    }
  },
  account: {
    organization_name, organization_id,
    members: [{ id, login, role }],
    seats: { total, assignments: [{ login, assigned_at, last_activity_at, last_activity_editor }] }
  },
  billing_period: { start, end, days_total, days_elapsed, days_remaining, resets_at },
  meta: { fetched_at, api_version }
}
```

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GITHUB_TOKEN` | Yes | — | PAT with `manage_billing:copilot`, `read:org` scopes |
| `GITHUB_ORG` | Yes | — | GitHub organization name |

## Project Structure

Two functionally identical Lambda implementations that produce the same JSON output.

```
src/                          # TypeScript Lambda
├── index.ts
├── github-api.ts
├── aggregator.ts
└── types.ts

python/src/                   # Python Lambda
├── handler.py
├── github_api.py
├── aggregator.py
└── types.py
```

## Alternative: Run Without Docker

Requires Node.js >= 18, Python >= 3.11, and AWS CLI on your host.

```bash
# TypeScript — run directly
npm install
npm run invoke

# TypeScript — deploy to LocalStack
npm run deploy:local

# Python — run directly
cd python && python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]" && python scripts/invoke_local.py

# Python — deploy to LocalStack
./python/scripts/deploy-local.sh

# Unit tests
npm test
cd python && source .venv/bin/activate && python -m pytest -v
```

## Why This Lambda?

The GitHub REST API spreads Copilot metrics across multiple endpoints — organization info, billing, seat assignments (paginated), daily metrics, and members (paginated). Getting a complete picture requires orchestrating 5+ API calls, handling pagination, and doing the math (cost projections, inactive seat detection, acceptance rates).

This Lambda does all of that in a single invocation and returns one shaped JSON response. Deploy it on a schedule (CloudWatch Events, cron) and pipe the output to a dashboard, Slack alert, or monitoring system.

## License

MIT
