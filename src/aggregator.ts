/**
 * Aggregator — shapes raw GitHub API responses into GithubMetricsResponse.
 *
 * Seat-based capacity tracking for GitHub Copilot:
 * - Seat assignment counts and utilization
 * - Cost projection based on per-seat pricing
 * - Daily usage metrics (suggestions, acceptances, active users)
 * - By-language and by-editor breakdowns
 */

import type {
  AccountInfo,
  BillingPeriod,
  CopilotCost,
  CopilotUsage,
  GithubMetricsResponse,
  RawCopilotBilling,
  RawCopilotMetricsDay,
  RawCopilotSeat,
  RawCopilotSeatsResponse,
  RawMember,
  RawOrganization,
  SeatCapacity,
} from "./types.js";

// Per-seat monthly pricing by plan type
const PLAN_PRICING: Record<string, number> = {
  business: 19,
  enterprise: 39,
};
const DEFAULT_PER_SEAT_USD = 19;

// ============================================================================
// Billing Period
// ============================================================================

export function getBillingPeriod(now = new Date()): BillingPeriod {
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  );
  const endOfMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
  );
  const daysTotal = Math.round(
    (endOfMonth.getTime() - start.getTime()) / 86_400_000
  );
  const daysElapsed = Math.max(
    (now.getTime() - start.getTime()) / 86_400_000,
    0
  );
  const daysRemaining = Math.max(daysTotal - daysElapsed, 0);

  return {
    start: start.toISOString(),
    end: endOfMonth.toISOString(),
    days_total: daysTotal,
    days_elapsed: round2(daysElapsed),
    days_remaining: round2(daysRemaining),
    resets_at: endOfMonth.toISOString(),
  };
}

// ============================================================================
// Seat Capacity
// ============================================================================

export function buildSeatCapacity(
  billing: RawCopilotBilling,
  seats: RawCopilotSeat[],
  now = new Date()
): SeatCapacity {
  const total = billing.seat_breakdown.total;
  const assigned = seats.length;
  const available = Math.max(total - assigned, 0);
  const usagePct = total > 0 ? round1((assigned / total) * 100) : 0;

  // Inactive: last_activity_at is null or > 30 days ago
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);
  let inactiveSeats = 0;
  for (const seat of seats) {
    if (
      !seat.last_activity_at ||
      new Date(seat.last_activity_at) < thirtyDaysAgo
    ) {
      inactiveSeats++;
    }
  }

  return {
    total,
    assigned,
    available,
    usage_pct: usagePct,
    inactive_seats: inactiveSeats,
  };
}

// ============================================================================
// Cost
// ============================================================================

export function buildCost(
  billing: RawCopilotBilling,
  seats: RawCopilotSeat[],
  billingPeriod: BillingPeriod
): CopilotCost {
  const planType = billing.plan_type ?? "business";
  const perSeatMonthlyUsd =
    PLAN_PRICING[planType.toLowerCase()] ?? DEFAULT_PER_SEAT_USD;

  const assigned = seats.length;
  const currentSpendUsd = round2(
    perSeatMonthlyUsd *
      assigned *
      (billingPeriod.days_elapsed / billingPeriod.days_total)
  );
  const projectedSpendUsd = round2(perSeatMonthlyUsd * assigned);
  const dailyBurnRateUsd =
    billingPeriod.days_total > 0
      ? round2(projectedSpendUsd / billingPeriod.days_total)
      : 0;

  return {
    per_seat_monthly_usd: perSeatMonthlyUsd,
    current_spend_usd: currentSpendUsd,
    projected_spend_usd: projectedSpendUsd,
    daily_burn_rate_usd: dailyBurnRateUsd,
    plan_type: planType,
  };
}

// ============================================================================
// Usage
// ============================================================================

export function buildUsage(metrics: RawCopilotMetricsDay[]): CopilotUsage {
  const daily: CopilotUsage["daily"] = [];
  const languageMap = new Map<
    string,
    { suggestions: number; acceptances: number }
  >();
  const editorMap = new Map<string, number>();
  let totalActiveUsers = 0;

  for (const day of metrics) {
    let daySuggestions = 0;
    let dayAcceptances = 0;
    const dayActiveUsers = day.total_engaged_users ?? 0;

    if (day.copilot_ide_completions?.editors) {
      for (const editor of day.copilot_ide_completions.editors) {
        // Editor aggregation
        const editorUsers = editor.total_engaged_users ?? 0;
        editorMap.set(
          editor.name,
          (editorMap.get(editor.name) ?? 0) + editorUsers
        );

        for (const model of editor.models ?? []) {
          for (const lang of model.languages ?? []) {
            const suggestions = lang.total_code_suggestions ?? 0;
            const acceptances = lang.total_code_acceptances ?? 0;
            daySuggestions += suggestions;
            dayAcceptances += acceptances;

            // Language aggregation
            const existing = languageMap.get(lang.name) ?? {
              suggestions: 0,
              acceptances: 0,
            };
            existing.suggestions += suggestions;
            existing.acceptances += acceptances;
            languageMap.set(lang.name, existing);
          }
        }
      }
    }

    const acceptanceRate =
      daySuggestions > 0
        ? round2((dayAcceptances / daySuggestions) * 100)
        : 0;

    daily.push({
      date: day.date,
      active_users: dayActiveUsers,
      total_suggestions: daySuggestions,
      total_acceptances: dayAcceptances,
      acceptance_rate: acceptanceRate,
    });

    totalActiveUsers = Math.max(totalActiveUsers, dayActiveUsers);
  }

  const byLanguage = Array.from(languageMap.entries())
    .map(([language, data]) => ({
      language,
      suggestions: data.suggestions,
      acceptances: data.acceptances,
    }))
    .sort((a, b) => b.suggestions - a.suggestions);

  const byEditor = Array.from(editorMap.entries())
    .map(([editor, active_users]) => ({ editor, active_users }))
    .sort((a, b) => b.active_users - a.active_users);

  return {
    total_active_users: totalActiveUsers,
    daily,
    by_language: byLanguage,
    by_editor: byEditor,
  };
}

// ============================================================================
// Account
// ============================================================================

export function buildAccount(
  org: RawOrganization,
  members: RawMember[],
  seatsResponse: RawCopilotSeatsResponse
): AccountInfo {
  return {
    organization_name: org.name ?? org.login,
    organization_id: org.id,
    members: members.map((m) => ({
      id: m.id,
      login: m.login,
      role: m.role ?? "member",
    })),
    seats: {
      total: seatsResponse.total_seats,
      assignments: seatsResponse.seats.map((s) => ({
        login: s.assignee.login,
        assigned_at: s.created_at,
        last_activity_at: s.last_activity_at,
        last_activity_editor: s.last_activity_editor,
      })),
    },
  };
}

// ============================================================================
// Main Aggregator
// ============================================================================

export interface AggregatorInput {
  org: RawOrganization;
  billing: RawCopilotBilling;
  seats: RawCopilotSeatsResponse;
  metrics: RawCopilotMetricsDay[];
  members: RawMember[];
  now?: Date;
}

export function aggregate(input: AggregatorInput): GithubMetricsResponse {
  const now = input.now ?? new Date();
  const billingPeriod = getBillingPeriod(now);

  const seatCapacity = buildSeatCapacity(
    input.billing,
    input.seats.seats,
    now
  );
  const cost = buildCost(input.billing, input.seats.seats, billingPeriod);
  const usage = buildUsage(input.metrics);
  const account = buildAccount(input.org, input.members, input.seats);

  return {
    capacity: {
      seats: seatCapacity,
    },
    cost,
    usage: {
      copilot: usage,
    },
    account,
    billing_period: billingPeriod,
    meta: {
      fetched_at: now.toISOString(),
      api_version: "2022-11-28",
    },
  };
}

// ============================================================================
// Helpers
// ============================================================================

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
