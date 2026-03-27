import { describe, it, expect } from "vitest";
import {
  getBillingPeriod,
  buildSeatCapacity,
  buildCost,
  buildUsage,
  buildAccount,
  aggregate,
} from "../src/aggregator.js";
import type {
  RawCopilotBilling,
  RawCopilotSeat,
  RawCopilotMetricsDay,
  RawCopilotSeatsResponse,
  RawMember,
  RawOrganization,
} from "../src/types.js";

// ============================================================================
// Billing Period
// ============================================================================

describe("getBillingPeriod", () => {
  it("returns period starting on the 1st of the month", () => {
    const now = new Date("2026-03-15T12:00:00Z");
    const period = getBillingPeriod(now);

    expect(period.start).toBe("2026-03-01T00:00:00.000Z");
    expect(period.end).toBe("2026-04-01T00:00:00.000Z");
    expect(period.days_total).toBe(31);
    expect(period.days_elapsed).toBeGreaterThan(14);
    expect(period.days_remaining).toBeLessThan(17);
    expect(period.resets_at).toBe("2026-04-01T00:00:00.000Z");
  });
});

// ============================================================================
// Seat Capacity
// ============================================================================

describe("buildSeatCapacity", () => {
  it("calculates seat counts and usage percentage", () => {
    const billing: RawCopilotBilling = {
      seat_breakdown: {
        total: 10,
        added_this_cycle: 2,
        pending_cancellation: 0,
        pending_invitation: 1,
      },
      seat_management_setting: "assign_all",
      public_code_suggestions: "allow",
    };

    const seats: RawCopilotSeat[] = [
      {
        assignee: { login: "dev1", id: 1, avatar_url: "" },
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-03-01T00:00:00Z",
        pending_cancellation_date: null,
        last_activity_at: "2026-03-14T10:00:00Z",
        last_activity_editor: "vscode",
      },
      {
        assignee: { login: "dev2", id: 2, avatar_url: "" },
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-03-01T00:00:00Z",
        pending_cancellation_date: null,
        last_activity_at: null,
        last_activity_editor: null,
      },
      {
        assignee: { login: "dev3", id: 3, avatar_url: "" },
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-03-01T00:00:00Z",
        pending_cancellation_date: null,
        last_activity_at: "2026-01-01T00:00:00Z",
        last_activity_editor: "jetbrains",
      },
    ];

    const now = new Date("2026-03-15T12:00:00Z");
    const result = buildSeatCapacity(billing, seats, now);

    expect(result.total).toBe(10);
    expect(result.assigned).toBe(3);
    expect(result.available).toBe(7);
    expect(result.usage_pct).toBe(30);
    // dev2 (null activity) and dev3 (>30 days ago) are inactive
    expect(result.inactive_seats).toBe(2);
  });

  it("handles zero total seats", () => {
    const billing: RawCopilotBilling = {
      seat_breakdown: {
        total: 0,
        added_this_cycle: 0,
        pending_cancellation: 0,
        pending_invitation: 0,
      },
      seat_management_setting: "assign_all",
      public_code_suggestions: "allow",
    };

    const result = buildSeatCapacity(billing, []);
    expect(result.total).toBe(0);
    expect(result.assigned).toBe(0);
    expect(result.usage_pct).toBe(0);
    expect(result.inactive_seats).toBe(0);
  });
});

// ============================================================================
// Cost
// ============================================================================

describe("buildCost", () => {
  it("calculates seat-based cost for business plan", () => {
    const billing: RawCopilotBilling = {
      seat_breakdown: { total: 10, added_this_cycle: 0, pending_cancellation: 0, pending_invitation: 0 },
      seat_management_setting: "assign_all",
      public_code_suggestions: "allow",
      plan_type: "business",
    };

    const seats: RawCopilotSeat[] = Array.from({ length: 5 }, (_, i) => ({
      assignee: { login: `dev${i}`, id: i, avatar_url: "" },
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-03-01T00:00:00Z",
      pending_cancellation_date: null,
      last_activity_at: "2026-03-14T10:00:00Z",
      last_activity_editor: "vscode",
    }));

    const billingPeriod = getBillingPeriod(new Date("2026-03-15T12:00:00Z"));
    const result = buildCost(billing, seats, billingPeriod);

    // 5 seats * $19/month = $95 projected
    expect(result.per_seat_monthly_usd).toBe(19);
    expect(result.projected_spend_usd).toBe(95);
    expect(result.plan_type).toBe("business");
    expect(result.current_spend_usd).toBeGreaterThan(0);
    expect(result.current_spend_usd).toBeLessThan(95);
    expect(result.daily_burn_rate_usd).toBeGreaterThan(0);
  });

  it("uses enterprise pricing for enterprise plan", () => {
    const billing: RawCopilotBilling = {
      seat_breakdown: { total: 10, added_this_cycle: 0, pending_cancellation: 0, pending_invitation: 0 },
      seat_management_setting: "assign_all",
      public_code_suggestions: "allow",
      plan_type: "enterprise",
    };

    const seats: RawCopilotSeat[] = Array.from({ length: 3 }, (_, i) => ({
      assignee: { login: `dev${i}`, id: i, avatar_url: "" },
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-03-01T00:00:00Z",
      pending_cancellation_date: null,
      last_activity_at: "2026-03-14T10:00:00Z",
      last_activity_editor: "vscode",
    }));

    const billingPeriod = getBillingPeriod(new Date("2026-03-15T12:00:00Z"));
    const result = buildCost(billing, seats, billingPeriod);

    // 3 seats * $39/month = $117 projected
    expect(result.per_seat_monthly_usd).toBe(39);
    expect(result.projected_spend_usd).toBe(117);
    expect(result.plan_type).toBe("enterprise");
  });
});

// ============================================================================
// Usage
// ============================================================================

describe("buildUsage", () => {
  it("aggregates daily metrics, by-language, and by-editor", () => {
    const metrics: RawCopilotMetricsDay[] = [
      {
        date: "2026-03-01",
        total_engaged_users: 5,
        copilot_ide_completions: {
          editors: [
            {
              name: "vscode",
              total_engaged_users: 3,
              models: [
                {
                  name: "gpt-4o",
                  is_custom_model: false,
                  languages: [
                    {
                      name: "python",
                      total_code_suggestions: 100,
                      total_code_acceptances: 40,
                    },
                    {
                      name: "typescript",
                      total_code_suggestions: 80,
                      total_code_acceptances: 30,
                    },
                  ],
                },
              ],
            },
            {
              name: "jetbrains",
              total_engaged_users: 2,
              models: [
                {
                  name: "gpt-4o",
                  is_custom_model: false,
                  languages: [
                    {
                      name: "python",
                      total_code_suggestions: 50,
                      total_code_acceptances: 20,
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
      {
        date: "2026-03-02",
        total_engaged_users: 3,
        copilot_ide_completions: {
          editors: [
            {
              name: "vscode",
              total_engaged_users: 3,
              models: [
                {
                  name: "gpt-4o",
                  is_custom_model: false,
                  languages: [
                    {
                      name: "python",
                      total_code_suggestions: 60,
                      total_code_acceptances: 25,
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    ];

    const result = buildUsage(metrics);

    // total_active_users = max across days = 5
    expect(result.total_active_users).toBe(5);

    // Daily
    expect(result.daily.length).toBe(2);
    expect(result.daily[0].date).toBe("2026-03-01");
    expect(result.daily[0].total_suggestions).toBe(230); // 100+80+50
    expect(result.daily[0].total_acceptances).toBe(90);  // 40+30+20
    expect(result.daily[0].acceptance_rate).toBeCloseTo(39.13, 1);
    expect(result.daily[1].total_suggestions).toBe(60);
    expect(result.daily[1].total_acceptances).toBe(25);

    // By language: python=210 suggestions (100+50+60), typescript=80
    expect(result.by_language[0].language).toBe("python");
    expect(result.by_language[0].suggestions).toBe(210);
    expect(result.by_language[0].acceptances).toBe(85);
    expect(result.by_language[1].language).toBe("typescript");
    expect(result.by_language[1].suggestions).toBe(80);

    // By editor: vscode=6 (3+3), jetbrains=2
    expect(result.by_editor[0].editor).toBe("vscode");
    expect(result.by_editor[0].active_users).toBe(6);
    expect(result.by_editor[1].editor).toBe("jetbrains");
    expect(result.by_editor[1].active_users).toBe(2);
  });

  it("handles empty metrics", () => {
    const result = buildUsage([]);
    expect(result.total_active_users).toBe(0);
    expect(result.daily.length).toBe(0);
    expect(result.by_language.length).toBe(0);
    expect(result.by_editor.length).toBe(0);
  });

  it("handles zero suggestions with zero acceptance rate", () => {
    const metrics: RawCopilotMetricsDay[] = [
      {
        date: "2026-03-01",
        total_engaged_users: 1,
      },
    ];

    const result = buildUsage(metrics);
    expect(result.daily[0].acceptance_rate).toBe(0);
    expect(result.daily[0].total_suggestions).toBe(0);
  });
});

// ============================================================================
// Full Aggregation
// ============================================================================

describe("aggregate", () => {
  it("produces a complete GithubMetricsResponse", () => {
    const now = new Date("2026-03-15T12:00:00Z");

    const result = aggregate({
      org: { id: 12345, login: "test-org", name: "Test Organization" },
      billing: {
        seat_breakdown: { total: 10, added_this_cycle: 0, pending_cancellation: 0, pending_invitation: 0 },
        seat_management_setting: "assign_all",
        public_code_suggestions: "allow",
        plan_type: "business",
      },
      seats: {
        total_seats: 10,
        seats: [
          {
            assignee: { login: "dev1", id: 1, avatar_url: "" },
            created_at: "2026-01-15T00:00:00Z",
            updated_at: "2026-03-14T00:00:00Z",
            pending_cancellation_date: null,
            last_activity_at: "2026-03-14T10:00:00Z",
            last_activity_editor: "vscode",
          },
        ],
      },
      metrics: [
        {
          date: "2026-03-01",
          total_engaged_users: 1,
          copilot_ide_completions: {
            editors: [
              {
                name: "vscode",
                total_engaged_users: 1,
                models: [
                  {
                    name: "gpt-4o",
                    is_custom_model: false,
                    languages: [
                      {
                        name: "typescript",
                        total_code_suggestions: 100,
                        total_code_acceptances: 35,
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
      ],
      members: [{ id: 1, login: "dev1" }],
      now,
    });

    // Capacity
    expect(result.capacity.seats.total).toBe(10);
    expect(result.capacity.seats.assigned).toBe(1);
    expect(result.capacity.seats.available).toBe(9);
    expect(result.capacity.seats.usage_pct).toBe(10);

    // Cost
    expect(result.cost.per_seat_monthly_usd).toBe(19);
    expect(result.cost.projected_spend_usd).toBe(19);
    expect(result.cost.plan_type).toBe("business");

    // Usage
    expect(result.usage.copilot.total_active_users).toBe(1);
    expect(result.usage.copilot.daily.length).toBe(1);
    expect(result.usage.copilot.daily[0].total_suggestions).toBe(100);
    expect(result.usage.copilot.by_language[0].language).toBe("typescript");

    // Account
    expect(result.account.organization_name).toBe("Test Organization");
    expect(result.account.organization_id).toBe(12345);
    expect(result.account.members.length).toBe(1);
    expect(result.account.seats.total).toBe(10);
    expect(result.account.seats.assignments.length).toBe(1);

    // Billing
    expect(result.billing_period.days_total).toBe(31);

    // Meta
    expect(result.meta.fetched_at).toBe(now.toISOString());
    expect(result.meta.api_version).toBe("2022-11-28");
  });
});
