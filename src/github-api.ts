/**
 * GitHub REST API client — thin, typed, zero-dependency (native fetch).
 *
 * Requires a PAT with `manage_billing:copilot` and `read:org` scopes.
 */

import type {
  RawCopilotBilling,
  RawCopilotMetricsDay,
  RawCopilotSeatsResponse,
  RawMember,
  RawOrganization,
} from "./types.js";

const BASE_URL = "https://api.github.com";
const API_VERSION = "2022-11-28";

export class GitHubApiClient {
  private readonly token: string;
  private readonly org: string;
  private readonly baseUrl: string;
  private readonly headers: Record<string, string>;

  constructor(token: string, org: string, baseUrl = BASE_URL) {
    if (!token) {
      throw new Error(
        "GITHUB_TOKEN is required. " +
          "Create a PAT with manage_billing:copilot and read:org scopes."
      );
    }
    if (!org) {
      throw new Error("GITHUB_ORG is required.");
    }
    this.token = token;
    this.org = org;
    this.baseUrl = baseUrl;
    this.headers = {
      Authorization: `Bearer ${this.token}`,
      "X-GitHub-Api-Version": API_VERSION,
      Accept: "application/vnd.github+json",
      "User-Agent": "github-metrics-lambda",
    };
  }

  // ── HTTP helpers ─────────────────────────────────────────────

  private async get<T>(
    path: string,
    params?: Record<string, string | number | boolean>
  ): Promise<T> {
    const url = new URL(path, this.baseUrl);
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: this.headers,
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(
        `GitHub API ${response.status}: ${response.statusText} — ${body}`
      );
    }

    return (await response.json()) as T;
  }

  // ── Organization ─────────────────────────────────────────────

  async getOrganization(): Promise<RawOrganization> {
    return this.get<RawOrganization>(`/orgs/${this.org}`);
  }

  // ── Copilot Billing ──────────────────────────────────────────

  async getCopilotBilling(): Promise<RawCopilotBilling> {
    return this.get<RawCopilotBilling>(
      `/orgs/${this.org}/copilot/billing`
    );
  }

  // ── Copilot Seats ────────────────────────────────────────────

  async getCopilotSeats(page = 1): Promise<RawCopilotSeatsResponse> {
    return this.get<RawCopilotSeatsResponse>(
      `/orgs/${this.org}/copilot/billing/seats`,
      { page, per_page: 100 }
    );
  }

  // ── Copilot Metrics ──────────────────────────────────────────

  async getCopilotMetrics(params: {
    since?: string;
    until?: string;
    per_page?: number;
  }): Promise<RawCopilotMetricsDay[]> {
    const queryParams: Record<string, string | number> = {
      per_page: params.per_page ?? 28,
    };
    if (params.since) queryParams.since = params.since;
    if (params.until) queryParams.until = params.until;
    return this.get<RawCopilotMetricsDay[]>(
      `/orgs/${this.org}/copilot/metrics`,
      queryParams
    );
  }

  // ── Members ──────────────────────────────────────────────────

  async listMembers(page = 1): Promise<RawMember[]> {
    return this.get<RawMember[]>(
      `/orgs/${this.org}/members`,
      { page, per_page: 100 }
    );
  }
}
