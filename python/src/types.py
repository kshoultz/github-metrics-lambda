"""
TypedDict definitions for GitHub Metrics Lambda.

Output types mirror GithubMetricsResponse from the TypeScript version.
Raw types mirror the GitHub REST API response shapes.
"""

from __future__ import annotations

from typing import NotRequired, Optional, TypedDict


# ============================================================================
# GitHub Metrics Response — the shaped output
# ============================================================================


class SeatCapacity(TypedDict):
    total: int
    assigned: int
    available: int
    usage_pct: float
    inactive_seats: int


class CopilotCost(TypedDict):
    per_seat_monthly_usd: float
    current_spend_usd: float
    projected_spend_usd: float
    daily_burn_rate_usd: float
    plan_type: str


class DailyUsage(TypedDict):
    date: str
    active_users: int
    total_suggestions: int
    total_acceptances: int
    acceptance_rate: float


class LanguageUsage(TypedDict):
    language: str
    suggestions: int
    acceptances: int


class EditorUsage(TypedDict):
    editor: str
    active_users: int


class CopilotUsage(TypedDict):
    total_active_users: int
    daily: list[DailyUsage]
    by_language: list[LanguageUsage]
    by_editor: list[EditorUsage]


class MemberInfo(TypedDict):
    id: int
    login: str
    role: str


class SeatAssignment(TypedDict):
    login: str
    assigned_at: str
    last_activity_at: Optional[str]
    last_activity_editor: Optional[str]


class SeatsInfo(TypedDict):
    total: int
    assignments: list[SeatAssignment]


class AccountInfo(TypedDict):
    organization_name: str
    organization_id: int
    members: list[MemberInfo]
    seats: SeatsInfo


class BillingPeriod(TypedDict):
    start: str
    end: str
    days_total: int
    days_elapsed: float
    days_remaining: float
    resets_at: str


class MetaInfo(TypedDict):
    fetched_at: str
    api_version: str


class GithubMetricsResponse(TypedDict):
    capacity: dict  # {seats: SeatCapacity}
    cost: CopilotCost
    usage: dict  # {copilot: CopilotUsage}
    account: AccountInfo
    billing_period: BillingPeriod
    meta: MetaInfo


# ============================================================================
# Raw GitHub API response types
# ============================================================================


# GET /orgs/{org}
class RawOrgPlan(TypedDict, total=False):
    name: str
    space: int
    private_repos: int
    filled_seats: int
    seats: int


class RawOrganization(TypedDict, total=False):
    id: int
    login: str
    name: Optional[str]
    plan: RawOrgPlan
    created_at: str


# GET /orgs/{org}/copilot/billing
class RawSeatBreakdown(TypedDict, total=False):
    total: int
    added_this_cycle: int
    pending_cancellation: int
    pending_invitation: int
    active_this_cycle: int
    inactive_this_cycle: int


class RawCopilotBilling(TypedDict, total=False):
    seat_breakdown: RawSeatBreakdown
    seat_management_setting: str
    public_code_suggestions: str
    plan_type: str


# GET /orgs/{org}/copilot/billing/seats
class RawAssignee(TypedDict):
    login: str
    id: int
    avatar_url: str


class RawCopilotSeat(TypedDict, total=False):
    assignee: RawAssignee
    created_at: str
    updated_at: str
    pending_cancellation_date: Optional[str]
    last_activity_at: Optional[str]
    last_activity_editor: Optional[str]
    plan_type: str


class RawCopilotSeatsResponse(TypedDict):
    total_seats: int
    seats: list[RawCopilotSeat]


# GET /orgs/{org}/copilot/metrics
class RawLanguageMetrics(TypedDict, total=False):
    name: str
    total_engaged_users: int
    total_code_suggestions: int
    total_code_acceptances: int
    total_code_lines_suggested: int
    total_code_lines_accepted: int


class RawModelMetrics(TypedDict, total=False):
    name: str
    is_custom_model: bool
    total_engaged_users: int
    languages: list[RawLanguageMetrics]


class RawEditorMetrics(TypedDict, total=False):
    name: str
    total_engaged_users: int
    models: list[RawModelMetrics]


class RawIdeCompletions(TypedDict, total=False):
    editors: list[RawEditorMetrics]


class RawCopilotMetricsDay(TypedDict, total=False):
    date: str
    total_engaged_users: int
    copilot_ide_completions: RawIdeCompletions


# GET /orgs/{org}/members
class RawMember(TypedDict, total=False):
    id: int
    login: str
    role: str
