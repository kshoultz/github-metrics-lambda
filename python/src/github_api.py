"""
GitHub REST API client — thin, typed, zero-dependency (urllib.request).

Requires a PAT with `manage_billing:copilot` and `read:org` scopes.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Optional

BASE_URL = "https://api.github.com"
API_VERSION = "2022-11-28"


class GitHubApiClient:
    def __init__(self, token: str, org: str, base_url: str = BASE_URL) -> None:
        if not token:
            raise ValueError(
                "GITHUB_TOKEN is required. "
                "Create a PAT with manage_billing:copilot and read:org scopes."
            )
        if not org:
            raise ValueError("GITHUB_ORG is required.")
        self._token = token
        self._org = org
        self._base_url = base_url
        self._headers = {
            "Authorization": f"Bearer {self._token}",
            "X-GitHub-Api-Version": API_VERSION,
            "Accept": "application/vnd.github+json",
            "User-Agent": "github-metrics-lambda",
        }

    # -- HTTP helpers ----------------------------------------------------------

    def _get(
        self,
        path: str,
        params: Optional[dict[str, Any]] = None,
    ) -> Any:
        url = f"{self._base_url}{path}"
        if params:
            filtered = {
                k: str(v) for k, v in params.items() if v is not None
            }
            if filtered:
                url = f"{url}?{urllib.parse.urlencode(filtered)}"

        req = urllib.request.Request(url, headers=self._headers, method="GET")

        try:
            with urllib.request.urlopen(req) as resp:
                body = resp.read().decode("utf-8")
                return json.loads(body)
        except urllib.error.HTTPError as e:
            error_body = e.read().decode("utf-8") if e.fp else ""
            raise RuntimeError(
                f"GitHub API {e.code}: {e.reason} — {error_body}"
            ) from e

    # -- Organization ----------------------------------------------------------

    def get_organization(self) -> dict:
        return self._get(f"/orgs/{self._org}")

    # -- Copilot Billing -------------------------------------------------------

    def get_copilot_billing(self) -> dict:
        return self._get(f"/orgs/{self._org}/copilot/billing")

    # -- Copilot Seats ---------------------------------------------------------

    def get_copilot_seats(self, page: int = 1) -> dict:
        return self._get(
            f"/orgs/{self._org}/copilot/billing/seats",
            {"page": page, "per_page": 100},
        )

    # -- Copilot Metrics -------------------------------------------------------

    def get_copilot_metrics(
        self,
        *,
        since: Optional[str] = None,
        until: Optional[str] = None,
        per_page: int = 28,
    ) -> list[dict]:
        params: dict[str, Any] = {"per_page": per_page}
        if since:
            params["since"] = since
        if until:
            params["until"] = until
        return self._get(f"/orgs/{self._org}/copilot/metrics", params)

    # -- Members ---------------------------------------------------------------

    def list_members(self, page: int = 1) -> list[dict]:
        return self._get(
            f"/orgs/{self._org}/members",
            {"page": page, "per_page": 100},
        )
