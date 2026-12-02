import type { PerformanceStatus } from "@/lib/bsc-calculations";
import type { ReviewStatus } from "@/generated/prisma/client";

export type DashboardPeriodKind = "MONTH" | "QUARTER" | "YTD" | "YEAR";

export type DashboardPerspectiveScore = {
  id: string;
  name: string;
  weight: number;
  score: number | null;
  weightedContribution: number | null;
  activityCount: number;
  plannedActivityCount: number;
  objectiveCount: number;
};

export type DashboardPlanVsActualSummary = {
  withPlan: number;
  metOrBeat: number;
  belowPlan: number;
  notEntered: number;
  noPlan: number;
};

export type DashboardTrendPoint = {
  monthIndex: number;
  shortName: string;
  longName: string;
  score: number | null;
  scoredDepartmentCount: number;
};

export type DashboardTrend = {
  points: DashboardTrendPoint[];
  scopeLabel: string;
  scope: "department";
};

export type DashboardWorkflowSummary = {
  scorecardCount: number;
  structure: Record<ReviewStatus, number>;
  plans: Record<ReviewStatus, number>;
};

export type DashboardDepartmentOption = {
  departmentId: string;
  departmentName: string;
  parentId: string | null;
  depth: number;
  isOwnDepartment: boolean;
  isReadOnly: boolean;
};

export type DashboardDepartmentRow = DashboardDepartmentOption & {
  scorecardId: string | null;
  scorecardValidated: boolean;
  structureStatus: ReviewStatus | null;
  planStatus: ReviewStatus | null;
  activityCount: number;
  plannedActivityCount: number;
  enteredActualCount: number;
  score: number | null;
  status: PerformanceStatus | null;
  unavailableReason: string | null;
  perspectives: DashboardPerspectiveScore[];
  planVsActual: DashboardPlanVsActualSummary;
};

export type DashboardPeriodSelection = {
  fiscalYear: number;
  fiscalYearOptions: number[];
  monthIndexes: number[];
  selectedMonthIndex: number | null;
  kind: DashboardPeriodKind;
  label: string;
};

export type DashboardAnalytics = {
  activityCount: number;
  higherCount: number;
  lowerCount: number;
  cumulativeCount: number;
  plannedCells: number;
  recordedCells: number;
  performanceMatrix: {
    departmentId: string;
    departmentName: string;
    months: { monthIndex: number; label: string; score: number | null }[];
  }[];
  dataCoverage: { label: string; planned: number; recorded: number }[];
  attention: {
    id: string;
    name: string;
    departmentName: string;
    scorecardId: string;
    direction: "HIGHER_IS_BETTER" | "LOWER_IS_BETTER";
    achievement: number;
    missingActuals: number;
  }[];
  pendingReviews: {
    scorecardId: string;
    departmentName: string;
    kind: "STRUCTURE" | "PLANS";
    submittedAt: string | null;
  }[];
};

export type DashboardDto = {
  analytics: DashboardAnalytics;
  period: DashboardPeriodSelection;
  departments: DashboardDepartmentOption[];
  selected: DashboardDepartmentRow | null;
  selectedDepartmentId: string | null;
  selectedPerspectiveId: string | null;
  perspectiveOptions: { id: string; name: string }[];
  filterNotice: string | null;
  canViewAllDepartments: boolean;
  trend: DashboardTrend;
  workflow: DashboardWorkflowSummary;
};
