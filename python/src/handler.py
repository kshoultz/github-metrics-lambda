"""
Lambda handler — entry point for the GitHub Metrics function (Python).

Fetches all data from the GitHub REST API in parallel,
aggregates it into a GithubMetricsResponse, and returns it.
"""

from __future__ import annotations

import json
import math
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from .aggregator import aggregate, get_billing_period
from .github_api import GitHubApiClient


def handler(event=None, context=None):
    token = os.environ.get("GITHUB_TOKEN")
    if not token:
        return {
            "statusCode": 500,
            "headers": {"content-type": "application/json"},
            "body": json.dumps({
                "error": "GITHUB_TOKEN environment variable is not set",
            }),
        }

    org = os.environ.get("GITHUB_ORG")
    if not org:
        return {
            "statusCode": 500,
            "headers": {"content-type": "application/json"},
            "body": json.dumps({
                "error": "GITHUB_ORG environment variable is not set",
            }),
        }

    client = GitHubApiClient(token, org)
    now = datetime.now(timezone.utc)
    billing_period = get_billing_period(now)

    try:
        # Fetch org, billing, and metrics in parallel
        with ThreadPoolExecutor(max_workers=5) as executor:
            f_org = executor.submit(client.get_organization)
            f_billing = executor.submit(client.get_copilot_billing)
            f_metrics = executor.submit(
                client.get_copilot_metrics,
                since=billing_period["start"][:10],
                until=billing_period["end"][:10],
            )

        org_data = f_org.result()
        billing = f_billing.result()
        metrics_data = f_metrics.result()

        # Paginate seats
        all_seats = _fetch_all_seats(client)

        # Paginate members
        all_members = _fetch_all_members(client)

        response = aggregate({
            "org": org_data,
            "billing": billing,
            "seats": all_seats,
            "metrics": metrics_data,
            "members": all_members,
            "now": now,
        })

        return {
            "statusCode": 200,
            "headers": {"content-type": "application/json"},
            "body": json.dumps(response, indent=2),
        }
    except Exception as err:
        message = str(err)
        print(f"Failed to fetch GitHub metrics: {message}")

        return {
            "statusCode": 502,
            "headers": {"content-type": "application/json"},
            "body": json.dumps({
                "error": "Failed to fetch metrics from GitHub API",
                "detail": message,
            }),
        }


def _fetch_all_seats(client: GitHubApiClient) -> dict:
    """Paginate through all Copilot seat pages."""
    first = client.get_copilot_seats(1)
    all_seats = list(first.get("seats", []))
    total_seats = first.get("total_seats", 0)
    total_pages = math.ceil(total_seats / 100) if total_seats > 0 else 1

    for page in range(2, total_pages + 1):
        result = client.get_copilot_seats(page)
        all_seats.extend(result.get("seats", []))

    return {"total_seats": total_seats, "seats": all_seats}


def _fetch_all_members(client: GitHubApiClient) -> list[dict]:
    """Paginate through all member pages."""
    all_members: list[dict] = []
    page = 1
    while True:
        result = client.list_members(page)
        all_members.extend(result)
        if len(result) < 100:
            break
        page += 1
    return all_members
