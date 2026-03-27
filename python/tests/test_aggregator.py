"""
Unit tests for the aggregator module — mirrors the TypeScript Vitest tests
with identical mock data and expected values.
"""

from datetime import datetime, timezone

import pytest

from src.aggregator import (
    aggregate,
    build_account,
    build_cost,
    build_seat_capacity,
    build_usage,
    get_billing_period,
)


# ============================================================================
# Billing Period
# ============================================================================


class TestGetBillingPeriod:
    def test_returns_period_starting_on_first_of_month(self):
        now = datetime(2026, 3, 15, 12, 0, 0, tzinfo=timezone.utc)
        period = get_billing_period(now)

        assert period["start"] == "2026-03-01T00:00:00.000Z"
        assert period["end"] == "2026-04-01T00:00:00.000Z"
        assert period["days_total"] == 31
        assert period["days_elapsed"] > 14
        assert period["days_remaining"] < 17
        assert period["resets_at"] == "2026-04-01T00:00:00.000Z"


# ============================================================================
# Seat Capacity
# ============================================================================


class TestBuildSeatCapacity:
    def test_calculates_seat_counts_and_usage_percentage(self):
        billing = {
            "seat_breakdown": {
                "total": 10,
                "added_this_cycle": 2,
                "pending_cancellation": 0,
                "pending_invitation": 1,
            },
            "seat_management_setting": "assign_all",
            "public_code_suggestions": "allow",
        }

        seats = [
            {
                "assignee": {"login": "dev1", "id": 1, "avatar_url": ""},
                "created_at": "2026-01-01T00:00:00Z",
                "updated_at": "2026-03-01T00:00:00Z",
                "pending_cancellation_date": None,
                "last_activity_at": "2026-03-14T10:00:00Z",
                "last_activity_editor": "vscode",
            },
            {
                "assignee": {"login": "dev2", "id": 2, "avatar_url": ""},
                "created_at": "2026-01-01T00:00:00Z",
                "updated_at": "2026-03-01T00:00:00Z",
                "pending_cancellation_date": None,
                "last_activity_at": None,
                "last_activity_editor": None,
            },
            {
                "assignee": {"login": "dev3", "id": 3, "avatar_url": ""},
                "created_at": "2026-01-01T00:00:00Z",
                "updated_at": "2026-03-01T00:00:00Z",
                "pending_cancellation_date": None,
                "last_activity_at": "2026-01-01T00:00:00Z",
                "last_activity_editor": "jetbrains",
            },
        ]

        now = datetime(2026, 3, 15, 12, 0, 0, tzinfo=timezone.utc)
        result = build_seat_capacity(billing, seats, now)

        assert result["total"] == 10
        assert result["assigned"] == 3
        assert result["available"] == 7
        assert result["usage_pct"] == 30
        # dev2 (null activity) and dev3 (>30 days ago) are inactive
        assert result["inactive_seats"] == 2

    def test_handles_zero_total_seats(self):
        billing = {
            "seat_breakdown": {
                "total": 0,
                "added_this_cycle": 0,
                "pending_cancellation": 0,
                "pending_invitation": 0,
            },
            "seat_management_setting": "assign_all",
            "public_code_suggestions": "allow",
        }

        result = build_seat_capacity(billing, [])
        assert result["total"] == 0
        assert result["assigned"] == 0
        assert result["usage_pct"] == 0
        assert result["inactive_seats"] == 0


# ============================================================================
# Cost
# ============================================================================


class TestBuildCost:
    def test_calculates_seat_based_cost_for_business_plan(self):
        billing = {
            "seat_breakdown": {"total": 10, "added_this_cycle": 0, "pending_cancellation": 0, "pending_invitation": 0},
            "seat_management_setting": "assign_all",
            "public_code_suggestions": "allow",
            "plan_type": "business",
        }

        seats = [
            {
                "assignee": {"login": f"dev{i}", "id": i, "avatar_url": ""},
                "created_at": "2026-01-01T00:00:00Z",
                "updated_at": "2026-03-01T00:00:00Z",
                "pending_cancellation_date": None,
                "last_activity_at": "2026-03-14T10:00:00Z",
                "last_activity_editor": "vscode",
            }
            for i in range(5)
        ]

        billing_period = get_billing_period(datetime(2026, 3, 15, 12, 0, 0, tzinfo=timezone.utc))
        result = build_cost(billing, seats, billing_period)

        # 5 seats * $19/month = $95 projected
        assert result["per_seat_monthly_usd"] == 19
        assert result["projected_spend_usd"] == 95
        assert result["plan_type"] == "business"
        assert result["current_spend_usd"] > 0
        assert result["current_spend_usd"] < 95
        assert result["daily_burn_rate_usd"] > 0

    def test_uses_enterprise_pricing_for_enterprise_plan(self):
        billing = {
            "seat_breakdown": {"total": 10, "added_this_cycle": 0, "pending_cancellation": 0, "pending_invitation": 0},
            "seat_management_setting": "assign_all",
            "public_code_suggestions": "allow",
            "plan_type": "enterprise",
        }

        seats = [
            {
                "assignee": {"login": f"dev{i}", "id": i, "avatar_url": ""},
                "created_at": "2026-01-01T00:00:00Z",
                "updated_at": "2026-03-01T00:00:00Z",
                "pending_cancellation_date": None,
                "last_activity_at": "2026-03-14T10:00:00Z",
                "last_activity_editor": "vscode",
            }
            for i in range(3)
        ]

        billing_period = get_billing_period(datetime(2026, 3, 15, 12, 0, 0, tzinfo=timezone.utc))
        result = build_cost(billing, seats, billing_period)

        # 3 seats * $39/month = $117 projected
        assert result["per_seat_monthly_usd"] == 39
        assert result["projected_spend_usd"] == 117
        assert result["plan_type"] == "enterprise"


# ============================================================================
# Usage
# ============================================================================


class TestBuildUsage:
    def test_aggregates_daily_metrics_by_language_and_by_editor(self):
        metrics = [
            {
                "date": "2026-03-01",
                "total_engaged_users": 5,
                "copilot_ide_completions": {
                    "editors": [
                        {
                            "name": "vscode",
                            "total_engaged_users": 3,
                            "models": [
                                {
                                    "name": "gpt-4o",
                                    "is_custom_model": False,
                                    "languages": [
                                        {
                                            "name": "python",
                                            "total_code_suggestions": 100,
                                            "total_code_acceptances": 40,
                                        },
                                        {
                                            "name": "typescript",
                                            "total_code_suggestions": 80,
                                            "total_code_acceptances": 30,
                                        },
                                    ],
                                },
                            ],
                        },
                        {
                            "name": "jetbrains",
                            "total_engaged_users": 2,
                            "models": [
                                {
                                    "name": "gpt-4o",
                                    "is_custom_model": False,
                                    "languages": [
                                        {
                                            "name": "python",
                                            "total_code_suggestions": 50,
                                            "total_code_acceptances": 20,
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            },
            {
                "date": "2026-03-02",
                "total_engaged_users": 3,
                "copilot_ide_completions": {
                    "editors": [
                        {
                            "name": "vscode",
                            "total_engaged_users": 3,
                            "models": [
                                {
                                    "name": "gpt-4o",
                                    "is_custom_model": False,
                                    "languages": [
                                        {
                                            "name": "python",
                                            "total_code_suggestions": 60,
                                            "total_code_acceptances": 25,
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            },
        ]

        result = build_usage(metrics)

        # total_active_users = max across days = 5
        assert result["total_active_users"] == 5

        # Daily
        assert len(result["daily"]) == 2
        assert result["daily"][0]["date"] == "2026-03-01"
        assert result["daily"][0]["total_suggestions"] == 230  # 100+80+50
        assert result["daily"][0]["total_acceptances"] == 90   # 40+30+20
        assert abs(result["daily"][0]["acceptance_rate"] - 39.13) < 0.1
        assert result["daily"][1]["total_suggestions"] == 60
        assert result["daily"][1]["total_acceptances"] == 25

        # By language: python=210 suggestions (100+50+60), typescript=80
        assert result["by_language"][0]["language"] == "python"
        assert result["by_language"][0]["suggestions"] == 210
        assert result["by_language"][0]["acceptances"] == 85
        assert result["by_language"][1]["language"] == "typescript"
        assert result["by_language"][1]["suggestions"] == 80

        # By editor: vscode=6 (3+3), jetbrains=2
        assert result["by_editor"][0]["editor"] == "vscode"
        assert result["by_editor"][0]["active_users"] == 6
        assert result["by_editor"][1]["editor"] == "jetbrains"
        assert result["by_editor"][1]["active_users"] == 2

    def test_handles_empty_metrics(self):
        result = build_usage([])
        assert result["total_active_users"] == 0
        assert len(result["daily"]) == 0
        assert len(result["by_language"]) == 0
        assert len(result["by_editor"]) == 0

    def test_handles_zero_suggestions_with_zero_acceptance_rate(self):
        metrics = [
            {
                "date": "2026-03-01",
                "total_engaged_users": 1,
            },
        ]

        result = build_usage(metrics)
        assert result["daily"][0]["acceptance_rate"] == 0
        assert result["daily"][0]["total_suggestions"] == 0


# ============================================================================
# Full Aggregation
# ============================================================================


class TestAggregate:
    def test_produces_a_complete_github_metrics_response(self):
        now = datetime(2026, 3, 15, 12, 0, 0, tzinfo=timezone.utc)

        result = aggregate({
            "org": {"id": 12345, "login": "test-org", "name": "Test Organization"},
            "billing": {
                "seat_breakdown": {"total": 10, "added_this_cycle": 0, "pending_cancellation": 0, "pending_invitation": 0},
                "seat_management_setting": "assign_all",
                "public_code_suggestions": "allow",
                "plan_type": "business",
            },
            "seats": {
                "total_seats": 10,
                "seats": [
                    {
                        "assignee": {"login": "dev1", "id": 1, "avatar_url": ""},
                        "created_at": "2026-01-15T00:00:00Z",
                        "updated_at": "2026-03-14T00:00:00Z",
                        "pending_cancellation_date": None,
                        "last_activity_at": "2026-03-14T10:00:00Z",
                        "last_activity_editor": "vscode",
                    },
                ],
            },
            "metrics": [
                {
                    "date": "2026-03-01",
                    "total_engaged_users": 1,
                    "copilot_ide_completions": {
                        "editors": [
                            {
                                "name": "vscode",
                                "total_engaged_users": 1,
                                "models": [
                                    {
                                        "name": "gpt-4o",
                                        "is_custom_model": False,
                                        "languages": [
                                            {
                                                "name": "typescript",
                                                "total_code_suggestions": 100,
                                                "total_code_acceptances": 35,
                                            },
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                },
            ],
            "members": [{"id": 1, "login": "dev1"}],
            "now": now,
        })

        # Capacity
        assert result["capacity"]["seats"]["total"] == 10
        assert result["capacity"]["seats"]["assigned"] == 1
        assert result["capacity"]["seats"]["available"] == 9
        assert result["capacity"]["seats"]["usage_pct"] == 10

        # Cost
        assert result["cost"]["per_seat_monthly_usd"] == 19
        assert result["cost"]["projected_spend_usd"] == 19
        assert result["cost"]["plan_type"] == "business"

        # Usage
        assert result["usage"]["copilot"]["total_active_users"] == 1
        assert len(result["usage"]["copilot"]["daily"]) == 1
        assert result["usage"]["copilot"]["daily"][0]["total_suggestions"] == 100
        assert result["usage"]["copilot"]["by_language"][0]["language"] == "typescript"

        # Account
        assert result["account"]["organization_name"] == "Test Organization"
        assert result["account"]["organization_id"] == 12345
        assert len(result["account"]["members"]) == 1
        assert result["account"]["seats"]["total"] == 10
        assert len(result["account"]["seats"]["assignments"]) == 1

        # Billing
        assert result["billing_period"]["days_total"] == 31

        # Meta
        assert result["meta"]["fetched_at"] == "2026-03-15T12:00:00.000Z"
        assert result["meta"]["api_version"] == "2022-11-28"
