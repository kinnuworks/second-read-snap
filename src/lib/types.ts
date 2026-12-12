export type Frequency = "weekly" | "biweekly" | "semimonthly" | "monthly";

export interface Member {
  id: string;
  age: number | null;
  disabled?: boolean;
  earned_income?: { amount: number | null; frequency: Frequency | null }[];
  social_security_monthly?: number;
  other_unearned_monthly?: number;
  medical_monthly?: number;
  child_support_paid_monthly?: number;
}

export interface Household {
  state: string | null;
  month: string | null;
  members: Member[];
  homeless?: boolean;
  homeless_shelter_costs?: boolean | null;
  rent_monthly: number | null;
  heating_cooling: boolean | null;
  utility_bills?: number | null;
  dependent_care_monthly?: number;
}

export interface Line {
  key: string;
  label: string;
  value: number;
  rule: string;
  variable: string;
}

export interface StandardApplied {
  label: string;
  value: number;
  engine_value: number;
  source: string;
  url: string;
}

export interface EngineResult {
  status: "ok" | "missing_facts";
  missing?: string[];
  month?: string;
  state?: string;
  engine?: { name: string; version: string };
  standards_applied?: StandardApplied[];
  conversion?: string;
  lines?: Line[];
  tests?: { key: string; label: string; pass: boolean; rule: string }[];
}

/** The caseworker's budget: the same line keys, as the caseworker entered them. */
export type WorkerBudget = Partial<Record<string, number>>;

export interface Finding {
  key: string;
  label: string;
  worker: number;
  engine: number;
  difference: number;
  rule: string;
  root: boolean;
  explanation: string;
}

export interface SandboxRun {
  backend: string;
  sandbox_id: string;
  provider?: string;
  network?: string;
  seconds: number;
  result: EngineResult;
}
