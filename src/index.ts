/**
 * Lambda handler — entry point for the GitHub Metrics function.
 *
 * Fetches all data from the GitHub REST API in parallel,
 * aggregates it into a GithubMetricsResponse, and returns it.
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { GitHubApiClient } from "./github-api.js";
import { aggregate, getBillingPeriod } from "./aggregator.js";

export const handler = async (
  event?: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> => {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    return {
      statusCode: 500,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        error: "GITHUB_TOKEN environment variable is not set",
      }),
    };
  }

  const org = process.env.GITHUB_ORG;
  if (!org) {
    return {
      statusCode: 500,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        error: "GITHUB_ORG environment variable is not set",
      }),
    };
  }

  const client = new GitHubApiClient(token, org);
  const now = new Date();
  const billingPeriod = getBillingPeriod(now);

  try {
    // Fetch org, billing, and metrics in parallel
    // Seats and members need pagination (fetch all pages)
    const [orgData, billing, metricsData] = await Promise.all([
      client.getOrganization(),
      client.getCopilotBilling(),
      client.getCopilotMetrics({
        since: billingPeriod.start.slice(0, 10),
        until: billingPeriod.end.slice(0, 10),
      }),
    ]);

    // Fetch all seat pages
    const allSeats = await fetchAllSeats(client);

    // Fetch all member pages
    const allMembers = await fetchAllMembers(client);

    const response = aggregate({
      org: orgData,
      billing,
      seats: allSeats,
      metrics: metricsData,
      members: allMembers,
      now,
    });

    return {
      statusCode: 200,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(response, null, 2),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Failed to fetch GitHub metrics:", message);

    return {
      statusCode: 502,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        error: "Failed to fetch metrics from GitHub API",
        detail: message,
      }),
    };
  }
};

/** Paginate through all Copilot seat pages. */
async function fetchAllSeats(
  client: GitHubApiClient
): Promise<{ total_seats: number; seats: any[] }> {
  const first = await client.getCopilotSeats(1);
  const allSeats = [...first.seats];
  const totalSeats = first.total_seats;
  const totalPages = Math.ceil(totalSeats / 100);

  if (totalPages > 1) {
    const pagePromises = [];
    for (let page = 2; page <= totalPages; page++) {
      pagePromises.push(client.getCopilotSeats(page));
    }
    const pages = await Promise.all(pagePromises);
    for (const page of pages) {
      allSeats.push(...page.seats);
    }
  }

  return { total_seats: totalSeats, seats: allSeats };
}

/** Paginate through all member pages. */
async function fetchAllMembers(client: GitHubApiClient): Promise<any[]> {
  const first = await client.listMembers(1);
  const allMembers = [...first];

  // If we got a full page, there may be more
  let page = 2;
  let lastPage = first;
  while (lastPage.length === 100) {
    lastPage = await client.listMembers(page);
    allMembers.push(...lastPage);
    page++;
  }

  return allMembers;
}
