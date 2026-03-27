/**
 * Terminal dashboard — fetches GitHub Copilot metrics and displays a formatted summary.
 *
 * Usage:
 *   cp .env.example .env   # add your token and org
 *   npm run dashboard
 */

import { config } from "dotenv";
config();

import { handler } from "../src/index.js";

// ── ANSI helpers ────────────────────────────────────────────────────
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const cyan = (s: string) => `\x1b[36m${s}\x1b[0m`;

function bar(pct: number, width = 20): string {
  const filled = pct > 0 ? Math.max(1, Math.round((pct / 100) * width)) : 0;
  const empty = width - filled;
  const color = pct < 50 ? green : pct < 80 ? yellow : red;
  return color("█".repeat(filled)) + dim("░".repeat(empty));
}

function fmtUsd(n: number): string {
  return `$${n.toFixed(2)}`;
}

function fmtPct(n: number): string {
  return `${n.toFixed(1)}%`;
}

// ── Main ────────────────────────────────────────────────────────────
async function main() {
  const result = await handler();

  if (result.statusCode !== 200) {
    console.error(`Error (${result.statusCode}):`, result.body);
    process.exit(1);
  }

  const data = JSON.parse(result.body);
  const bp = data.billing_period;
  const seats = data.capacity.seats;
  const cost = data.cost;
  const usage = data.usage.copilot;
  const account = data.account;

  const W = 48;
  const line = "─".repeat(W);
  const pad = (s: string, w: number) => s + " ".repeat(Math.max(0, w - s.length));

  console.log("");
  console.log(`┌${line}┐`);
  console.log(`│ ${bold("GitHub Copilot Metrics")}${" ".repeat(W - 22)}│`);
  console.log(`│ ${dim(`${account.organization_name} • Day ${Math.floor(bp.days_elapsed)} of ${bp.days_total}`)}${" ".repeat(Math.max(0, W - account.organization_name.length - 16 - String(Math.floor(bp.days_elapsed)).length - String(bp.days_total).length))}│`);
  console.log(`├${line}┤`);

  // Seat capacity
  const seatLine = `${seats.assigned} / ${seats.total} seats assigned`;
  console.log(`│ ${bold("SEATS")}  ${bar(seats.usage_pct)}  ${fmtPct(seats.usage_pct)}${" ".repeat(Math.max(0, W - 33 - fmtPct(seats.usage_pct).length))}│`);
  console.log(`│ ${pad(seatLine, W - 1)}│`);
  if (seats.inactive_seats > 0) {
    const inactiveLine = dim(`${seats.inactive_seats} inactive (no activity in 30+ days)`);
    console.log(`│ ${pad(inactiveLine, W - 1)}│`);
  }

  // Cost
  console.log(`├${line}┤`);
  const costLine = `${fmtUsd(cost.current_spend_usd)} spent → ${fmtUsd(cost.projected_spend_usd)} projected`;
  console.log(`│ ${bold("COST")}  ${dim(`${cost.plan_type} @ ${fmtUsd(cost.per_seat_monthly_usd)}/seat/mo`)}${" ".repeat(Math.max(0, W - 5 - cost.plan_type.length - fmtUsd(cost.per_seat_monthly_usd).length - 11))}│`);
  console.log(`│ ${pad(costLine, W - 1)}│`);
  console.log(`│ ${pad(dim(`${fmtUsd(cost.daily_burn_rate_usd)}/day`), W - 1)}│`);

  // Usage
  console.log(`├${line}┤`);
  console.log(`│ ${bold("USAGE")}  ${dim(`${usage.total_active_users} peak active users`)}${" ".repeat(Math.max(0, W - 6 - String(usage.total_active_users).length - 17))}│`);

  // Top languages
  if (usage.by_language?.length > 0) {
    console.log(`│ ${dim("Top languages:")}${" ".repeat(W - 15)}│`);
    for (const lang of usage.by_language.slice(0, 5)) {
      const rate = lang.suggestions > 0 ? ((lang.acceptances / lang.suggestions) * 100).toFixed(1) : "0.0";
      const langLine = `  ${pad(lang.language, 20)} ${lang.suggestions} sugg, ${rate}% accepted`;
      console.log(`│ ${pad(dim(langLine), W - 1)}│`);
    }
  }

  // Top editors
  if (usage.by_editor?.length > 0) {
    console.log(`│ ${dim("Top editors:")}${" ".repeat(W - 13)}│`);
    for (const ed of usage.by_editor.slice(0, 5)) {
      const edLine = `  ${pad(ed.editor, 20)} ${ed.active_users} users`;
      console.log(`│ ${pad(dim(edLine), W - 1)}│`);
    }
  }

  // Account
  console.log(`├${line}┤`);
  console.log(`│ ${pad(dim(`${account.members.length} member${account.members.length !== 1 ? "s" : ""} • ${account.seats.assignments.length} seat${account.seats.assignments.length !== 1 ? "s" : ""} • resets ${bp.resets_at.slice(0, 10)}`), W - 1)}│`);

  console.log(`└${line}┘`);
  console.log("");
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
