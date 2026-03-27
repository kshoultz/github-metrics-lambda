// ============================================================================
// GitHub Metrics Response — the shaped output
// ============================================================================

export interface GithubMetricsResponse {
  capacity: {
    seats: SeatCapacity;
  };
  cost: CopilotCost;
  usage: {
    copilot: CopilotUsage;
  };
  account: AccountInfo;
  billing_period: BillingPeriod;
  meta: {
    fetched_at: string;
    api_version: string;
  };
}

export interface SeatCapacity {
  total: number;
  assigned: number;
  available: number;
  usage_pct: number;
  inactive_seats: number; // no activity in 30+ days
}

export interface CopilotCost {
  per_seat_monthly_usd: number;
  current_spend_usd: number;
  projected_spend_usd: number;
  daily_burn_rate_usd: number;
  plan_type: string;
}

export interface CopilotUsage {
  total_active_users: number;
  daily: {
    date: string;
    active_users: number;
    total_suggestions: number;
    total_acceptances: number;
    acceptance_rate: number;
  }[];
  by_language: { language: string; suggestions: number; acceptances: number }[];
  by_editor: { editor: string; active_users: number }[];
}

export interface AccountInfo {
  organization_name: string;
  organization_id: number;
  members: { id: number; login: string; role: string }[];
  seats: {
    total: number;
    assignments: {
      login: string;
      assigned_at: string;
      last_activity_at: string | null;
      last_activity_editor: string | null;
    }[];
  };
}

export interface BillingPeriod {
  start: string;
  end: string;
  days_total: number;
  days_elapsed: number;
  days_remaining: number;
  resets_at: string;
}

// ============================================================================
// Raw GitHub API response types
// ============================================================================

// GET /orgs/{org}
export interface RawOrganization {
  id: number;
  login: string;
  name: string | null;
  plan?: {
    name: string;
    space: number;
    private_repos: number;
    filled_seats?: number;
    seats?: number;
  };
  created_at?: string;
}

// GET /orgs/{org}/copilot/billing
export interface RawCopilotBilling {
  seat_breakdown: {
    total: number;
    added_this_cycle: number;
    pending_cancellation: number;
    pending_invitation: number;
    active_this_cycle?: number;
    inactive_this_cycle?: number;
  };
  seat_management_setting: string;
  public_code_suggestions: string;
  plan_type?: string;
}

// GET /orgs/{org}/copilot/billing/seats
export interface RawCopilotSeat {
  assignee: {
    login: string;
    id: number;
    avatar_url: string;
  };
  created_at: string;
  updated_at: string;
  pending_cancellation_date: string | null;
  last_activity_at: string | null;
  last_activity_editor: string | null;
  plan_type?: string;
}

export interface RawCopilotSeatsResponse {
  total_seats: number;
  seats: RawCopilotSeat[];
}

// GET /orgs/{org}/copilot/metrics
export interface RawCopilotMetricsDay {
  date: string;
  total_engaged_users?: number;
  copilot_ide_completions?: {
    editors: {
      name: string;
      total_engaged_users?: number;
      models: {
        name: string;
        is_custom_model: boolean;
        total_engaged_users?: number;
        languages: {
          name: string;
          total_engaged_users?: number;
          total_code_suggestions?: number;
          total_code_acceptances?: number;
          total_code_lines_suggested?: number;
          total_code_lines_accepted?: number;
        }[];
      }[];
    }[];
  };
}

// GET /orgs/{org}/members
export interface RawMember {
  id: number;
  login: string;
  role?: string;
}
