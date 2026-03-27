"""
Aggregator — shapes raw GitHub API responses into GithubMetricsResponse.

Seat-based capacity tracking for GitHub Copilot:
- Seat assignment counts and utilization
- Cost projection based on per-seat pricing
- Daily usage metrics (suggestions, acceptances, active users)
- By-language and by-editor breakdowns
"""

from __future__ import annotations

import math
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Optional

# Per-seat monthly pricing by plan type
PLAN_PRICING: dict[str, float] = {
    "business": 19.0,
    "enterprise": 39.0,
}
DEFAULT_PER_SEAT_USD = 19.0


# ============================================================================
# Helpers — rounding must match JavaScript Math.round (round-half-up)
# ============================================================================

def round1(n: float) -> float:
    """Round to 1 decimal place (JS Math.round semantics)."""
    return math.floor(n * 10 + 0.5) / 10


def round2(n: float) -> float:
    """Round to 2 decimal places (JS Math.round semantics)."""
    return math.floor(n * 100 + 0.5) / 100


def _format_iso_utc(dt: datetime) -> str:
    """Format datetime to JS-compatible ISO string: YYYY-MM-DDTHH:MM:SS.mmmZ."""
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


# ============================================================================
# Billing Period
# ============================================================================

def get_billing_period(now: Optional[datetime] = None) -> dict[str, Any]:
    if now is None:
        now = datetime.now(timezone.utc)

    start = datetime(now.year, now.month, 1, tzinfo=timezone.utc)

    if now.month == 12:
        end_of_month = datetime(now.year + 1, 1, 1, tzinfo=timezone.utc)
    else:
        end_of_month = datetime(now.year, now.month + 1, 1, tzinfo=timezone.utc)

    days_total = round((end_of_month - start).total_seconds() / 86400)
    days_elapsed = max((now - start).total_seconds() / 86400, 0.0)
    days_remaining = max(days_total - days_elapsed, 0.0)

    return {
        "start": _format_iso_utc(start),
        "end": _format_iso_utc(end_of_month),
        "days_total": days_total,
        "days_elapsed": round2(days_elapsed),
        "days_remaining": round2(days_remaining),
        "resets_at": _format_iso_utc(end_of_month),
    }


# ============================================================================
# Seat Capacity
# ============================================================================

def build_seat_capacity(
    billing: dict,
    seats: list[dict],
    now: Optional[datetime] = None,
) -> dict:
    """Calculate seat capacity metrics."""
    if now is None:
        now = datetime.now(timezone.utc)

    total = billing.get("seat_breakdown", {}).get("total", 0)
    assigned = len(seats)
    available = max(total - assigned, 0)
    usage_pct = round1((assigned / total) * 100) if total > 0 else 0.0

    # Inactive: last_activity_at is null or > 30 days ago
    thirty_days_ago = now.timestamp() - 30 * 86400
    inactive_seats = 0
    for seat in seats:
        last_activity = seat.get("last_activity_at")
        if not last_activity:
            inactive_seats += 1
        else:
            try:
                activity_dt = datetime.fromisoformat(
                    last_activity.replace("Z", "+00:00")
                )
                if activity_dt.timestamp() < thirty_days_ago:
                    inactive_seats += 1
            except (ValueError, TypeError):
                inactive_seats += 1

    return {
        "total": total,
        "assigned": assigned,
        "available": available,
        "usage_pct": usage_pct,
        "inactive_seats": inactive_seats,
    }


# ============================================================================
# Cost
# ============================================================================

def build_cost(
    billing: dict,
    seats: list[dict],
    billing_period: dict,
) -> dict:
    """Calculate seat-based cost metrics."""
    plan_type = billing.get("plan_type") or "business"
    per_seat_monthly_usd = PLAN_PRICING.get(
        plan_type.lower(), DEFAULT_PER_SEAT_USD
    )

    assigned = len(seats)
    days_elapsed = billing_period["days_elapsed"]
    days_total = billing_period["days_total"]

    current_spend_usd = round2(
        per_seat_monthly_usd * assigned * (days_elapsed / days_total)
    )
    projected_spend_usd = round2(per_seat_monthly_usd * assigned)
    daily_burn_rate_usd = (
        round2(projected_spend_usd / days_total) if days_total > 0 else 0.0
    )

    return {
        "per_seat_monthly_usd": per_seat_monthly_usd,
        "current_spend_usd": current_spend_usd,
        "projected_spend_usd": projected_spend_usd,
        "daily_burn_rate_usd": daily_burn_rate_usd,
        "plan_type": plan_type,
    }


# ============================================================================
# Usage
# ============================================================================

def build_usage(metrics: list[dict]) -> dict:
    """Aggregate daily Copilot metrics into usage summary."""
    daily: list[dict] = []
    language_map: dict[str, dict[str, int]] = defaultdict(
        lambda: {"suggestions": 0, "acceptances": 0}
    )
    editor_map: dict[str, int] = defaultdict(int)
    total_active_users = 0

    for day in metrics:
        day_suggestions = 0
        day_acceptances = 0
        day_active_users = day.get("total_engaged_users") or 0

        completions = day.get("copilot_ide_completions") or {}
        for editor in completions.get("editors") or []:
            # Editor aggregation
            editor_users = editor.get("total_engaged_users") or 0
            editor_map[editor["name"]] += editor_users

            for model in editor.get("models") or []:
                for lang in model.get("languages") or []:
                    suggestions = lang.get("total_code_suggestions") or 0
                    acceptances = lang.get("total_code_acceptances") or 0
                    day_suggestions += suggestions
                    day_acceptances += acceptances

                    # Language aggregation
                    language_map[lang["name"]]["suggestions"] += suggestions
                    language_map[lang["name"]]["acceptances"] += acceptances

        acceptance_rate = (
            round2((day_acceptances / day_suggestions) * 100)
            if day_suggestions > 0
            else 0.0
        )

        daily.append({
            "date": day["date"],
            "active_users": day_active_users,
            "total_suggestions": day_suggestions,
            "total_acceptances": day_acceptances,
            "acceptance_rate": acceptance_rate,
        })

        total_active_users = max(total_active_users, day_active_users)

    by_language = sorted(
        [
            {
                "language": lang,
                "suggestions": data["suggestions"],
                "acceptances": data["acceptances"],
            }
            for lang, data in language_map.items()
        ],
        key=lambda x: x["suggestions"],
        reverse=True,
    )

    by_editor = sorted(
        [
            {"editor": editor, "active_users": users}
            for editor, users in editor_map.items()
        ],
        key=lambda x: x["active_users"],
        reverse=True,
    )

    return {
        "total_active_users": total_active_users,
        "daily": daily,
        "by_language": by_language,
        "by_editor": by_editor,
    }


# ============================================================================
# Account
# ============================================================================

def build_account(
    org: dict,
    members: list[dict],
    seats_response: dict,
) -> dict:
    """Shape account information."""
    return {
        "organization_name": org.get("name") or org.get("login", "Unknown"),
        "organization_id": org.get("id", 0),
        "members": [
            {
                "id": m["id"],
                "login": m["login"],
                "role": m.get("role") or "member",
            }
            for m in members
        ],
        "seats": {
            "total": seats_response.get("total_seats", 0),
            "assignments": [
                {
                    "login": s["assignee"]["login"],
                    "assigned_at": s["created_at"],
                    "last_activity_at": s.get("last_activity_at"),
                    "last_activity_editor": s.get("last_activity_editor"),
                }
                for s in seats_response.get("seats", [])
            ],
        },
    }


# ============================================================================
# Main Aggregator
# ============================================================================

def aggregate(input_data: dict) -> dict:
    now: datetime = input_data.get("now") or datetime.now(timezone.utc)
    billing_period = get_billing_period(now)

    seat_capacity = build_seat_capacity(
        input_data["billing"],
        input_data["seats"].get("seats", []),
        now,
    )
    cost = build_cost(
        input_data["billing"],
        input_data["seats"].get("seats", []),
        billing_period,
    )
    usage = build_usage(input_data.get("metrics") or [])
    account = build_account(
        input_data["org"],
        input_data.get("members") or [],
        input_data["seats"],
    )

    return {
        "capacity": {
            "seats": seat_capacity,
        },
        "cost": cost,
        "usage": {
            "copilot": usage,
        },
        "account": account,
        "billing_period": billing_period,
        "meta": {
            "fetched_at": _format_iso_utc(now),
            "api_version": "2022-11-28",
        },
    }
